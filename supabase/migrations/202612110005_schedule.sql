-- Scheduling is inert until the operator configures the isolated or approved deployment.
create table public.mat_schedule (
 family uuid primary key references public.families on delete cascade, config jsonb not null
);
create table public.mat_push_devices (
 endpoint text primary key, user_id uuid not null references public.members on delete cascade,
 subscription jsonb not null
);
create table public.mat_push_preferences (
 user_id uuid primary key references public.members on delete cascade, kinds text[] not null
);
create table public.mat_push_sent (
 week uuid references public.weeks on delete cascade, kind text, endpoint text,
 primary key(week,kind,endpoint)
);
create table public.mat_ready_events (
 week uuid primary key references public.weeks on delete cascade, created timestamptz not null default now()
);
alter table public.mat_schedule enable row level security;
alter table public.mat_push_devices enable row level security;
alter table public.mat_push_preferences enable row level security;
alter table public.mat_push_sent enable row level security;
alter table public.mat_ready_events enable row level security;
revoke all on public.mat_schedule,public.mat_push_devices,public.mat_push_preferences,public.mat_push_sent,public.mat_ready_events from public,anon,authenticated;

create function public.mat_default_schedule() returns jsonb language sql immutable set search_path='' as $$
 select '{"generate":{"enabled":true,"day":0,"time":"18:00"},"tuesday":{"enabled":true,"day":1,"time":"19:00"},"wednesday":{"enabled":true,"day":2,"time":"18:00"},"shopping":{"enabled":true,"day":3,"time":"15:00"},"ready":true}'::jsonb
$$;

create function public.mat_slot_due(target_family uuid, kind text, at_time timestamptz, window_minutes integer, require_enabled boolean default true)
returns boolean language sql stable set search_path='' as $$
 with slot as (
  select coalesce((select config from public.mat_schedule where family=target_family),public.mat_default_schedule())->kind as cfg,
   at_time at time zone 'Europe/Stockholm' as local_time
 ), timing as (
  select cfg, local_time, date_trunc('week',local_time)::date+(cfg->>'day')::integer+(cfg->>'time')::time as due from slot
 )
 select coalesce((not require_enabled or (cfg->>'enabled')::boolean) and local_time>=due
   and local_time<due+make_interval(mins=>window_minutes),false) from timing
$$;

create function public.mat_notification_settings(config jsonb default null, kinds text[] default null, device jsonb default null, remove_endpoint text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.members; slot text; value jsonb; new_endpoint text;
 allowed text[]:=array['generate','tuesday','wednesday','shopping','ready'];
begin
 select * into m from public.members where user_id=auth.uid();
 if not found then raise exception 'Anslut till en familj först.'; end if;
 if config is not null then
  if jsonb_typeof(config->'ready') is distinct from 'boolean' then raise exception 'Ogiltigt notisschema.'; end if;
  foreach slot in array allowed[1:4] loop
   value:=config->slot;
   if jsonb_typeof(value->'enabled') is distinct from 'boolean'
    or coalesce(value->>'day','') !~ '^[0-6]$'
    or coalesce(value->>'time','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
   then raise exception 'Ogiltig dag eller tid.'; end if;
  end loop;
  if pg_column_size(config)>2048 then raise exception 'För stort schema.'; end if;
  insert into public.mat_schedule values(m.family,config) on conflict(family) do update set config=excluded.config;
 end if;
 if kinds is not null then
  if cardinality(kinds)>5 or not kinds <@ allowed then raise exception 'Ogiltigt notisval.'; end if;
  insert into public.mat_push_preferences values(m.user_id,kinds) on conflict(user_id) do update set kinds=excluded.kinds;
 end if;
 if remove_endpoint is not null then
  delete from public.mat_push_devices d where d.endpoint=remove_endpoint and d.user_id=m.user_id;
 end if;
 if device is not null then
  new_endpoint:=device->>'endpoint';
  if new_endpoint is null or length(new_endpoint)>2048 or new_endpoint !~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/'
   or coalesce(device#>>'{keys,p256dh}','') !~ '^[A-Za-z0-9_-]{87}$'
   or coalesce(device#>>'{keys,auth}','') !~ '^[A-Za-z0-9_-]{22}$'
   or pg_column_size(device)>4096 then raise exception 'Enhetens pushprenumeration är ogiltig.'; end if;
  perform 1 from public.members where user_id=m.user_id for update;
  if (select count(*) from public.mat_push_devices where user_id=m.user_id)>=5
    and not exists(select 1 from public.mat_push_devices d where d.endpoint=new_endpoint and d.user_id=m.user_id)
  then raise exception 'Högst fem enheter per konto.'; end if;
  insert into public.mat_push_devices values(new_endpoint,m.user_id,device)
   on conflict on constraint mat_push_devices_pkey do update set user_id=excluded.user_id,subscription=excluded.subscription;
 end if;
 return jsonb_build_object(
  'schedule',coalesce((select s.config from public.mat_schedule s where s.family=m.family),public.mat_default_schedule()),
  'kinds',coalesce((select p.kinds from public.mat_push_preferences p where p.user_id=m.user_id),allowed),
  'endpoints',coalesce((select jsonb_agg(d.endpoint) from public.mat_push_devices d where d.user_id=m.user_id),'[]'));
end $$;

create function public.mat_mark_ready() returns trigger language plpgsql set search_path='' as $$
begin
 if new.status='ready' and old.status<>'ready'
   and (select count(*) from public.ballots where week=new.id)>=2
   and not exists(select 1 from public.members m where m.family=new.family
     and not exists(select 1 from public.ballots b where b.week=new.id and b.user_id=m.user_id))
 then
  insert into public.mat_ready_events(week) values(new.id) on conflict do nothing;
 end if;
 return new;
end $$;
create trigger mat_ready_event after update of status on public.weeks for each row execute function public.mat_mark_ready();
create function public.mat_planning_start(target_family uuid) returns date
language sql stable set search_path='' as $$
 with date_info as (select date_trunc('week',now() at time zone 'Europe/Stockholm')::date as current_start)
 select case when exists(select 1 from public.weeks w where w.family=target_family
   and w.start_on=current_start+7 and w.source is not null)
   or public.mat_slot_due(target_family,'generate',now(),10080)
 then current_start+7 else current_start end from date_info
$$;
revoke all on function public.mat_planning_start(uuid) from public,anon,authenticated;

create or replace function public.mat_claim_for_week(actor uuid, manual boolean, has_ai boolean, requested date, scheduled boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare m public.members; f public.families; w public.weeks; target date; lease_id uuid; prefs jsonb; recent jsonb; liked jsonb; reactions jsonb; use_ai boolean; plan jsonb; active jsonb; missing jsonb; selected_days jsonb; append_only boolean;
begin
 select * into m from public.members where user_id=actor;
 if not found then raise exception 'Anslut till en familj först.'; end if;
 select * into f from public.families where id=m.family for update;
 target:=coalesce(requested,public.mat_planning_start(f.id));
 if requested is not null and target not in (
  date_trunc('week',now() at time zone 'Europe/Stockholm')::date,
  date_trunc('week',now() at time zone 'Europe/Stockholm')::date+7
 ) then return null; end if;
 if scheduled and not public.mat_slot_due(f.id,'generate',now(),40) then return null; end if;
 insert into public.weeks(family,start_on,settings) values(f.id,target,f.settings) on conflict(family,start_on) do nothing;
 select * into w from public.weeks where family=f.id and start_on=target for update;
 if w.status='generating' and w.leased_at>=now()-interval '2 minutes' then return null; end if;
 if w.status='ready' then return null; end if;
 if scheduled and (w.source is not null or exists(select 1 from public.proposals where week=w.id)
   or exists(select 1 from public.votes where week=w.id)
   or (select count(*) from public.generation_log where week=w.id)>=2
   or exists(select 1 from public.generation_log where week=w.id and started>now()-interval '10 minutes'))
 then return null; end if;
 plan:=case when w.source is null then f.settings else w.settings end;
 select coalesce(jsonb_agg(s.value order by s.value::integer),'[]') into active from jsonb_array_elements(plan->'days') s
 where not exists(select 1 from public.planning_pauses p where p.family=f.id and p.day_on=target+s.value::integer);
 if active='[]' then return null; end if;
 select coalesce(jsonb_agg(s.value order by s.value::integer),'[]') into missing from jsonb_array_elements(active) s
 where not exists(select 1 from public.proposals p where p.week=w.id and p.day=s.value::integer);
 append_only:=w.source is not null and missing<>'[]';
 if w.source is not null and not append_only and (not manual or exists(select 1 from public.votes where week=w.id)) then return null; end if;
 selected_days:=case when append_only then missing else active end;
 if w.error is not null and not manual and not scheduled then return null; end if;
 if manual and m.seat<>0 then raise exception 'Bara familjens administratör kan skapa om förslagen.'; end if;
 if w.status='generating' then update public.generation_log set outcome='expired' where id=w.lease; end if;
 lease_id:=gen_random_uuid();
 use_ai:=public.mat_ai_available(w.attempts,has_ai,(f.settings->>'ai')::boolean);
 if use_ai then
  perform pg_advisory_xact_lock(180018);
  use_ai:=(select count(*)<3 from public.generation_log where attempt is not null
    and started>=date_trunc('day',now() at time zone 'UTC') at time zone 'UTC');
 end if;
 update public.weeks set status='generating',settings=plan,leased_at=now(),lease=lease_id,generation_revision=f.generation_revision,attempts=attempts+use_ai::integer,error=null where id=w.id;
 insert into public.generation_log(id,week,attempt) values(lease_id,w.id,case when use_ai then w.attempts+1 else null end);
 select jsonb_agg(x.preferences||jsonb_build_object(
  'favorites',(x.preferences->'favorites')||coalesce((select jsonb_agg(recipe_name) from (select recipe_name from public.ratings where user_id=x.user_id and label in ('favorite','like') order by label,recipe_name limit 24) a),'[]'),
  'avoid',(x.preferences->'avoid')||coalesce((select jsonb_agg(recipe_name) from public.ratings where user_id=x.user_id and label='avoid'),'[]')
 )) into prefs from public.members x where family=f.id;
 select coalesce(jsonb_agg(distinct r.data->>'name'),'[]') into recent
 from public.weeks h join public.meals meal on meal.week=h.id join public.proposals p on p.id=meal.proposal join public.recipes r on r.id=p.recipe
 where h.family=f.id and h.start_on>=target-7*(f.settings->>'avoidWeeks')::integer and h.start_on<target;
 select coalesce(jsonb_agg(to_jsonb(t)),'[]') into liked from (
  select r.data->>'name' as name,count(v.proposal)::integer as "votes" from public.weeks h join public.proposals p on p.week=h.id
  join public.recipes r on r.id=p.recipe left join public.votes v on v.proposal=p.id
  where h.family=f.id and h.status='ready' and h.start_on>=target-28 and h.start_on<target
  group by p.id,r.data order by count(v.proposal) desc limit 24
 ) t;
 select coalesce(jsonb_agg(to_jsonb(t)),'[]') into reactions from (
  select distinct r.recipe_name as name,r.label from public.ratings r join public.members x on x.user_id=r.user_id
  where x.family=f.id order by r.label,r.recipe_name limit 24
 ) t;
 return jsonb_build_object('lease',lease_id,'start',target,'settings',plan||jsonb_build_object('days',selected_days,'appendOnly',append_only),'prefs',prefs,'history',recent,'signals',liked,'ratings',reactions,'useAI',use_ai);
end $$;

create or replace function public.mat_claim(actor uuid, manual boolean, has_ai boolean) returns jsonb
language sql security definer set search_path='' as $$
 select public.mat_claim_for_week(actor,manual,has_ai,null,false)
$$;
revoke all on function public.mat_claim_for_week(uuid,boolean,boolean,date,boolean),
 public.mat_slot_due(uuid,text,timestamptz,integer,boolean),public.mat_default_schedule(),public.mat_mark_ready()
 from public,anon,authenticated;
grant execute on function public.mat_claim_for_week(uuid,boolean,boolean,date,boolean) to service_role;
revoke all on function public.mat_notification_settings(jsonb,text[],jsonb,text) from public,anon;
grant execute on function public.mat_notification_settings(jsonb,text[],jsonb,text) to authenticated;

create function public.mat_schedule_targets() returns table(actor uuid,start_on date)
language sql security definer set search_path='' as $$
 select m.user_id,t.start_on
 from public.members m join public.families f on f.id=m.family
 cross join lateral (select date_trunc('week',now() at time zone 'Europe/Stockholm')::date+7 as start_on) t
 left join public.weeks w on w.family=f.id and w.start_on=t.start_on
 where m.seat=0 and public.mat_slot_due(f.id,'generate',now(),40)
 and w.source is null and w.status is distinct from 'ready'
 and not exists(select 1 from public.generation_log g where g.week=w.id and g.started>now()-interval '10 minutes')
 and (select count(*) from public.generation_log g where g.week=w.id)<2
 and exists(select 1 from jsonb_array_elements_text(f.settings->'days') d
   where not exists(select 1 from public.planning_pauses p where p.family=f.id and p.day_on=t.start_on+d.value::integer))
 order by m.family limit 1
$$;

create function public.mat_take_notices(mode text, actor uuid default null, selected_endpoint text default null)
returns table(subscription jsonb, kind text, start_on date, remaining integer, ready boolean)
language plpgsql security definer set search_path='' as $$
declare next_start date:=date_trunc('week',now() at time zone 'Europe/Stockholm')::date+7;
begin
 if mode='test' then
  return query select d.subscription,'test'::text,next_start,0,false from public.mat_push_devices d
  where d.user_id=actor and d.endpoint=selected_endpoint;
  return;
 end if;
 if mode not in ('tick','ready') then return; end if;
 return query
 with candidates as (
  select w.id as week_id,d.endpoint,d.subscription,w.start_on,k.name as kind,
   (select count(*)::integer from public.shopping s where s.week=w.id and not s.deleted and not s.checked and not s.home) as remaining,
   w.status='ready' as ready
  from public.weeks w
  join public.members m on m.family=w.family
  join public.mat_push_devices d on d.user_id=m.user_id
  left join public.mat_push_preferences p on p.user_id=m.user_id
  left join public.mat_schedule s on s.family=w.family
  cross join (values('generate'),('tuesday'),('wednesday'),('shopping'),('ready')) k(name)
  where k.name=any(coalesce(p.kinds,array['generate','tuesday','wednesday','shopping','ready']))
   and (actor is null or exists(select 1 from public.members a where a.user_id=actor and a.family=w.family))
   and (
    (k.name='ready' and w.status='ready' and w.start_on=next_start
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

create function public.mat_remove_push_device(value jsonb) returns void language sql security definer set search_path='' as $$
 delete from public.mat_push_devices d where d.endpoint=value->>'endpoint' and d.subscription=value
$$;

create function public.mat_claim_test_notice(actor uuid) returns boolean language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.members where user_id=actor for update;
 if not found then return false; end if;
 insert into public.mat_push_test_limit(user_id,last_sent) values(actor,now())
 on conflict(user_id) do update set last_sent=excluded.last_sent
 where public.mat_push_test_limit.last_sent<now()-interval '1 minute';
 return found;
end $$;

create table public.mat_push_test_limit (
 user_id uuid primary key references public.members on delete cascade,last_sent timestamptz not null
);
alter table public.mat_push_test_limit enable row level security;
revoke all on public.mat_push_test_limit from public,anon,authenticated;

revoke all on function public.mat_schedule_targets(),public.mat_take_notices(text,uuid,text),
 public.mat_remove_push_device(jsonb),public.mat_claim_test_notice(uuid) from public,anon,authenticated;
grant execute on function public.mat_schedule_targets(),public.mat_take_notices(text,uuid,text),
 public.mat_remove_push_device(jsonb),public.mat_claim_test_notice(uuid) to service_role;

create or replace function public.mat_snapshot(requested date default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.members; f public.families; w public.weeks; current_start date; requested_start date; planned jsonb; paused jsonb; active jsonb; stale boolean;
begin
 if auth.uid() is null then raise exception 'Logga in för att fortsätta.'; end if;
 select * into m from public.members where user_id=auth.uid();
 if not found then return null; end if;
 select * into f from public.families where id=m.family;
 current_start:=public.mat_planning_start(f.id);
 requested_start:=coalesce(date_trunc('week',requested::timestamp)::date,current_start);
 select * into w from public.weeks where family=f.id and start_on=requested_start;
 planned:=coalesce(w.settings,f.settings)->'days';
 paused:=public.mat_paused_days(f.id,requested_start);
 select coalesce(jsonb_agg(value order by value::integer),'[]') into active
 from jsonb_array_elements(planned) where not paused @> jsonb_build_array(value);
 select exists(select 1 from jsonb_array_elements_text(active) d where not exists(select 1 from public.proposals p where p.week=w.id and p.day=d.value::integer)) into stale;
 return jsonb_build_object(
 'me',m.user_id,'meName',m.name,'admin',m.seat=0,'family',f.name,'settings',f.settings,'preferences',m.preferences,
 'members',(select jsonb_agg(jsonb_build_object('id',x.user_id,'name',x.name,'done',b.user_id is not null) order by x.seat)
   from public.members x left join public.ballots b on b.user_id=x.user_id and b.week=w.id where x.family=f.id),
 'start',requested_start,'currentStart',current_start,'weekId',w.id,
 'plannedDays',planned,'pausedDays',paused,'activeDays',active,
 'pauseDates',coalesce((select jsonb_agg(day_on order by day_on) from public.planning_pauses where family=f.id and day_on>=(now() at time zone 'Europe/Stockholm')::date),'[]'),
 'status',case when active='[]' and w.status is distinct from 'ready' then 'waiting'
 when stale and (w.status is distinct from 'generating' or w.leased_at<now()-interval '2 minutes') and w.status is distinct from 'ready' then 'waiting'
 when w.status='generating' and w.leased_at<now()-interval '2 minutes' then case when w.source is null then 'waiting' else 'open' end else coalesce(w.status,'waiting') end,
 'source',w.source,'error',w.error,'attempts',coalesce(w.attempts,0),
 'proposals',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'day',p.day,'slot',p.slot,'recipe',r.data||jsonb_build_object('ingredients',
   (select jsonb_agg(jsonb_build_object('name',i.name,'amount',i.amount,'unit',i.unit,'group',i.shop_group) order by i.position)
     from public.ingredients i where i.recipe=r.id))) order by p.day,p.slot)
   from public.proposals p join public.recipes r on r.id=p.recipe where p.week=w.id and not paused @> jsonb_build_array(p.day)),'[]'),
 'votes',coalesce((select jsonb_object_agg(v.day,v.proposal) from public.votes v where v.week=w.id and v.user_id=m.user_id),'{}'),
 'results',case when w.results_visible then coalesce((select jsonb_agg(jsonb_build_object('day',v.day,'user',v.user_id,'proposal',v.proposal)) from public.votes v where v.week=w.id),'[]') else '[]'::jsonb end,
 'meals',coalesce((select jsonb_agg(jsonb_build_object('day',day,'proposal',proposal,'portions',portions,'reason',reason,'decider',decider,'original',original) order by day) from public.meals where week=w.id),'[]'),
 'items',coalesce((select jsonb_agg(jsonb_build_object('key',key,'name',name,'amount',amount,'unit',unit,'group',shop_group,'checked',checked,'home',home,'manual',manual,'deleted',deleted,'changed',changed) order by name) from public.shopping where week=w.id),'[]'),
 'history',coalesce((select jsonb_agg(to_jsonb(h) order by h.start desc) from (
   select start_on as start,status from public.weeks where family=f.id and status='ready' and start_on<>requested_start
   union
   select distinct date_trunc('week',day_on::timestamp)::date as start,'paused' as status
   from public.planning_pauses p where family=f.id and day_on<current_start and date_trunc('week',day_on::timestamp)::date<>requested_start
   and not exists(select 1 from public.weeks x where x.family=f.id and x.status='ready' and p.day_on between x.start_on and x.start_on+6)
   order by start desc limit 52
 ) h),'[]'),
 'ratings',coalesce((select jsonb_object_agg(recipe_name,label) from public.ratings where user_id=m.user_id),'{}'));
end $$;
