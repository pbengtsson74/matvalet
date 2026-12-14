begin;

alter table public.families alter column settings set default
 '{"days":[0,1,2,3],"options":2,"dinner":2,"boxes":2,"minutes":40,"budget":true,"exclude":["fisk","skaldjur","bönor"],"avoidWeeks":3,"release":4,"ai":false}'::jsonb;

create or replace function public.mat_manual_week_allowed(target date, at_time timestamptz default now()) returns boolean
language sql stable set search_path='' as $$
 select target in (monday+7,monday+14)
 from (select date_trunc('week',at_time at time zone 'Europe/Stockholm')::date as monday) d
$$;

create or replace function public.mat_planning_start(target_family uuid) returns date
language sql stable set search_path='' as $$
 select date_trunc('week',now() at time zone 'Europe/Stockholm')::date
$$;

create function public.mat_plan_days(settings jsonb) returns jsonb
language sql immutable set search_path='' as $$
 select coalesce(jsonb_agg(day order by day),'[0,1,2,3]'::jsonb)
 from (select distinct value::integer as day from jsonb_array_elements_text(settings->'days')
       where value in ('0','1','2','3')) weekday
$$;
revoke all on function public.mat_plan_days(jsonb) from public,anon,authenticated,service_role;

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
   'favorites',(x.preferences->'favorites')||coalesce((select jsonb_agg(r.recipe_name) from public.ratings r where r.user_id=x.user_id and r.label in ('favorite','like')),'[]'),
   'avoid',(x.preferences->'avoid')||coalesce((select jsonb_agg(r.recipe_name) from public.ratings r where r.user_id=x.user_id and r.label='avoid'),'[]')
 )) into prefs from public.members x where x.family=f.id;
 select coalesce(jsonb_agg(jsonb_build_object('date',w.start_on+m.day,'category',r.data->>'category')),'[]')
 into dinners from public.weeks w join public.meals m on m.week=w.id
 join public.proposals p on p.id=m.proposal join public.recipes r on r.id=p.recipe
 where w.family=f.id and w.status='ready' and w.id<>target.id
  and w.start_on+m.day between target.start_on-29 and target.start_on+35;
 select coalesce(jsonb_agg(distinct past.recipe),'[]') into history from (
  select case when r.data ? 'external' then public.mat_receptapi_summary(r.data) else r.data end as recipe
  from public.weeks w join public.meals m on m.week=w.id
  join public.proposals p on p.id in (m.proposal,m.original) join public.recipes r on r.id=p.recipe
  where w.family=f.id and w.start_on<target.start_on
  union
  select p->'recipe' from public.weeks w join public.mat_plan_archive a on a.week=w.id
  cross join lateral jsonb_array_elements(a.plan->'meals') m
  cross join lateral jsonb_array_elements(a.plan->'proposals') p
  where w.family=f.id and w.start_on<=target.start_on and p->>'id' in (m->>'proposal',m->>'original')
 ) past;
 return jsonb_build_object('lease',lease_id,'start',target.start_on,'useAI',false,'prefs',prefs,'history','[]'::jsonb,
  'settings',plan||jsonb_build_object('days',active,'exclude',to_jsonb(public.mat_active_recipe_limits(f.id,target.id,true))),
  'mealLimits',jsonb_build_object('start',target.start_on,'preferences',f.meal_preferences,'finalized',dinners),
  'catalogKept','[]'::jsonb,'catalogHistory',history);
end
$$;

alter function public.mat_publish(uuid,text,jsonb,jsonb,text) rename to mat_publish_before_dev003;
revoke all on function public.mat_publish_before_dev003(uuid,text,jsonb,jsonb,text) from public,anon,authenticated,service_role;
create function public.mat_publish(lease_id uuid,origin text,config jsonb,recipes_json jsonb,failure text default null)
returns boolean language plpgsql security definer set search_path='' as $$
declare target public.weeks; family_id uuid; active jsonb;
begin
 select family into family_id from public.weeks where lease=lease_id;
 if not found then return false; end if;
 perform 1 from public.families where id=family_id and inactive_at is null for update;
 if not found then return false; end if;
 select * into target from public.weeks where lease=lease_id for update;
 if not found or target.source is not null or target.status<>'generating'
    or not public.mat_manual_week_allowed(target.start_on,clock_timestamp()) then return false; end if;
 if failure is null then
  select coalesce(jsonb_agg(value::integer order by value::integer),'[]') into active
  from jsonb_array_elements_text(public.mat_plan_days(target.settings)) s
  where not exists(select 1 from public.planning_pauses p where p.family=family_id and p.day_on=target.start_on+s.value::integer);
  if origin is distinct from 'reserve' or active='[]' or config->'days' is distinct from active
     or config->'options' is distinct from '2'::jsonb or coalesce((config->>'appendOnly')::boolean,false)
     or exists(select 1 from public.generation_log g where g.id=lease_id
       and (g.replace_day is not null or g.replace_slot is not null or g.replan_ack is not null or g.requested_exclusions is not null))
  then raise exception 'Ogiltig planering.'; end if;
 end if;
 return public.mat_publish_before_dev003(lease_id,origin,config,recipes_json,failure);
end
$$;
revoke all on function public.mat_publish(uuid,text,jsonb,jsonb,text) from public,anon,authenticated;
grant execute on function public.mat_publish(uuid,text,jsonb,jsonb,text) to service_role;

alter function public.mat_command(text,jsonb) rename to mat_command_before_dev003;
revoke all on function public.mat_command_before_dev003(text,jsonb) from public,anon,authenticated,service_role;
create function public.mat_command(action text,data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare m public.members; w public.weeks; target date; active integer[]; d integer; proposal_id uuid;
 member_count integer; confirmed_count integer; previous_vote uuid;
begin
 if action='settings' then
  data:=jsonb_set(data,'{settings}',(data->'settings')||jsonb_build_object('days',public.mat_plan_days(data->'settings'),'options',2));
 end if;
 if action='pause' and data->'paused'='false'::jsonb then
  m:=public.mat_lock_member(auth.uid());
  if m.user_id is not null and exists (
   select 1 from public.planning_pauses p join public.weeks planned_week on planned_week.family=p.family and p.day_on between planned_week.start_on and planned_week.start_on+6
   where p.family=m.family and p.day_on between (data->>'from')::date and (data->>'to')::date
    and planned_week.source is not null and planned_week.status<>'ready'
    and planned_week.settings->'days' @> jsonb_build_array(p.day_on-planned_week.start_on)
    and not exists(select 1 from public.proposals q where q.week=planned_week.id and q.day=p.day_on-planned_week.start_on)
  ) then raise exception 'En överhoppad dag utan förslag kan inte återöppnas efter att veckan har planerats.'; end if;
 end if;
 if action not in ('vote','confirm','close') then return public.mat_command_before_dev003(action,data); end if;

 m:=public.mat_lock_member(auth.uid());
 if m.user_id is null then raise exception 'Anslut till ett hushåll först.'; end if;
 target:=(data->>'start')::date;
 select * into w from public.weeks where family=m.family and start_on=target for update;
 if found and w.status='ready' and action='confirm' then return '{}'::jsonb; end if;
 if target is null or not public.mat_manual_week_allowed(target,clock_timestamp()) then
  raise exception 'Röstningen är stängd. Planera nästa eller nästnästa vecka.';
 end if;
 if w.id is null or w.status<>'open' then raise exception 'Röstningen är inte öppen.'; end if;
 select array_agg(value::integer order by value::integer) into active
 from jsonb_array_elements_text(w.settings->'days') s
 where not exists(select 1 from public.planning_pauses p where p.family=m.family and p.day_on=target+s.value::integer);
 if active is null then raise exception 'Veckan har inga aktiva middagsdagar.'; end if;
 if action='vote' then
  d:=(data->>'day')::integer;
  proposal_id:=(data->>'proposal')::uuid;
  if d is null or not d=any(active) or proposal_id is null or not exists(
   select 1 from public.proposals where week=w.id and day=d and id=proposal_id
  ) then raise exception 'Välj ett av dagens alternativ.'; end if;
  select proposal into previous_vote from public.votes where week=w.id and day=d and user_id=m.user_id;
  if previous_vote=proposal_id then
   delete from public.votes where week=w.id and day=d and user_id=m.user_id;
  else
   insert into public.votes values(w.id,d,m.user_id,proposal_id)
    on conflict(week,day,user_id) do update set proposal=excluded.proposal;
  end if;
  delete from public.ballots where week=w.id and user_id=m.user_id;
  return '{}'::jsonb;
 end if;

 select count(*) into member_count from public.members where family=m.family;
 if action='close' and (member_count<>2 or m.seat<>0 or data->'confirmed' is distinct from 'true'::jsonb
    or exists(select 1 from public.ballots b join public.members x on x.user_id=b.user_id
      where b.week=w.id and x.family=m.family and x.user_id<>m.user_id))
 then raise exception 'Bara ägaren kan fastställa manuellt när den andra medlemmen inte har bekräftat.'; end if;
 if exists(select from unnest(active) as active_day(value) where not exists(
   select 1 from public.votes v where v.week=w.id and v.day=active_day.value and v.user_id=m.user_id))
 then raise exception 'Välj en rätt för varje aktiv dag.'; end if;
 insert into public.ballots values(w.id,m.user_id) on conflict do nothing;
 if action='close' then
  insert into public.meals(week,day,proposal,portions,reason,decider,original)
  select w.id,v.day,v.proposal,(r.data->>'portions')::integer,'Fastställd av ägaren',null,v.proposal
  from public.votes v join public.proposals p on p.id=v.proposal join public.recipes r on r.id=p.recipe
  where v.week=w.id and v.user_id=m.user_id and v.day=any(active) order by v.day;
  update public.weeks set status='ready',results_visible=false where id=w.id;
  perform public.mat_refresh_shopping(w.id);
 else
  select count(*) into confirmed_count from public.ballots b join public.members x on x.user_id=b.user_id
   where b.week=w.id and x.family=m.family;
  if confirmed_count=member_count then perform public.mat_finalize(w.id); end if;
 end if;
 return '{}'::jsonb;
end
$$;
revoke all on function public.mat_command(text,jsonb) from public,anon;
grant execute on function public.mat_command(text,jsonb) to authenticated;

alter function public.mat_snapshot(date) rename to mat_snapshot_before_dev003;
revoke all on function public.mat_snapshot_before_dev003(date) from public,anon,authenticated,service_role;
create function public.mat_snapshot(requested date default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare state jsonb; eligible boolean; planned jsonb; active jsonb; generated boolean;
begin
 state:=public.mat_snapshot_before_dev003(requested);
 if state is null then return null; end if;
 eligible:=public.mat_manual_week_allowed((state->>'start')::date);
 generated:=state->>'source' is not null;
 planned:=case when generated then state->'plannedDays' else public.mat_plan_days(state->'settings') end;
 select coalesce(jsonb_agg(day order by day),'[]') into active
 from jsonb_array_elements(planned) d(day) where not (state->'pausedDays' @> jsonb_build_array(day));
 state:=state||jsonb_build_object('canPlan',eligible,'canGenerate',eligible and not generated and active<>'[]'
   and state->>'status' not in ('generating','ready'),'plannedDays',planned,'activeDays',active);
 if active='[]' and state->>'status'<>'ready' then
  state:=state||jsonb_build_object('status','paused');
 elsif not eligible and state->>'status'<>'ready' then
  state:=state||jsonb_build_object('status','closed','proposals','[]'::jsonb);
 elsif generated and state->>'status'='waiting' then
  state:=state||jsonb_build_object('status','open');
 end if;
 return state;
end
$$;
revoke all on function public.mat_snapshot(date) from public,anon;
grant execute on function public.mat_snapshot(date) to authenticated;

create or replace function public.mat_mark_ready() returns trigger
language plpgsql set search_path='' as $$
begin
 if new.status='ready' and old.status<>'ready'
   and public.mat_manual_week_allowed(new.start_on,clock_timestamp()) then
  insert into public.mat_ready_events(week) values(new.id) on conflict do nothing;
 end if;
 return new;
end
$$;

create or replace function public.mat_take_notices(mode text, actor uuid default null, selected_endpoint text default null)
returns table(subscription jsonb, kind text, start_on date, remaining integer, ready boolean)
language plpgsql security definer set search_path='' as $$
declare next_start date:=date_trunc('week',now() at time zone 'Europe/Stockholm')::date+7;
begin
 if mode='test' then
  return query select d.subscription,'test'::text,next_start,0,false from public.mat_push_devices d
  where public.mat_active_actor(actor) and d.user_id=actor and d.endpoint=selected_endpoint;
  return;
 end if;
 if mode not in ('tick','ready') then return; end if;
 return query
 with candidates as (
  select w.id as week_id,d.endpoint,d.subscription,w.start_on,k.name as kind,
   (select count(*)::integer from public.shopping s where s.week=w.id and not s.deleted and not s.checked and not s.home) as remaining,
   w.status='ready' as ready
  from public.weeks w join public.families f on f.id=w.family and f.inactive_at is null
  join public.members m on m.family=w.family
  join public.mat_push_devices d on d.user_id=m.user_id
  left join public.mat_push_preferences p on p.user_id=m.user_id
  left join public.mat_schedule s on s.family=w.family
  cross join (values('generate'),('tuesday'),('wednesday'),('shopping'),('ready')) k(name)
  where k.name=any(coalesce(p.kinds,array['generate','tuesday','wednesday','shopping','ready']))
   and (actor is null or exists(select 1 from public.members a where a.user_id=actor and a.family=w.family))
   and (
    (k.name='ready' and w.status='ready' and w.start_on in (next_start,next_start+7)
     and coalesce((s.config->>'ready')::boolean,true)
     and exists(select 1 from public.mat_ready_events e where e.week=w.id and e.created>now()-interval '10 minutes'))
    or (mode='tick' and k.name<>'ready' and w.start_on=next_start and public.mat_slot_due(w.family,k.name,now(),
        case when k.name='generate' then 40 else 10 end,k.name<>'generate')
       and (w.status='ready' or exists(select 1 from public.proposals p where p.week=w.id
         and not exists(select 1 from public.planning_pauses pause where pause.family=w.family and pause.day_on=w.start_on+p.day)))
       and (k.name<>'generate' or (w.source is not null and w.error is null))
       and ((w.status='ready' and k.name='shopping')
         or (w.status='open' and not exists(select 1 from public.ballots b where b.week=w.id and b.user_id=m.user_id))))
   )
 ), candidates_to_send as (
  select c.* from candidates c
  where not (c.kind='shopping' and c.ready and c.remaining=0)
   and not exists(select 1 from public.mat_push_sent sent where sent.week=c.week_id and sent.kind=c.kind and sent.endpoint=c.endpoint)
  order by c.week_id,c.kind,c.endpoint limit 40
 ), claimed as (
  insert into public.mat_push_sent(week,kind,endpoint)
   select c.week_id,c.kind,c.endpoint from candidates_to_send c on conflict do nothing
   returning week,mat_push_sent.kind,mat_push_sent.endpoint
 )
 select c.subscription,c.kind,c.start_on,c.remaining,c.ready from candidates_to_send c
 join claimed a on (a.week,a.kind,a.endpoint)=(c.week_id,c.kind,c.endpoint);
end $$;

commit;
