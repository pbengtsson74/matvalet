begin;

create table public.mat_receptapi_quota (
 utc_day date primary key,
 plan integer not null check (plan between 0 and 90),
 maintenance integer not null check (maintenance between 0 and 10)
);
create table public.mat_receptapi_maintenance (
 singleton boolean primary key default true check(singleton),
 checked_at timestamptz,
 attempted_at timestamptz
);
insert into public.mat_receptapi_maintenance default values;
create table public.mat_receptapi_cache (
 term text primary key,
 expires_at timestamptz not null,
 recipes jsonb not null
);
create table public.mat_receptapi_removed (slug text primary key, removed_at timestamptz not null default now());
alter table public.mat_receptapi_quota enable row level security;
alter table public.mat_receptapi_maintenance enable row level security;
alter table public.mat_receptapi_cache enable row level security;
alter table public.mat_receptapi_removed enable row level security;
revoke all on public.mat_receptapi_quota,public.mat_receptapi_maintenance,public.mat_receptapi_cache,public.mat_receptapi_removed from public,anon,authenticated,service_role;

create function public.mat_receptapi_reserve(pool text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if pool is null or pool not in ('plan','maintenance') then return false; end if;
 insert into public.mat_receptapi_quota as q(utc_day,plan,maintenance)
 values ((clock_timestamp() at time zone 'UTC')::date,(pool='plan')::int,(pool='maintenance')::int)
 on conflict (utc_day) do update set plan=q.plan+excluded.plan, maintenance=q.maintenance+excluded.maintenance
 where q.plan+excluded.plan<=90 and q.maintenance+excluded.maintenance<=10;
 return found;
end
$$;

create function public.mat_receptapi_begin_maintenance() returns timestamptz
language sql security definer set search_path='' as $$
 update public.mat_receptapi_maintenance set attempted_at=now()
 where (attempted_at is null or attempted_at<now()-interval '1 hour')
   and (checked_at is null or checked_at<now()-interval '1 day')
 returning coalesce(checked_at-interval '1 day',now()-interval '30 days')
$$;
create function public.mat_receptapi_ready() returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce(checked_at>now()-interval '6 days',false) from public.mat_receptapi_maintenance
$$;

create function public.mat_receptapi_cache_read(term text) returns jsonb
language sql stable security definer set search_path='' as $$
 select recipes from public.mat_receptapi_cache c
 where c.term=$1 and c.expires_at>now() and public.mat_receptapi_ready()
$$;

create function public.mat_receptapi_cache_write(term text, recipes jsonb, hours integer) returns void
language plpgsql security definer set search_path='' as $$
begin
 if term is null or term not in ('pasta','kyckling','potatis','gryta','lax','ris','lins','färs','soppa','gratäng')
  or hours is null or hours not between 1 and 72 or jsonb_typeof(recipes) is distinct from 'array'
  or jsonb_array_length(recipes) not between 1 and 6 then return; end if;
 perform 1 from public.mat_receptapi_maintenance for share;
 if not public.mat_receptapi_ready() or exists(
   select from jsonb_array_elements(recipes) r where not (r ? 'external') or exists(
    select from public.mat_receptapi_removed d where d.slug=r#>>'{external,slug}')) then return; end if;
 insert into public.mat_receptapi_cache values(term,least(now()+make_interval(hours=>hours),
  (select min((r#>>'{external,expiresAt}')::timestamptz) from jsonb_array_elements(recipes) r)),recipes)
 on conflict on constraint mat_receptapi_cache_pkey do update set expires_at=excluded.expires_at,recipes=excluded.recipes;
end
$$;

create function public.mat_receptapi_summary(recipe jsonb) returns jsonb
language sql immutable set search_path='' as $$
 select jsonb_build_object('name',recipe->'name','dishGroup',recipe->'dishGroup','category',recipe->'category',
   'portions',recipe->'portions','minutes',recipe->'minutes','price',recipe->'price',
   'description','','ingredients','[]'::jsonb,'steps','[]'::jsonb,'tags','[]'::jsonb,'lunchbox',null,
   'externalUnavailable',true)
$$;

create function public.mat_receptapi_sanitize_archive() returns trigger
language plpgsql set search_path='' as $$
begin
 if exists(select from jsonb_array_elements(new.plan->'proposals') p
           where p->'recipe' ?| array['external','externalUnavailable']) then
  new.plan:=new.plan||jsonb_build_object(
   'proposals',(select jsonb_agg(case when p->'recipe' ? 'external'
     then p||jsonb_build_object('recipe',public.mat_receptapi_summary(p->'recipe')) else p end order by ord)
    from jsonb_array_elements(new.plan->'proposals') with ordinality as x(p,ord)),
   'items',coalesce((select jsonb_agg(i) from jsonb_array_elements(new.plan->'items') i where i->'manual'='true'::jsonb),'[]'));
 end if;
 return new;
end
$$;
create trigger mat_receptapi_sanitize_archive before insert or update of plan on public.mat_plan_archive
 for each row execute function public.mat_receptapi_sanitize_archive();

create function public.mat_receptapi_blocked(recipe jsonb, limits text[]) returns boolean
language sql stable set search_path='' as $$
 select recipe ? 'externalUnavailable' or case when not recipe ? 'external' then false else
  not public.mat_receptapi_ready()
  or coalesce((recipe#>>'{external,expiresAt}')::timestamptz<=now(),true)
  or exists(select from public.mat_receptapi_removed where slug=recipe#>>'{external,slug}')
  or exists (
   select from unnest(limits) raw cross join lateral (select public.mat_strict_recipe_term(raw) as term) normalized
   where term<>'' and (exists (
     select from jsonb_array_elements_text(recipe#>'{external,allergens}') known
     where known=term or starts_with(known,term))
     or exists (select from regexp_split_to_table(lower(concat_ws(' ',recipe->>'name',recipe->>'description',recipe->>'steps',recipe->>'tags')),
                 '[^[:alpha:]]+') word where starts_with(word,term))
     or (position(' ' in term)>0 and position(term in lower(concat_ws(' ',recipe->>'name',recipe->>'description',recipe->>'steps',recipe->>'tags')))>0)
   )
  )
 end
$$;

create function public.mat_guard_receptapi_recipe() returns trigger
language plpgsql set search_path='' as $$
declare recipe jsonb; family_id uuid;
begin
 if tg_table_name='proposals' then
  select r.data,w.family into recipe,family_id from public.recipes r join public.weeks w on w.id=r.week where r.id=new.recipe;
 else
  select r.data,w.family into recipe,family_id from public.proposals p join public.recipes r on r.id=p.recipe
   join public.weeks w on w.id=p.week where p.id=new.proposal;
 end if;
 if recipe ? 'external' then
  perform 1 from public.mat_receptapi_maintenance for share;
  if (recipe#>>'{external,expiresAt}')::timestamptz>now()+interval '30 days' then
   raise exception 'Receptets lagringstid är ogiltig.';
  end if;
 end if;
 if public.mat_receptapi_blocked(recipe,public.mat_active_recipe_limits(family_id,new.week,tg_table_name='proposals')) then
  raise exception 'Receptet är inte längre tillgängligt eller passar inte hushållets uteslutningar.';
 end if;
 return new;
end
$$;
create trigger mat_guard_receptapi_proposal before insert or update of recipe on public.proposals
 for each row execute function public.mat_guard_receptapi_recipe();
create trigger mat_guard_receptapi_vote before insert or update of proposal on public.votes
 for each row execute function public.mat_guard_receptapi_recipe();
create trigger mat_guard_receptapi_meal before insert or update of proposal on public.meals
 for each row execute function public.mat_guard_receptapi_recipe();

create function public.mat_receptapi_cleanup(removed text[] default '{}', complete boolean default false, purge_all boolean default false)
returns void language plpgsql security definer set search_path='' as $$
declare target uuid;
begin
 -- Serialize removal with the state marker. A completed poll advances from its start,
 -- so removals that arrive during pagination are covered by the next overlapping poll.
 perform 1 from public.mat_receptapi_maintenance for update;
 insert into public.mat_receptapi_removed(slug) select slug from unnest(removed) slug
 where slug ~ '^[a-z0-9][a-z0-9-]{0,159}$' on conflict do nothing;
 delete from public.mat_receptapi_cache c where purge_all or expires_at<=now() or exists(
  select from jsonb_array_elements(c.recipes) r join public.mat_receptapi_removed t on t.slug=r#>>'{external,slug}');
 for target in
  with expired as (
   update public.recipes r set data=public.mat_receptapi_summary(r.data)
   where r.data ? 'external' and (purge_all
    or (r.data#>>'{external,expiresAt}')::timestamptz<=now()
    or exists(select from public.mat_receptapi_removed t where t.slug=r.data#>>'{external,slug}')
    or exists(select from public.weeks w where w.id=r.week and w.start_on+7<=(now() at time zone 'Europe/Stockholm')::date))
   returning r.id,r.week
  ), erased as (
   delete from public.ingredients i using expired where i.recipe=expired.id
  )
  select distinct e.week from expired e join public.proposals p on p.recipe=e.id
  join public.meals m on m.proposal=p.id
 loop
  perform public.mat_refresh_shopping(target);
 end loop;
 if complete then
  update public.mat_receptapi_maintenance set checked_at=attempted_at;
 end if;
 if purge_all then
  update public.mat_receptapi_maintenance set checked_at=null,attempted_at=null;
  delete from public.mat_receptapi_removed;
 end if;
 delete from public.mat_receptapi_removed where removed_at<now()-interval '31 days';
 delete from public.mat_receptapi_quota where utc_day<(now() at time zone 'UTC')::date-7;
end
$$;

alter function public.mat_snapshot(date) rename to mat_snapshot_before_receptapi;
revoke all on function public.mat_snapshot_before_receptapi(date) from public,anon,authenticated,service_role;
create function public.mat_snapshot(requested date default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare state jsonb; offers jsonb; history boolean; limits text[];
begin
 state:=public.mat_snapshot_before_receptapi(requested);
 if state is null or not exists(select from jsonb_array_elements(state->'proposals') p where p->'recipe' ?| array['external','externalUnavailable'])
 then return state; end if;
 history:=(state->>'start')::date+7<=(now() at time zone 'Europe/Stockholm')::date;
 limits:=public.mat_active_recipe_limits((state->>'householdId')::uuid,(state->>'weekId')::uuid);
 select coalesce(jsonb_agg(case when p->'recipe' ? 'externalUnavailable' or (p->'recipe' ? 'external'
   and (history or public.mat_receptapi_blocked(p->'recipe',case when state->>'status'='ready' then '{}' else limits end)))
   then p||jsonb_build_object('recipe',public.mat_receptapi_summary(p->'recipe')) else p end order by ord),'[]')
 into offers from jsonb_array_elements(state->'proposals') with ordinality as x(p,ord);
 if history then
  state:=state||jsonb_build_object('items',coalesce(
   (select jsonb_agg(i) from jsonb_array_elements(state->'items') i where i->'manual'='true'::jsonb),'[]'));
 end if;
 return state||jsonb_build_object('proposals',offers);
end
$$;
revoke all on function public.mat_snapshot(date) from public,anon;
grant execute on function public.mat_snapshot(date) to authenticated;

revoke all on function public.mat_receptapi_reserve(text),public.mat_receptapi_begin_maintenance(),
 public.mat_receptapi_ready(),public.mat_receptapi_cleanup(text[],boolean,boolean),
 public.mat_receptapi_cache_read(text),public.mat_receptapi_cache_write(text,jsonb,integer)
 from public,anon,authenticated;
grant execute on function public.mat_receptapi_reserve(text),public.mat_receptapi_begin_maintenance(),
 public.mat_receptapi_ready(),public.mat_receptapi_cleanup(text[],boolean,boolean),
 public.mat_receptapi_cache_read(text),public.mat_receptapi_cache_write(text,jsonb,integer) to service_role;
revoke all on function public.mat_receptapi_summary(jsonb),public.mat_receptapi_blocked(jsonb,text[]),
 public.mat_receptapi_sanitize_archive(),public.mat_guard_receptapi_recipe() from public,anon,authenticated,service_role;
create or replace function public.mat_claim_week_plan(actor uuid,manual boolean,has_ai boolean,requested date,scheduled boolean,change_day integer,change_slot integer,exclusions jsonb,replan_ack boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; target public.weeks; config jsonb; dinners jsonb; kept jsonb; history jsonb;
begin
 if manual is distinct from true or scheduled is distinct from false then return null; end if;
 result:=public.mat_claim_week_plan_before_meal_preferences(actor,manual,false,requested,scheduled,change_day,change_slot,exclusions,replan_ack);
 if result is null then return null; end if;
 select * into target from public.weeks where lease=(result->>'lease')::uuid;
 select meal_preferences into config from public.families where id=target.family;
 select coalesce(jsonb_agg(jsonb_build_object('date',w.start_on+m.day,'category',r.data->>'category')),'[]')
 into dinners from public.weeks w join public.meals m on m.week=w.id
 join public.proposals p on p.id=m.proposal join public.recipes r on r.id=p.recipe
 where w.family=target.family and w.status='ready' and w.id<>target.id
  and w.start_on+m.day between target.start_on-29 and target.start_on+35;
 select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'day',p.day,'slot',p.slot,'recipe',r.data||'{"ingredients":[]}'::jsonb)),'[]')
 into kept from public.proposals p join public.recipes r on r.id=p.recipe
 where p.week=target.id and not exists(select 1 from public.planning_pauses x where x.family=target.family and x.day_on=target.start_on+p.day)
  and (change_day is not null and (p.day<>change_day or change_slot is not null and p.slot<>change_slot)
    or coalesce((result#>>'{settings,appendOnly}')::boolean,false)
       and not (result#>'{settings,days}' @> jsonb_build_array(p.day)));
 select coalesce(jsonb_agg(distinct past.recipe),'[]') into history from (
  select case when r.data ? 'external' then public.mat_receptapi_summary(r.data) else r.data end as recipe from public.weeks w join public.meals m on m.week=w.id
  join public.proposals p on p.id in (m.proposal,m.original) join public.recipes r on r.id=p.recipe
  where w.family=target.family and (w.start_on<target.start_on or w.id=target.id and replan_ack is not null)
  union
  select p->'recipe' from public.weeks w join public.mat_plan_archive a on a.week=w.id
  cross join lateral jsonb_array_elements(a.plan->'meals') m
  cross join lateral jsonb_array_elements(a.plan->'proposals') p
  where w.family=target.family and w.start_on<=target.start_on and p->>'id' in (m->>'proposal',m->>'original')
 ) past;
 result:=jsonb_set(result,'{settings,exclude}',to_jsonb(public.mat_active_recipe_limits(target.family,target.id,true)));
 return result||jsonb_build_object('mealLimits',jsonb_build_object('start',target.start_on,'preferences',config,'finalized',dinners),
  'catalogKept',kept,'catalogHistory',history);
end
$$;

commit;
