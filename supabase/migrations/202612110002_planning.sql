-- Apply after 202612110001. Existing weeks, votes, meals and policies remain intact.
create table public.planning_pauses (
 family uuid not null references public.families on delete cascade,
 day_on date not null,
 primary key(family,day_on)
);
alter table public.planning_pauses enable row level security;
revoke all on public.planning_pauses from public, anon, authenticated;

create function public.mat_paused_days(target_family uuid, week_start date) returns jsonb
language sql stable set search_path='' as $$
 select coalesce(jsonb_agg(day_on-week_start order by day_on),'[]') from public.planning_pauses
 where family=target_family and day_on between week_start and week_start+6
$$;
revoke all on function public.mat_paused_days(uuid,date) from public, anon, authenticated;

create function public.mat_change_pause(target_family uuid, data jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare first_day date; last_day date; today date:=(now() at time zone 'Europe/Stockholm')::date;
 pause boolean; changed date[]; affected public.weeks;
begin
 -- Caller already holds the family lock.
 if data->'confirmed' is distinct from 'true'::jsonb or jsonb_typeof(data->'paused') is distinct from 'boolean'
 then raise exception 'Bekräfta ändringen av planeringsuppehållet.'; end if;
 if coalesce(data->>'from','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or coalesce(data->>'to','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
 then raise exception 'Ange två giltiga datum.'; end if;
 first_day:=(data->>'from')::date; last_day:=(data->>'to')::date; pause:=(data->>'paused')::boolean;
 if first_day < today or last_day < first_day or last_day-first_day>365 or last_day>today+730
 then raise exception 'Välj ett kommande datumintervall på högst 366 dagar inom de närmaste två åren.'; end if;
 if pause then
  with inserted as (
   insert into public.planning_pauses(family,day_on)
   select target_family,first_day+n from generate_series(0,last_day-first_day) n
   where not exists(select 1 from public.weeks w where w.family=target_family and w.status='ready' and first_day+n between w.start_on and w.start_on+6)
   on conflict do nothing returning day_on
  ) select array_agg(day_on) into changed from inserted;
 else
  with removed as (
   delete from public.planning_pauses p where p.family=target_family and p.day_on between first_day and last_day
   and not exists(select 1 from public.weeks w where w.family=target_family and w.status='ready' and p.day_on between w.start_on and w.start_on+6)
   returning day_on
  ) select array_agg(day_on) into changed from removed;
 end if;

 for affected in select * from public.weeks w where w.family=target_family and w.status<>'ready'
   and exists(select 1 from unnest(changed) d where d-w.start_on in (select value::integer from jsonb_array_elements_text(w.settings->'days')))
   for update
 loop
   delete from public.votes where week=affected.id and (affected.start_on+day)=any(changed);
   delete from public.ballots where week=affected.id;
   update public.generation_log set outcome='expired' where id=affected.lease and outcome is null;
   update public.weeks set status=case when source is null then 'waiting' else 'open' end,lease=null,error=null where id=affected.id;
 end loop;
 return jsonb_build_object('changed',coalesce(cardinality(changed),0));
end $$;
revoke all on function public.mat_change_pause(uuid,jsonb) from public, anon, authenticated;


create or replace function public.mat_finalize(target uuid) returns void language plpgsql set search_path='' as $$
declare w public.weeks; day_no integer; winner uuid; tie_user uuid; next_seat integer; reason_text text;
 top_count integer; tied uuid[]; rotation integer[];
begin
 select * into w from public.weeks where id=target;
 if w.status <> 'open' then return; end if;
 select next_tie into next_seat from public.families where id=w.family for update;
 select array_agg(seat order by seat) into rotation from public.members where family=w.family;
 for day_no in select distinct day from public.proposals where week=target and not exists(select 1 from public.planning_pauses x where x.family=w.family and x.day_on=w.start_on+day) order by day
 loop
  select array_agg(id order by slot) filter(where score=max_score),max(max_score) into tied,top_count
  from (
   select p.id,p.slot,count(v.proposal) score,max(count(v.proposal)) over() max_score
   from public.proposals p left join public.votes v on v.proposal=p.id
   where p.week=target and p.day=day_no group by p.id,p.slot
  ) result;
  winner:=tied[1]; tie_user:=null;
  reason_text:=case when top_count=0 then 'Automatiskt vald' else 'Flest röster' end;
  if top_count>0 and cardinality(tied)>1 then
   select m.user_id,m.seat,v.proposal into tie_user,next_seat,winner from public.members m join public.votes v on v.user_id=m.user_id
   where m.family=w.family and v.week=target and v.day=day_no and v.proposal=any(tied)
   order by (m.seat<next_seat),m.seat limit 1;
   next_seat:=rotation[array_position(rotation,next_seat)%cardinality(rotation)+1];
   reason_text:='Utslagsröst';
  end if;
  insert into public.meals(week,day,proposal,portions,reason,decider,original)
  select target,day_no,winner,(r.data->>'portions')::integer,reason_text,tie_user,winner
  from public.proposals p join public.recipes r on r.id=p.recipe where p.id=winner;
 end loop;
 update public.families set next_tie=next_seat where id=w.family;
 update public.weeks set status='ready',
   results_visible=(select count(*) from public.ballots where week=target)>=greatest(2,cardinality(rotation))
 where id=target;
 perform public.mat_refresh_shopping(target);
end $$;

create or replace function public.mat_snapshot(requested date default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.members; f public.families; w public.weeks; current_start date; requested_start date; planned jsonb; paused jsonb; active jsonb; stale boolean;
begin
 if auth.uid() is null then raise exception 'Logga in för att fortsätta.'; end if;
 select * into m from public.members where user_id=auth.uid();
 if not found then return null; end if;
 select * into f from public.families where id=m.family;
 current_start:=public.mat_week((f.settings->>'release')::integer);
 requested_start:=coalesce(requested,current_start);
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
 'start',coalesce(requested,current_start),'currentStart',current_start,'weekId',w.id,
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

create or replace function public.mat_command(action text, data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); m public.members; f public.families; w public.weeks; d integer; token text;
 proposal_id uuid; requested date; value jsonb; label_value text; item_key text; amount_value numeric; unit_value text; group_value text;
begin
 if uid is null then raise exception 'Logga in för att fortsätta.'; end if;
 if action in ('create','join') then
  perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
  if exists(select 1 from public.members where user_id=uid) then raise exception 'Du tillhör redan en familj.'; end if;
  if coalesce(length(btrim(data->>'name')),0) not between 1 and 40 then raise exception 'Ange ett visningsnamn med 1–40 tecken.'; end if;
  if action='create' then
   if coalesce(length(btrim(data->>'family')),0) not between 1 and 50 then raise exception 'Ange ett familjenamn med 1–50 tecken.'; end if;
   insert into public.families(name) values(btrim(data->>'family')) returning * into f;
  else
   token:=data->>'token';
   if token is null or token !~ '^[a-f0-9]{48}$' then raise exception 'Ogiltig inbjudan.'; end if;
   select fam.* into f from public.families fam join public.invites i on i.family=fam.id
   where i.token_hash=extensions.digest(token,'sha256') and i.expires>now() and i.used is null for update of fam;
   if f.id is null then raise exception 'Inbjudan är förbrukad eller har gått ut.'; end if;
   update public.families set generation_revision=generation_revision+1 where id=f.id;
   update public.invites set used=now() where token_hash=extensions.digest(token,'sha256') and used is null and expires>now();
   if not found then raise exception 'Inbjudan är förbrukad eller har gått ut.'; end if;
  end if;
  insert into public.members(user_id,family,name,seat) select uid,f.id,btrim(data->>'name'),coalesce(max(seat)+1,0) from public.members where family=f.id;
  return '{}'::jsonb;
 end if;

 select * into m from public.members where user_id=uid;
 if not found then raise exception 'Anslut till en familj först.'; end if;
 select * into f from public.families where id=m.family for update;
 if action='pause' then return public.mat_change_pause(f.id,data);
 elsif action='invite' then
  if m.seat<>0 then raise exception 'Bara familjens administratör kan bjuda in.'; end if;
  delete from public.invites where family=f.id;
  token:=encode(extensions.gen_random_bytes(24),'hex');
  insert into public.invites(token_hash,family) values(extensions.digest(token,'sha256'),f.id);
  return jsonb_build_object('token',token);
 elsif action='settings' then
  if m.seat<>0 then raise exception 'Bara familjens administratör kan ändra gemensamma inställningar.'; end if;
  value:=data->'settings';
  if value is null or jsonb_typeof(value->'days') is distinct from 'array' then raise exception 'Kontrollera familjens inställningar.'; end if;
  if jsonb_array_length(value->'days') not between 1 and 7 or exists(select 1 from jsonb_array_elements(value->'days') x where x::text !~ '^[0-6]$')
  or (select count(distinct x) from jsonb_array_elements(value->'days') x)<>jsonb_array_length(value->'days')
  or coalesce(value->>'options','') !~ '^[23]$' or coalesce(value->>'dinner','') !~ '^([1-9]|1[0-5])$'
  or coalesce(value->>'boxes','') !~ '^([0-9]|1[0-5])$' or coalesce(value->>'minutes','') !~ '^([1-9]|[1-9][0-9]|1[01][0-9]|120)$'
  or (value->>'minutes')::integer <5 or coalesce(value->>'avoidWeeks','') !~ '^[0-8]$'
  or coalesce(value->>'release','') !~ '^[0-6]$'
  or jsonb_typeof(value->'ai') is distinct from 'boolean' or jsonb_typeof(value->'budget') is distinct from 'boolean'
  or not public.mat_text_array(value->'exclude',25) then raise exception 'Kontrollera familjens inställningar.'; end if;
  update public.families set settings=(select jsonb_object_agg(k,value->k) from unnest(
    array['days','options','dinner','boxes','minutes','budget','exclude','avoidWeeks','release','ai']) k),
    generation_revision=generation_revision+1 where id=f.id;
  return '{}'::jsonb;
 elsif action='preferences' then
  value:=data->'preferences';
  if not public.mat_text_array(value->'avoid',20) or not public.mat_text_array(value->'allergies',20) or not public.mat_text_array(value->'favorites',20)
    or coalesce(length(btrim(data->>'name')),0) not between 1 and 40 then raise exception 'Kontrollera namn och matpreferenser.'; end if;
  value:=jsonb_build_object('avoid',value->'avoid','allergies',value->'allergies','favorites',value->'favorites');
  update public.members set name=btrim(data->>'name'),preferences=value where user_id=uid;
  if m.preferences<>value then update public.families set generation_revision=generation_revision+1 where id=f.id; end if;
  return '{}'::jsonb;
 end if;

 requested:=(data->>'start')::date;
 select * into w from public.weeks where family=f.id and start_on=requested for update;
 if not found then raise exception 'Veckan finns inte ännu.'; end if;
 if requested < (date_trunc('week',now() at time zone 'Europe/Stockholm')::date) and action<>'rate'
 then raise exception 'Veckan är avslutad.'; end if;
 if action in ('vote','confirm','close') then
  if action in ('confirm','close') and w.status='ready' then return '{}'::jsonb; end if;
  if w.status<>'open' then raise exception 'Röstningen är inte öppen.'; end if;
  if action='vote' then
   d:=(data->>'day')::integer; proposal_id:=(data->>'proposal')::uuid;
   if not exists(select 1 from public.proposals where week=w.id and day=d and id=proposal_id) then raise exception 'Välj ett av dagens alternativ.'; end if;
   if exists(select 1 from public.planning_pauses where family=f.id and day_on=w.start_on+d) then raise exception 'Dagen har hoppats över.'; end if;
   if exists(select 1 from public.votes where week=w.id and day=d and user_id=uid and proposal=proposal_id) then return '{}'::jsonb; end if;
   delete from public.ballots where week=w.id and user_id=uid;
   insert into public.votes values(w.id,d,uid,proposal_id) on conflict(week,day,user_id) do update set proposal=excluded.proposal;
  elsif action='confirm' then
   if not exists(select 1 from jsonb_array_elements_text(w.settings->'days') s where not exists(
     select 1 from public.planning_pauses p where p.family=f.id and p.day_on=w.start_on+s.value::integer))
   or exists(select 1 from jsonb_array_elements_text(w.settings->'days') s
     where not exists(select 1 from public.planning_pauses p where p.family=f.id and p.day_on=w.start_on+s.value::integer)
     and not exists(select 1 from public.votes v where v.week=w.id and v.day=s.value::integer and v.user_id=uid))
   then raise exception 'Välj en rätt för varje aktiv dag.'; end if;
   insert into public.ballots values(w.id,uid) on conflict do nothing;
   if (select count(*) from public.ballots where week=w.id) >= greatest(2,(select count(*) from public.members where family=f.id))
   then perform public.mat_finalize(w.id); end if;
  else
   if m.seat<>0 or data->'confirmed' is distinct from 'true'::jsonb then raise exception 'Bekräfta att röstningen ska avslutas som administratör.'; end if;
   if exists(select 1 from jsonb_array_elements_text(w.settings->'days') s
     where not exists(select 1 from public.planning_pauses p where p.family=f.id and p.day_on=w.start_on+s.value::integer)
     and not exists(select 1 from public.proposals p where p.week=w.id and p.day=s.value::integer))
     or not exists(select 1 from public.proposals p where p.week=w.id and not exists(
       select 1 from public.planning_pauses x where x.family=f.id and x.day_on=w.start_on+p.day))
   then raise exception 'Aktiva dagar behöver matförslag innan veckan kan avslutas.'; end if;
   perform public.mat_finalize(w.id);
  end if;
 elsif action in ('replace','portions','add','item','rate') then
  if w.status<>'ready' then raise exception 'Matsedeln är inte klar.'; end if;
  if action in ('replace','portions') then
   if data->'confirmed' is distinct from 'true'::jsonb then raise exception 'Bekräfta ändringen för familjen.'; end if;
   d:=(data->>'day')::integer;
   if action='replace' then
    proposal_id:=(data->>'proposal')::uuid;
    if not exists(select 1 from public.proposals where week=w.id and day=d and id=proposal_id) then raise exception 'Välj ett av dagens alternativ.'; end if;
    update public.meals set proposal=proposal_id where week=w.id and day=d;
   else
    amount_value:=(data->>'portions')::integer;
    if amount_value is null or amount_value not between 1 and 30 then raise exception 'Välj 1–30 portioner.'; end if;
    update public.meals set portions=amount_value where week=w.id and day=d and proposal=(data->>'proposal')::uuid;
    if not found then raise exception 'Matsedeln har ändrats. Öppna det aktuella receptet.'; end if;
   end if;
   perform public.mat_refresh_shopping(w.id);
  elsif action='rate' then
   label_value:=data->>'label'; proposal_id:=(data->>'proposal')::uuid;
   select r.data->>'name' into token from public.meals meal join public.proposals p on meal.proposal=p.id
   join public.recipes r on r.id=p.recipe where meal.week=w.id and p.id=proposal_id;
   if token is null then raise exception 'Receptet ingår inte i matsedeln.'; end if;
   if label_value is null then delete from public.ratings where user_id=uid and recipe_name=token;
   elsif label_value in ('favorite','like','avoid') then
    insert into public.ratings values(uid,token,label_value) on conflict(user_id,recipe_name) do update set label=excluded.label;
   else raise exception 'Välj en giltig matpreferens.'; end if;
   update public.families set generation_revision=generation_revision+1 where id=f.id;
  elsif action='add' then
   token:=btrim(data->>'name'); amount_value:=(data->>'amount')::numeric; unit_value:=data->>'unit'; group_value:=data->>'group';
   if coalesce(length(token),0) not between 1 and 70 or amount_value is null or amount_value not between 0.01 and 10000
   or unit_value is null or unit_value not in ('g','kg','ml','cl','dl','l','tsk','msk','st')
   or group_value is null or group_value not in ('Frukt och grönt','Kött och chark','Mejeri och ägg','Bröd','Skafferi','Frysvaror','Kryddor och smaksättning','Övrigt')
   then raise exception 'Kontrollera varans namn, mängd och enhet.'; end if;
   insert into public.shopping(week,key,name,amount,unit,shop_group,manual) values(w.id,'manual:'||gen_random_uuid(),token,amount_value,unit_value,group_value,true);
  else
   item_key:=data->>'key'; value:=data->'patch';
   if value ? 'amount' and ((value->>'amount') is null or (value->>'amount')::numeric not between 0.01 and 10000) then raise exception 'Ange en giltig mängd.'; end if;
   update public.shopping set
    checked=case when value ? 'amount' and (value->>'amount')::numeric<>amount then false else coalesce((value->>'checked')::boolean,checked) end,
    home=case when value ? 'amount' and (value->>'amount')::numeric<>amount then false else coalesce((value->>'home')::boolean,home) end,
    deleted=coalesce((value->>'deleted')::boolean,deleted),changed=coalesce((value->>'changed')::boolean,changed),
    amount=coalesce((value->>'amount')::numeric,amount)
   where week=w.id and key=item_key;
   if not found then raise exception 'Varan har redan ändrats eller tagits bort.'; end if;
  end if;
 else raise exception 'Okänd åtgärd.'; end if;
 return '{}'::jsonb;
end $$;

create or replace function public.mat_claim(actor uuid, manual boolean, has_ai boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare m public.members; f public.families; w public.weeks; target date; lease_id uuid; prefs jsonb; recent jsonb; liked jsonb; reactions jsonb; use_ai boolean; plan jsonb; active jsonb; missing jsonb; selected_days jsonb; append_only boolean;
begin
 select * into m from public.members where user_id=actor;
 if not found then raise exception 'Anslut till en familj först.'; end if;
 select * into f from public.families where id=m.family for update;
 target:=public.mat_week((f.settings->>'release')::integer);
 insert into public.weeks(family,start_on,settings) values(f.id,target,f.settings) on conflict(family,start_on) do nothing;
 select * into w from public.weeks where family=f.id and start_on=target for update;
 if w.status='generating' and w.leased_at>=now()-interval '2 minutes' then return null; end if;
 if w.status='ready' then return null; end if;
 plan:=case when w.source is null then f.settings else w.settings end;
 select coalesce(jsonb_agg(s.value order by s.value::integer),'[]') into active from jsonb_array_elements(plan->'days') s
 where not exists(select 1 from public.planning_pauses p where p.family=f.id and p.day_on=target+s.value::integer);
 if active='[]' then return null; end if;
 select coalesce(jsonb_agg(s.value order by s.value::integer),'[]') into missing from jsonb_array_elements(active) s
 where not exists(select 1 from public.proposals p where p.week=w.id and p.day=s.value::integer);
 append_only:=w.source is not null and missing<>'[]';
 if w.source is not null and not append_only and (not manual or exists(select 1 from public.votes where week=w.id)) then return null; end if;
 selected_days:=case when append_only then missing else active end;
 if w.error is not null and not manual then return null; end if;
 if manual and m.seat<>0 then raise exception 'Bara familjens administratör kan skapa om förslagen.'; end if;
 if w.status='generating' then update public.generation_log set outcome='expired' where id=w.lease; end if;
 lease_id:=gen_random_uuid();
 use_ai:=public.mat_ai_available(w.attempts,has_ai,(f.settings->>'ai')::boolean);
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

create or replace function public.mat_publish(lease_id uuid, origin text, config jsonb, recipes_json jsonb, failure text default null)
returns boolean language plpgsql security definer set search_path='' as $$
declare w public.weeks; family_id uuid; current_revision bigint; recipe_id uuid; recipe jsonb; idx integer:=0; day_no integer; slot_no integer;
begin
 select family into family_id from public.weeks where lease=lease_id;
 if not found then return false; end if;
 select generation_revision into current_revision from public.families where id=family_id for update;
 select * into w from public.weeks where lease=lease_id and status='generating' for update;
 if not found then return false; end if;
 if current_revision<>w.generation_revision then failure:='Matinställningarna ändrades medan recepten skapades. Skapa nya förslag.'; end if;
 if failure is not null then
  update public.weeks set status=case when source is null then 'waiting' else 'open' end,lease=null,error=failure where id=w.id;
  update public.generation_log set outcome='error' where id=lease_id;
  return true;
 end if;
 if origin not in ('ai','reserve') or jsonb_array_length(recipes_json)<>jsonb_array_length(config->'days')*(config->>'options')::integer then
  raise exception 'Ogiltig receptuppsättning.';
 end if;
 if coalesce((config->>'appendOnly')::boolean,false) then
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
   insert into public.proposals(week,day,slot,recipe) values(w.id,day_no,slot_no,recipe_id);
  end loop;
 end loop;
 update public.weeks set status='open',lease=null,source=case when w.source='reserve' then 'reserve' else origin end,error=null where id=w.id;
 update public.generation_log set outcome=origin where id=lease_id;
 return true;
end $$;
