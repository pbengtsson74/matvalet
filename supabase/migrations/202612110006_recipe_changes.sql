alter table public.weeks add column temporary_exclusions jsonb not null default '[]';
alter table public.generation_log add column replace_day integer, add column replace_slot integer, add column requested_exclusions jsonb;

create or replace function public.mat_claim_recipes(actor uuid, manual boolean, has_ai boolean, requested date, scheduled boolean, change_day integer, change_slot integer, exclusions jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare m public.members; f public.families; w public.weeks; target date; lease_id uuid; prefs jsonb; recent jsonb; liked jsonb; reactions jsonb; use_ai boolean; plan jsonb; active jsonb; missing jsonb; selected_days jsonb; append_only boolean; scoped boolean:=change_day is not null; requested_exclusions jsonb;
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
 if (scoped or exclusions is not null) and (not manual or scheduled) then return null; end if;
 if change_slot is not null and not scoped then raise exception 'Välj en dag.'; end if;
 if exclusions is not null and (scoped or not public.mat_text_array(exclusions,20))
 then raise exception 'Ange högst 20 tillfälliga uteslutningar.'; end if;
 if (scoped or exclusions is not null) and
    (select count(*) from public.generation_log where week=w.id)>=12
 then raise exception 'Veckans gräns för nya receptförslag är nådd.'; end if;
 requested_exclusions:=coalesce(exclusions,w.temporary_exclusions);

 if scheduled and (w.source is not null or exists(select 1 from public.proposals where week=w.id)
   or exists(select 1 from public.votes where week=w.id)
   or (select count(*) from public.generation_log where week=w.id)>=2
   or exists(select 1 from public.generation_log where week=w.id and started>now()-interval '10 minutes'))
 then return null; end if;
 plan:=case when w.source is null then f.settings else w.settings end;
 select coalesce(jsonb_agg(s.value order by s.value::integer),'[]') into active from jsonb_array_elements(plan->'days') s
 where not exists(select 1 from public.planning_pauses p where p.family=f.id and p.day_on=target+s.value::integer);
 if active='[]' then return null; end if;
 if scoped then
  if not (active @> jsonb_build_array(change_day))
    or not exists(select 1 from public.proposals p where p.week=w.id and p.day=change_day and (change_slot is null or p.slot=change_slot))
  then raise exception 'Välj ett befintligt förslag på en aktiv dag.'; end if;
  if exists(select 1 from public.votes v where v.week=w.id and v.day=change_day)
  then raise exception 'Dagens förslag är låsta eftersom någon redan har röstat.'; end if;
 elsif exclusions is not null and exists(select 1 from public.votes v where v.week=w.id) then
  raise exception 'Tillfälliga uteslutningar kan ändras innan någon har röstat på veckan.';
 end if;
 select coalesce(jsonb_agg(s.value order by s.value::integer),'[]') into missing from jsonb_array_elements(active) s
 where not exists(select 1 from public.proposals p where p.week=w.id and p.day=s.value::integer);
 append_only:=not scoped and exclusions is null and w.source is not null and missing<>'[]';
 if not scoped and w.source is not null and not append_only and (not manual or exists(select 1 from public.votes where week=w.id)) then return null; end if;
 selected_days:=case when scoped then jsonb_build_array(change_day) when append_only then missing else active end;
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
 insert into public.generation_log(id,week,attempt,replace_day,replace_slot,requested_exclusions)
 values(lease_id,w.id,case when use_ai then w.attempts+1 else null end,change_day,change_slot,exclusions);
 select jsonb_agg(x.preferences||jsonb_build_object(
  'favorites',(x.preferences->'favorites')||coalesce((select jsonb_agg(recipe_name) from (select recipe_name from public.ratings where user_id=x.user_id and label in ('favorite','like') order by label,recipe_name limit 24) a),'[]'),
  'avoid',(x.preferences->'avoid')||coalesce((select jsonb_agg(recipe_name) from public.ratings where user_id=x.user_id and label='avoid'),'[]')
 )) into prefs from public.members x where family=f.id;
 select coalesce(jsonb_agg(distinct r.data->>'name'),'[]') into recent
 from public.weeks h join public.meals meal on meal.week=h.id join public.proposals p on p.id=meal.proposal join public.recipes r on r.id=p.recipe
 where h.family=f.id and h.start_on>=target-7*(f.settings->>'avoidWeeks')::integer and h.start_on<target;
 if scoped or append_only then
  recent:=recent||coalesce((select jsonb_agg(r.data->>'name') from public.recipes r where r.week=w.id),'[]');
 end if;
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
 return jsonb_build_object('lease',lease_id,'start',target,'settings',plan||jsonb_build_object('days',selected_days,'appendOnly',append_only,'exclude',(f.settings->'exclude')||requested_exclusions,'options',case when change_slot is not null then 1 else (plan->>'options')::integer end),'prefs',prefs,'history',recent,'signals',liked,'ratings',reactions,'useAI',use_ai,'randomize',scoped and change_slot is null);
end $$;


revoke all on function public.mat_claim_recipes(uuid,boolean,boolean,date,boolean,integer,integer,jsonb) from public,anon,authenticated;
grant execute on function public.mat_claim_recipes(uuid,boolean,boolean,date,boolean,integer,integer,jsonb) to service_role;
create or replace function public.mat_claim_for_week(actor uuid, manual boolean, has_ai boolean, requested date, scheduled boolean)
returns jsonb language sql security definer set search_path='' as $$
 select public.mat_claim_recipes(actor,manual,has_ai,requested,scheduled,null,null,null)
$$;
create or replace function public.mat_publish(lease_id uuid, origin text, config jsonb, recipes_json jsonb, failure text default null)
returns boolean language plpgsql security definer set search_path='' as $$
declare w public.weeks; family_id uuid; current_revision bigint; recipe_id uuid; recipe jsonb; idx integer:=0; day_no integer; slot_no integer; job public.generation_log;
begin
 select family into family_id from public.weeks where lease=lease_id;
 if not found then return false; end if;
 select generation_revision into current_revision from public.families where id=family_id for update;
 select * into w from public.weeks where lease=lease_id and status='generating' for update;
 if not found then return false; end if;
 select * into job from public.generation_log g where g.id=lease_id;
 if current_revision<>w.generation_revision then failure:='Matinställningarna ändrades medan recepten skapades. Skapa nya förslag.'; end if;
 if failure is not null then
  update public.weeks set status=case when source is null then 'waiting' else 'open' end,lease=null,error=failure where id=w.id;
  update public.generation_log set outcome='error' where id=lease_id;
  return true;
 end if;
 if origin not in ('ai','reserve') or jsonb_array_length(recipes_json)<>jsonb_array_length(config->'days')*(config->>'options')::integer then
  raise exception 'Ogiltig receptuppsättning.';
 end if;
 if job.replace_day is not null then
  if config->'days'<>jsonb_build_array(job.replace_day) or
     (config->>'options')::integer<> (case when job.replace_slot is null then (w.settings->>'options')::integer else 1 end)
  then raise exception 'Ogiltigt byte av recept.'; end if;
  if exists(select 1 from public.votes v where v.week=w.id and v.day=job.replace_day) then return false; end if;
  delete from public.recipes r using public.proposals p
   where r.id=p.recipe and p.week=w.id and p.day=job.replace_day and (job.replace_slot is null or job.replace_slot=p.slot);
 elsif coalesce((config->>'appendOnly')::boolean,false) then
  if exists(select 1 from public.proposals p where p.week=w.id and config->'days' @> jsonb_build_array(p.day)) then return false; end if;
 else
  delete from public.recipes where week=w.id;
 end if;
 for day_no in select value::integer from jsonb_array_elements_text(config->'days')
 loop
  for slot_no in 0..(config->>'options')::integer-1
  loop
   recipe:=recipes_json->idx; idx:=idx+1;
   insert into public.recipes(week,data) values(w.id,recipe-'ingredients') returning id into recipe_id;
   insert into public.ingredients(recipe,position,name,amount,unit,shop_group)
   select recipe_id,ord,i->>'name',(i->>'amount')::numeric,i->>'unit',i->>'group'
   from jsonb_array_elements(recipe->'ingredients') with ordinality as x(i,ord);
   insert into public.proposals(week,day,slot,recipe) values(w.id,day_no,coalesce(job.replace_slot,slot_no),recipe_id);
  end loop;
 end loop;
 update public.weeks set status='open',lease=null,temporary_exclusions=coalesce(job.requested_exclusions,w.temporary_exclusions),source=case when w.source='reserve' then 'reserve' else origin end,error=null where id=w.id;
 update public.generation_log set outcome=origin where id=lease_id;
 return true;
end $$;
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
  'temporaryExclusions',coalesce(w.temporary_exclusions,'[]'),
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
