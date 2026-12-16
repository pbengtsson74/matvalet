begin;

-- Compact history contains only a household key, date, name and a reviewed
-- internal group if one is known. Backfill is additive while raw rows are retained
-- for the DEV-007 restore rehearsal.
create table public.mat_dinner_history_rows (
 family uuid not null references public.families on delete cascade,
 dinner_date date not null,
 name text not null,
 dish_group text,
 primary key(family,dinner_date)
);
alter table public.mat_dinner_history_rows enable row level security;
revoke all on public.mat_dinner_history_rows from public,anon,authenticated,service_role;

create function public.mat_live_actual_dinners(household uuid, before_date date)
returns table(dinner_date date,name text,dish_group text)
language sql stable set search_path='' as $$
 select w.start_on+m.day,coalesce(m.custom_name,r.data->>'name'),
   case when m.custom_name is null then r.data->>'dishGroup' end
 from public.weeks w join public.meals m on m.week=w.id
 join public.proposals p on p.id=m.proposal join public.recipes r on r.id=p.recipe
 where w.family=household and w.status='ready' and w.start_on<before_date
   and coalesce(m.custom_name,r.data->>'name') is not null
$$;
revoke all on function public.mat_live_actual_dinners(uuid,date) from public,anon,authenticated,service_role;

insert into public.mat_dinner_history_rows(family,dinner_date,name,dish_group)
select f.id,d.dinner_date,d.name,d.dish_group from public.families f
cross join lateral public.mat_live_actual_dinners(f.id,date_trunc('week',now() at time zone 'Europe/Stockholm')::date) d;

create function public.mat_actual_dinners(household uuid, before_date date)
returns table(dinner_date date,name text,dish_group text)
language sql stable set search_path='' as $$
 with live as (select * from public.mat_live_actual_dinners(household,before_date))
 select * from live
 union all
 select h.dinner_date,h.name,h.dish_group from public.mat_dinner_history_rows h
 where h.family=household and h.dinner_date<before_date
   and not exists(select 1 from live l where l.dinner_date=h.dinner_date)
$$;
revoke all on function public.mat_actual_dinners(uuid,date) from public,anon,authenticated,service_role;

create function public.mat_dinner_history() returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
   'date',d.dinner_date,'name',d.name,'dishGroup',d.dish_group)) order by d.dinner_date desc),'[]')
 from public.members m join public.families f on f.id=m.family and f.inactive_at is null
 cross join lateral public.mat_actual_dinners(m.family,date_trunc('week',now() at time zone 'Europe/Stockholm')::date) d
 where m.user_id=auth.uid()
$$;
revoke all on function public.mat_dinner_history() from public,anon,service_role;
grant execute on function public.mat_dinner_history() to authenticated;

create or replace function public.mat_claim_week_plan(actor uuid,manual boolean,has_ai boolean,requested date,scheduled boolean,change_day integer,change_slot integer,exclusions jsonb,replan_ack boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_member public.members; f public.families; target public.weeks; target_start date; lease_id uuid;
 plan jsonb; active jsonb; prefs jsonb; dinners jsonb; history jsonb;
begin
 if manual is distinct from true or scheduled is distinct from false
    or change_day is not null or change_slot is not null or exclusions is not null or replan_ack is not null
 then return null; end if;
 v_member:=public.mat_lock_member(actor);
 if v_member.user_id is null then raise exception 'Anslut till ett hushåll först.'; end if;
 target_start:=coalesce(requested,date_trunc('week',clock_timestamp() at time zone 'Europe/Stockholm')::date+7);
 if not public.mat_manual_week_allowed(target_start,clock_timestamp()) then return null; end if;
 select * into f from public.families where id=v_member.family;
 plan:=f.settings||jsonb_build_object('days',public.mat_plan_days(f.settings),'options',2);
 select coalesce(jsonb_agg(day order by day),'[]') into active
 from jsonb_array_elements_text(plan->'days') s
 cross join lateral (select s.value::integer as day) d
 where not exists(select 1 from public.planning_pauses p where p.family=f.id and p.day_on=target_start+d.day);
 if active='[]' then return null; end if;

 -- The family lock in mat_lock_member serializes with pause changes and member removal.
 insert into public.weeks(family,start_on,settings) values(f.id,target_start,plan) on conflict(family,start_on) do nothing;
 select * into target from public.weeks w where w.family=f.id and w.start_on=target_start for update;
 if target.source is not null or target.status='ready'
    or exists(select 1 from public.proposals p where p.week=target.id)
    or (target.lease is not null and target.leased_at>=clock_timestamp()-interval '2 minutes')
 then return null; end if;
 if target.lease is not null then update public.generation_log set outcome='expired' where id=target.lease; end if;
 lease_id:=gen_random_uuid();
 update public.weeks set status='generating',settings=plan,leased_at=clock_timestamp(),lease=lease_id,
    generation_revision=f.generation_revision,error=null where id=target.id;
 insert into public.generation_log(id,week) values(lease_id,target.id);

 select jsonb_agg(x.preferences||jsonb_build_object(
   'favorites','[]'::jsonb,
   'avoid',(x.preferences->'avoid')||coalesce((select jsonb_agg(r.recipe_name) from public.ratings r where r.user_id=x.user_id and r.label='avoid'),'[]')
 )) into prefs from public.members x where x.family=f.id;
 select coalesce(jsonb_agg(jsonb_build_object('date',w.start_on+m.day,'category',r.data->>'category')),'[]')
 into dinners from public.weeks w join public.meals m on m.week=w.id
 join public.proposals p on p.id=m.proposal join public.recipes r on r.id=p.recipe
 where w.family=f.id and w.status='ready' and w.id<>target.id and m.custom_name is null
  and w.start_on+m.day between target.start_on-29 and target.start_on+35;
 select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('name',d.name,'dishGroup',d.dish_group))),'[]')
 into history from public.mat_actual_dinners(f.id,target.start_on) d;
 return jsonb_build_object('lease',lease_id,'start',target.start_on,'useAI',false,'prefs',prefs,'history','[]'::jsonb,
  'settings',plan||jsonb_build_object('days',active,'exclude',to_jsonb(public.mat_active_recipe_limits(f.id,target.id,true))),
  'mealLimits',jsonb_build_object('start',target.start_on,'preferences',f.meal_preferences,'finalized',dinners),
  'catalogKept','[]'::jsonb,'catalogHistory',history);
end
$$;

commit;
