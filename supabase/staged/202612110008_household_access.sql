-- Candidate migration. Apply only in an explicitly approved environment.
begin;

create table public.mat_household_invites (
 id uuid primary key default gen_random_uuid(),
 token_hash bytea unique not null,
 family uuid not null references public.families on delete cascade,
 email text not null,
 kind text not null check(kind in ('member','household')),
 expires timestamptz not null default now()+interval '72 hours',
 used timestamptz,
 revoked timestamptz
);
create index mat_household_invites_family_idx on public.mat_household_invites(family);
alter table public.mat_household_invites enable row level security;
revoke all on public.mat_household_invites from public,anon,authenticated;

-- Seat removal preserves completed votes and results. Membership still gates all access.
alter table public.votes drop constraint votes_user_id_fkey,
 add constraint votes_user_id_fkey foreign key(user_id) references auth.users on delete cascade;
alter table public.ballots drop constraint ballots_user_id_fkey,
 add constraint ballots_user_id_fkey foreign key(user_id) references auth.users on delete cascade;
alter table public.meals drop constraint meals_decider_fkey,
 add constraint meals_decider_fkey foreign key(decider) references auth.users on delete set null;

create function public.mat_lock_member(actor uuid) returns public.members
language plpgsql set search_path='' as $$
declare family_id uuid; member public.members;
begin
 select m.family into family_id from public.members m where m.user_id=actor;
 if not found then return null; end if;
 perform 1 from public.families f where f.id=family_id for update;
 select * into member from public.members m where m.user_id=actor and m.family=family_id;
 return member;
end $$;
revoke all on function public.mat_lock_member(uuid) from public,anon,authenticated;

-- Legacy tokens had no account binding. Preserve records and retire unused links.
update public.invites set used=now() where used is null;
alter function public.mat_command(text,jsonb) rename to mat_command_legacy;
revoke all on function public.mat_command_legacy(text,jsonb) from public,anon,authenticated;

create function public.mat_command(action text,data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); m public.members; invitation public.mat_household_invites;
 email_address text; family_id uuid; member_id uuid; token text; invite_kind text;
begin
 if uid is null then raise exception 'Logga in för att fortsätta.'; end if;
 if action in ('create','join','invite') then raise exception 'Använd en personlig hushållsinbjudan.'; end if;
 if action in ('inspectHouseholdInvite','acceptHouseholdInvite') then
  token:=data->>'token';
  if coalesce(token,'') !~ '^[a-f0-9]{48}$' then raise exception 'Inbjudan är ogiltig eller har gått ut.'; end if;
  if action='acceptHouseholdInvite' then perform pg_advisory_xact_lock(hashtextextended(uid::text,0)); end if;
  if exists(select 1 from public.members where user_id=uid) then raise exception 'Du tillhör redan ett hushåll.'; end if;
  select lower(btrim(email)) into email_address from auth.users where id=uid and email_confirmed_at is not null;
  select * into invitation from public.mat_household_invites i where i.token_hash=extensions.digest(token,'sha256')
    and i.email=email_address and i.expires>clock_timestamp() and i.used is null and i.revoked is null;
  if not found then raise exception 'Inbjudan gäller inte det här kontot eller är inte längre aktiv.'; end if;
  if action='inspectHouseholdInvite' then
   return jsonb_build_object('invitation',jsonb_build_object('kind',invitation.kind,'email',invitation.email,'family',
    (select name from public.families where id=invitation.family)));
  end if;
  if invitation.kind='household' then
   -- All household creation paths use the same lock before seat and count checks.
   perform pg_advisory_xact_lock(180025);
  end if;
  perform 1 from public.families where id=invitation.family for update;
  select * into invitation from public.mat_household_invites i where i.id=invitation.id
    and i.expires>clock_timestamp() and i.used is null and i.revoked is null for update;
  if not found then raise exception 'Inbjudan är inte längre aktiv.'; end if;
  if coalesce(length(btrim(data->>'name')),0) not between 1 and 40 then raise exception 'Ange ett visningsnamn med 1–40 tecken.'; end if;
  if invitation.kind='household' then
   if coalesce(length(btrim(data->>'family')),0) not between 1 and 50 then raise exception 'Ange ett hushållsnamn med 1–50 tecken.'; end if;
   if (select count(*) from public.families)>=10 then raise exception 'Matvalet har nått gränsen på tio hushåll.'; end if;
   insert into public.families(name) values(btrim(data->>'family')) returning id into family_id;
   insert into public.members(user_id,family,name,seat) values(uid,family_id,btrim(data->>'name'),0);
  else
   family_id:=invitation.family;
   if (select count(*) from public.members where family=family_id)>=2 or exists(select 1 from public.members where family=family_id and seat=1)
    then raise exception 'Hushållet har redan två medlemmar.'; end if;
   insert into public.members(user_id,family,name,seat) values(uid,family_id,btrim(data->>'name'),1);
   update public.families set generation_revision=generation_revision+1 where id=family_id;
  end if;
  update public.mat_household_invites set used=now() where id=invitation.id;
  return '{}'::jsonb;
 end if;

 m:=public.mat_lock_member(uid);
 if m.user_id is null then raise exception 'Anslut till ett hushåll först.'; end if;
 if m.seat<>0 and action in ('settings','close','householdInvite','revokeHouseholdInvite','removeHouseholdMember','renameHousehold') then
  raise exception 'Bara hushållets administratör kan utföra den här åtgärden.';
 end if;
 if action not in ('householdInvite','revokeHouseholdInvite','removeHouseholdMember','renameHousehold') then
  return public.mat_command_legacy(action,data);
 end if;
 if action='renameHousehold' then
  if jsonb_typeof(data->'name') is distinct from 'string' or coalesce(length(btrim(data->>'name')),0) not between 1 and 50
   then raise exception 'Ange ett hushållsnamn med 1–50 tecken.'; end if;
  update public.families set name=btrim(data->>'name') where id=m.family;
  return '{}'::jsonb;
 end if;
 if action='householdInvite' then
  email_address:=lower(btrim(data->>'email'));
  invite_kind:=data->>'kind';
  if invite_kind is null or invite_kind not in ('member','household') or coalesce(length(email_address),0) not between 3 and 254
     or email_address !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then raise exception 'Kontrollera e-postadress och typ av inbjudan.'; end if;
  if invite_kind='member' and (select count(*) from public.members where family=m.family)>=2 then
   raise exception 'Hushållet har redan två medlemmar.';
  end if;
  if invite_kind='household' and (select count(*) from public.families)>=10 then
   raise exception 'Matvalet har nått gränsen på tio hushåll.';
  end if;
  if exists(select 1 from public.members x join auth.users u on u.id=x.user_id
    where x.family=m.family and lower(btrim(u.email))=email_address) then raise exception 'Personen ingår redan i ditt hushåll.'; end if;
  update public.mat_household_invites set revoked=now()
    where family=m.family and kind=invite_kind and email=email_address and used is null and revoked is null;
  token:=encode(extensions.gen_random_bytes(24),'hex');
  insert into public.mat_household_invites(token_hash,family,email,kind)
    values(extensions.digest(token,'sha256'),m.family,email_address,invite_kind) returning * into invitation;
  return jsonb_build_object('token',token,'inviteId',invitation.id);
 elsif action='revokeHouseholdInvite' then
  update public.mat_household_invites set revoked=now()
   where family=m.family and id::text=data->>'inviteId' and used is null and revoked is null and expires>now();
  if not found then raise exception 'Inbjudan är inte längre aktiv.'; end if;
 else
  if data->'confirmed' is distinct from 'true'::jsonb then raise exception 'Bekräfta borttagningen.'; end if;
  select user_id into member_id from public.members where family=m.family and seat=1 and user_id::text=data->>'memberId';
  if not found then raise exception 'Medlemmen kunde inte hittas i hushållet.'; end if;
  delete from public.ballots b using public.weeks w where b.week=w.id and w.family=m.family and w.status<>'ready' and b.user_id=member_id;
  delete from public.votes v using public.weeks w where v.week=w.id and w.family=m.family and w.status<>'ready' and v.user_id=member_id;
  update public.mat_household_invites i set revoked=now() from auth.users u
   where u.id=member_id and lower(btrim(u.email))=i.email and i.family=m.family and i.used is null and i.revoked is null;
  delete from public.members where user_id=member_id and family=m.family;
  update public.families set generation_revision=generation_revision+1 where id=m.family;
 end if;
 return '{}'::jsonb;
end $$;
revoke all on function public.mat_command(text,jsonb) from public,anon;
grant execute on function public.mat_command(text,jsonb) to authenticated;

alter function public.mat_snapshot(date) rename to mat_snapshot_before_households;
revoke all on function public.mat_snapshot_before_households(date) from public,anon,authenticated;
create function public.mat_snapshot(requested date default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare m public.members; snapshot jsonb; pending jsonb; people jsonb;
begin
 if auth.uid() is null then raise exception 'Logga in för att fortsätta.'; end if;
 select * into m from public.members where user_id=auth.uid();
 if not found then return null; end if;
 snapshot:=public.mat_snapshot_before_households(requested);
 if snapshot is null then return null; end if;
 if m.seat=0 then
  select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'email',i.email,'kind',i.kind,'expires',i.expires) order by i.expires),'[]')
   into pending from public.mat_household_invites i where i.family=m.family and i.expires>now() and i.used is null and i.revoked is null;
 end if;
 select jsonb_agg(entry.person||jsonb_build_object('role',case when member.seat=0 then 'admin' else 'member' end) order by member.seat)
  into people from jsonb_array_elements(snapshot->'members') entry(person)
  join public.members member on member.user_id::text=entry.person->>'id' and member.family=m.family;
 return snapshot||jsonb_build_object('householdId',m.family,'members',coalesce(people,'[]'),'pendingInvites',coalesce(pending,'[]'));
end $$;
revoke all on function public.mat_snapshot(date) from public,anon;
grant execute on function public.mat_snapshot(date) to authenticated;

alter function public.mat_claim_week_plan(uuid,boolean,boolean,date,boolean,integer,integer,jsonb,boolean)
 rename to mat_claim_week_plan_before_households;
revoke all on function public.mat_claim_week_plan_before_households(uuid,boolean,boolean,date,boolean,integer,integer,jsonb,boolean)
 from public,anon,authenticated,service_role;
create function public.mat_claim_week_plan(actor uuid,manual boolean,has_ai boolean,requested date,scheduled boolean,change_day integer,change_slot integer,exclusions jsonb,replan_ack boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.members;
begin
 m:=public.mat_lock_member(actor);
 if m.user_id is null then raise exception 'Anslut till ett hushåll först.'; end if;
 if m.seat<>0 and (manual or scheduled or replan_ack is not null or change_day is not null or change_slot is not null or exclusions is not null)
 then raise exception 'Bara hushållets administratör kan ändra planeringen.'; end if;
 return public.mat_claim_week_plan_before_households(actor,manual,has_ai,requested,scheduled,change_day,change_slot,exclusions,replan_ack);
end $$;
revoke all on function public.mat_claim_week_plan(uuid,boolean,boolean,date,boolean,integer,integer,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.mat_claim_week_plan(uuid,boolean,boolean,date,boolean,integer,integer,jsonb,boolean) to service_role;

create or replace function public.mat_notification_settings(config jsonb default null, kinds text[] default null, device jsonb default null, remove_endpoint text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.members; slot text; value jsonb; new_endpoint text;
 allowed text[]:=array['generate','tuesday','wednesday','shopping','ready'];
begin
 m:=public.mat_lock_member(auth.uid());
 if m.user_id is null then raise exception 'Anslut till en familj först.'; end if;
 if config is not null then
  if m.seat<>0 then raise exception 'Bara administratören kan ändra hushållets schema.'; end if;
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
   on conflict on constraint mat_push_devices_pkey do update set subscription=excluded.subscription
   where public.mat_push_devices.user_id=excluded.user_id;
  if not found then raise exception 'Enheten är redan registrerad. Ta bort registreringen från det tidigare kontot först.'; end if;
 end if;
 return jsonb_build_object(
  'schedule',coalesce((select s.config from public.mat_schedule s where s.family=m.family),public.mat_default_schedule()),
  'kinds',coalesce((select p.kinds from public.mat_push_preferences p where p.user_id=m.user_id),allowed),
  'endpoints',coalesce((select jsonb_agg(d.endpoint) from public.mat_push_devices d where d.user_id=m.user_id),'[]'));
end $$;

create or replace function public.mat_schedule_targets() returns table(actor uuid,start_on date)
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
 order by m.family limit 3
$$;

-- Bind the claimed payload to the receiving member and household. The Edge Function
-- checks this again just before dispatch. Already delivered notifications cannot be recalled.
create function public.mat_notice_delivery_targets(mode text,actor uuid,selected_endpoint text)
returns table(subscription jsonb,kind text,start_on date,remaining integer,ready boolean,recipient uuid,family uuid)
language sql security definer set search_path='' as $$
 select t.subscription,t.kind,t.start_on,t.remaining,t.ready,m.user_id,m.family
 from public.mat_take_notices(mode,actor,selected_endpoint) t
 join public.mat_push_devices d on d.endpoint=t.subscription->>'endpoint' and d.subscription=t.subscription
 join public.members m on m.user_id=d.user_id
 where (actor is null or exists(select 1 from public.members a where a.user_id=actor and a.family=m.family))
$$;
create function public.mat_notice_delivery_allowed(recipient uuid,target_family uuid,device jsonb)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.members m join public.mat_push_devices d on d.user_id=m.user_id
 where m.user_id=recipient and m.family=target_family and d.endpoint=device->>'endpoint' and d.subscription=device)
$$;
create function public.mat_active_actor(actor uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.members where user_id=actor)
$$;
revoke all on function public.mat_notice_delivery_targets(text,uuid,text),public.mat_notice_delivery_allowed(uuid,uuid,jsonb),public.mat_active_actor(uuid) from public,anon,authenticated;
grant execute on function public.mat_notice_delivery_targets(text,uuid,text),public.mat_notice_delivery_allowed(uuid,uuid,jsonb),public.mat_active_actor(uuid) to service_role;
commit;
