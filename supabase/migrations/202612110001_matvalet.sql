create extension if not exists pgcrypto with schema extensions;

create table public.families (
 id uuid primary key default gen_random_uuid(), name text not null,
 settings jsonb not null default '{"days":[0,1,2,3],"options":3,"dinner":2,"boxes":2,"minutes":40,"budget":true,"exclude":["fisk","skaldjur","bönor"],"avoidWeeks":3,"release":4,"ai":true}',
 next_tie integer not null default 0, generation_revision bigint not null default 0
);
create table public.members (
 user_id uuid primary key references auth.users on delete cascade, family uuid not null references public.families on delete cascade,
 name text not null, seat integer not null, preferences jsonb not null default '{"avoid":[],"allergies":[],"favorites":[]}',
 unique(family,seat)
);
create table public.invites (
 token_hash bytea primary key, family uuid not null references public.families on delete cascade,
 expires timestamptz not null default now()+interval '72 hours', used timestamptz
);
create table public.weeks (
 id uuid primary key default gen_random_uuid(), family uuid not null references public.families on delete cascade,
 start_on date not null check (extract(isodow from start_on)=1), settings jsonb not null, source text check(source in ('ai','reserve')),
 status text not null default 'waiting' check(status in ('waiting','generating','open','ready')),
 results_visible boolean not null default false,
 attempts integer not null default 0 check(attempts between 0 and 3), lease uuid, leased_at timestamptz, generation_revision bigint, error text,
 unique(family,start_on)
);
create table public.generation_log (
 id uuid primary key, week uuid not null references public.weeks on delete cascade, attempt integer,
 started timestamptz not null default now(), outcome text check(outcome in ('ai','reserve','error','expired'))
);
create table public.recipes (
 id uuid primary key default gen_random_uuid(), week uuid not null references public.weeks on delete cascade, data jsonb not null,
 unique(week,id)
);
create table public.ingredients (
 recipe uuid not null references public.recipes on delete cascade, position integer not null, name text not null, amount numeric not null check(amount>0),
 unit text not null, shop_group text not null, primary key(recipe,position)
);
create table public.proposals (
 id uuid primary key default gen_random_uuid(), week uuid not null references public.weeks on delete cascade,
 day integer not null check(day between 0 and 6), slot integer not null check(slot between 0 and 2),
 recipe uuid not null, foreign key(week,recipe) references public.recipes(week,id) on delete cascade,
 unique(week,day,slot), unique(week,day,id)
);
create table public.votes (
 week uuid not null, day integer not null, user_id uuid not null references public.members on delete cascade,
 proposal uuid not null, primary key(week,day,user_id),
 foreign key(week,day,proposal) references public.proposals(week,day,id) on delete cascade
);
create table public.ballots (
 week uuid not null references public.weeks on delete cascade, user_id uuid not null references public.members on delete cascade,
 primary key(week,user_id)
);
create table public.meals (
 week uuid not null, day integer not null, proposal uuid not null, portions integer not null check(portions between 1 and 30),
 reason text not null, decider uuid references public.members on delete set null, original uuid not null,
 foreign key(week,day,original) references public.proposals(week,day,id),
 primary key(week,day), foreign key(week,day,proposal) references public.proposals(week,day,id) on delete cascade
);
create table public.shopping (
 week uuid not null references public.weeks on delete cascade, key text not null,
 name text not null, amount numeric not null check(amount>0), unit text not null, shop_group text not null,
 manual boolean not null default false, checked boolean not null default false, home boolean not null default false,
 deleted boolean not null default false, changed boolean not null default false,
 base_amount numeric, base_unit text, primary key(week,key)
);
create table public.ratings (
 user_id uuid not null references public.members on delete cascade, recipe_name text not null, label text not null check(label in ('favorite','like','avoid')),
 primary key(user_id,recipe_name)
);
create index members_family_idx on public.members(family);
create index votes_week_proposal_idx on public.votes(week,proposal);
create index generation_week_idx on public.generation_log(week,started);
create index invites_family_idx on public.invites(family);
create index recipes_week_idx on public.recipes(week);

-- Base tables are private. The RPCs below grant only scoped operations and response fields.
do $$
declare t text;
begin
 foreach t in array array['families','members','invites','weeks','recipes','ingredients','proposals','votes','ballots','meals','shopping','ratings','generation_log']
 loop
   execute format('alter table public.%I enable row level security',t);
   execute format('revoke all on public.%I from public, anon, authenticated',t);
 end loop;
end $$;

create function public.mat_week(release_day integer, current_time_at timestamptz default now()) returns date
language sql stable set search_path='' as $$
 select (date_trunc('week', current_time_at at time zone 'Europe/Stockholm')::date +
  case when extract(isodow from current_time_at at time zone 'Europe/Stockholm') > release_day then 7 else 0 end)
$$;

create function public.mat_text_array(value jsonb, maximum integer) returns boolean language plpgsql immutable set search_path='' as $$
begin
 if jsonb_typeof(value) is distinct from 'array' then return false; end if;
 return jsonb_array_length(value)<=maximum and not exists (
 select 1 from jsonb_array_elements(value) x where jsonb_typeof(x) <> 'string' or length(btrim(x#>>'{}')) not between 1 and 60);
end $$;

create function public.mat_ingredient(name text) returns text language sql immutable set search_path='' as $$
 select case n when 'kycklingfiléer' then 'kycklingfilé' when 'kycklingfile' then 'kycklingfilé' when 'potatisar' then 'potatis'
 when 'morötter' then 'morot' when 'vitlöksklyfta' then 'vitlök' when 'vitlöksklyftor' then 'vitlök'
 when 'citroner' then 'citron' when 'gula lökar' then 'gul lök' when 'röda lökar' then 'rödlök' else n end
 from (select lower(regexp_replace(btrim(name),'\s+',' ','g')) n) v
$$;

create function public.mat_refresh_shopping(target uuid) returns void language plpgsql set search_path='' as $$
declare keys text[];
begin
 with ingredient_totals as (
  select public.mat_ingredient(i.name) name,
   case when i.unit in ('kg','g') then 'g' when i.unit in ('ml','cl','dl','l','liter','tsk','msk') then 'ml' when i.unit='styck' then 'st' else i.unit end unit,
   i.amount*m.portions/(r.data->>'portions')::numeric *
    case i.unit when 'kg' then 1000 when 'cl' then 10 when 'dl' then 100 when 'l' then 1000 when 'liter' then 1000 when 'tsk' then 5 when 'msk' then 15 else 1 end amount,
   i.shop_group
  from public.meals m join public.proposals p on p.id=m.proposal
  join public.recipes r on r.id=p.recipe join public.ingredients i on i.recipe=r.id where m.week=target
 ), totals as (
  select name,unit,round(sum(amount),4) amount,min(shop_group) shop_group from ingredient_totals group by name,unit
 ), formatted as (
  select name||':'||unit key,name,
   case when amount>=1000 and unit in ('g','ml') then round(amount/1000,4) else amount end amount,
   case when amount>=1000 and unit='g' then 'kg' when amount>=1000 and unit='ml' then 'l' else unit end unit,shop_group from totals
 ), upserted as (
  insert into public.shopping as s(week,key,name,amount,unit,shop_group,base_amount,base_unit)
  select target,key,name,amount,unit,shop_group,amount,unit from formatted
  on conflict(week,key) do update set
    amount=case when (s.base_amount,s.base_unit)=(excluded.base_amount,excluded.base_unit) then s.amount else excluded.amount end,
    unit=case when (s.base_amount,s.base_unit)=(excluded.base_amount,excluded.base_unit) then s.unit else excluded.unit end,
    checked=s.checked and (s.base_amount,s.base_unit)=(excluded.base_amount,excluded.base_unit),
    home=s.home and (s.base_amount,s.base_unit)=(excluded.base_amount,excluded.base_unit),
    deleted=s.deleted and (s.base_amount,s.base_unit)=(excluded.base_amount,excluded.base_unit),
    changed=s.changed or (s.base_amount,s.base_unit)<>(excluded.base_amount,excluded.base_unit),
    base_amount=excluded.base_amount,base_unit=excluded.base_unit,shop_group=excluded.shop_group
  returning key
 )
 select coalesce(array_agg(key),'{}') into keys from upserted;
 delete from public.shopping where week=target and not manual and not (key=any(keys));
end $$;

create function public.mat_finalize(target uuid) returns void language plpgsql set search_path='' as $$
declare w public.weeks; day_no integer; winner uuid; tie_user uuid; next_seat integer; reason_text text;
 top_count integer; tied uuid[]; rotation integer[];
begin
 select * into w from public.weeks where id=target;
 if w.status <> 'open' then return; end if;
 select next_tie into next_seat from public.families where id=w.family for update;
 select array_agg(seat order by seat) into rotation from public.members where family=w.family;
 for day_no in select distinct day from public.proposals where week=target order by day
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

create function public.mat_snapshot(requested date default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.members; f public.families; w public.weeks; current_start date;
begin
 if auth.uid() is null then raise exception 'Logga in för att fortsätta.'; end if;
 select * into m from public.members where user_id=auth.uid();
 if not found then return null; end if;
 select * into f from public.families where id=m.family;
 current_start:=public.mat_week((f.settings->>'release')::integer);
 select * into w from public.weeks where family=f.id and start_on=coalesce(requested,current_start);
 return jsonb_build_object(
 'me',m.user_id,'meName',m.name,'admin',m.seat=0,'family',f.name,'settings',f.settings,'preferences',m.preferences,
 'members',(select jsonb_agg(jsonb_build_object('id',x.user_id,'name',x.name,'done',b.user_id is not null) order by x.seat)
   from public.members x left join public.ballots b on b.user_id=x.user_id and b.week=w.id where x.family=f.id),
 'start',coalesce(requested,current_start),'currentStart',current_start,'weekId',w.id,
 'status',case when w.status='generating' and w.leased_at<now()-interval '2 minutes' then case when w.source is null then 'waiting' else 'open' end else coalesce(w.status,'waiting') end,
 'source',w.source,'error',w.error,'attempts',coalesce(w.attempts,0),
 'proposals',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'day',p.day,'slot',p.slot,'recipe',r.data||jsonb_build_object('ingredients',
   (select jsonb_agg(jsonb_build_object('name',i.name,'amount',i.amount,'unit',i.unit,'group',i.shop_group) order by i.position)
     from public.ingredients i where i.recipe=r.id))) order by p.day,p.slot)
   from public.proposals p join public.recipes r on r.id=p.recipe where p.week=w.id),'[]'),
 'votes',coalesce((select jsonb_object_agg(v.day,v.proposal) from public.votes v where v.week=w.id and v.user_id=m.user_id),'{}'),
 'results',case when w.results_visible then coalesce((select jsonb_agg(jsonb_build_object('day',v.day,'user',v.user_id,'proposal',v.proposal)) from public.votes v where v.week=w.id),'[]') else '[]'::jsonb end,
 'meals',coalesce((select jsonb_agg(jsonb_build_object('day',day,'proposal',proposal,'portions',portions,'reason',reason,'decider',decider,'original',original) order by day) from public.meals where week=w.id),'[]'),
 'items',coalesce((select jsonb_agg(jsonb_build_object('key',key,'name',name,'amount',amount,'unit',unit,'group',shop_group,'checked',checked,'home',home,'manual',manual,'deleted',deleted,'changed',changed) order by name) from public.shopping where week=w.id),'[]'),
 'history',coalesce((select jsonb_agg(jsonb_build_object('start',start_on,'status',status) order by start_on desc) from (select start_on,status from public.weeks where family=f.id and start_on<>coalesce(requested,current_start) and status='ready' order by start_on desc limit 52) h),'[]'),
 'ratings',coalesce((select jsonb_object_agg(recipe_name,label) from public.ratings where user_id=m.user_id),'{}'));
end $$;

create function public.mat_command(action text, data jsonb default '{}') returns jsonb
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
 if action='invite' then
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
   if exists(select 1 from public.ballots where week=w.id and user_id=uid) then raise exception 'Dina val är redan bekräftade.'; end if;
   d:=(data->>'day')::integer; proposal_id:=(data->>'proposal')::uuid;
   if not exists(select 1 from public.proposals where week=w.id and day=d and id=proposal_id) then raise exception 'Välj ett av dagens alternativ.'; end if;
   insert into public.votes values(w.id,d,uid,proposal_id) on conflict(week,day,user_id) do update set proposal=excluded.proposal;
  elsif action='confirm' then
   if (select count(*) from public.votes where week=w.id and user_id=uid)<>jsonb_array_length(w.settings->'days') then raise exception 'Välj en rätt för varje dag.'; end if;
   insert into public.ballots values(w.id,uid) on conflict do nothing;
   if (select count(*) from public.ballots where week=w.id) >= greatest(2,(select count(*) from public.members where family=f.id))
   then perform public.mat_finalize(w.id); end if;
  else
   if m.seat<>0 or data->'confirmed' is distinct from 'true'::jsonb then raise exception 'Bekräfta att röstningen ska avslutas som administratör.'; end if;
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

create function public.mat_ai_available(attempts integer, configured boolean, enabled boolean) returns boolean
language sql immutable set search_path='' as $$
 select configured and enabled and attempts between 0 and 2
$$;

create function public.mat_claim(actor uuid, manual boolean, has_ai boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare m public.members; f public.families; w public.weeks; target date; lease_id uuid; prefs jsonb; recent jsonb; liked jsonb; reactions jsonb; use_ai boolean;
begin
 select * into m from public.members where user_id=actor;
 if not found then raise exception 'Anslut till en familj först.'; end if;
 select * into f from public.families where id=m.family for update;
 target:=public.mat_week((f.settings->>'release')::integer);
 insert into public.weeks(family,start_on,settings) values(f.id,target,f.settings) on conflict(family,start_on) do nothing;
 select * into w from public.weeks where family=f.id and start_on=target for update;
 if w.status='generating' and w.leased_at>=now()-interval '2 minutes' then return null; end if;
 if w.status='ready' or (w.source is not null and (not manual or exists(select 1 from public.votes where week=w.id))) then return null; end if;
 if w.error is not null and not manual then return null; end if;
 if manual and m.seat<>0 then raise exception 'Bara familjens administratör kan skapa om förslagen.'; end if;
 if w.status='generating' then update public.generation_log set outcome='expired' where id=w.lease; end if;
 lease_id:=gen_random_uuid();
 use_ai:=public.mat_ai_available(w.attempts,has_ai,(f.settings->>'ai')::boolean);
 update public.weeks set status='generating',leased_at=now(),lease=lease_id,generation_revision=f.generation_revision,attempts=attempts+use_ai::integer,error=null where id=w.id;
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
 return jsonb_build_object('lease',lease_id,'start',target,'settings',f.settings,'prefs',prefs,'history',recent,'signals',liked,'ratings',reactions,'useAI',use_ai);
end $$;

create function public.mat_publish(lease_id uuid, origin text, config jsonb, recipes_json jsonb, failure text default null)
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
 delete from public.recipes where week=w.id;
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
 update public.weeks set status='open',lease=null,source=origin,settings=config,error=null where id=w.id;
 update public.generation_log set outcome=origin where id=lease_id;
 return true;
end $$;

revoke all on function public.mat_week(integer,timestamptz), public.mat_text_array(jsonb,integer), public.mat_ingredient(text),
 public.mat_refresh_shopping(uuid),public.mat_finalize(uuid),public.mat_snapshot(date),public.mat_command(text,jsonb),
 public.mat_ai_available(integer,boolean,boolean),public.mat_claim(uuid,boolean,boolean),public.mat_publish(uuid,text,jsonb,jsonb,text) from public,anon,authenticated;
grant execute on function public.mat_snapshot(date),public.mat_command(text,jsonb) to authenticated;
grant execute on function public.mat_claim(uuid,boolean,boolean),public.mat_publish(uuid,text,jsonb,jsonb,text) to service_role;
