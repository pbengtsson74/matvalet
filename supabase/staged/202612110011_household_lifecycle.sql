-- Candidate only. Apply after staged system administration 010.
begin;
alter table public.families add column inactive_at timestamptz;
create table public.mat_admin_audit(
 id bigint generated always as identity primary key,
 happened_at timestamptz not null default clock_timestamp(),
 actor uuid not null,
 action text not null check(action in ('systemDeactivate','systemReactivate','systemDelete','systemRemoveMember','systemInvite','systemRevoke')),
 target_id uuid not null
);
alter table public.mat_admin_audit enable row level security;
revoke all on public.mat_admin_audit from public,anon,authenticated,service_role;

create function public.mat_record_admin_action(actor_id uuid,action_name text,target uuid) returns void
language sql set search_path='' as $$
 insert into public.mat_admin_audit(actor,action,target_id) values(actor_id,action_name,target);
 delete from public.mat_admin_audit where id <= (select max(id)-1000 from public.mat_admin_audit);
$$;
revoke all on function public.mat_record_admin_action(uuid,text,uuid) from public,anon,authenticated,service_role;

create function public.mat_remove_household_member(target_family uuid,target_member uuid) returns void
language plpgsql set search_path='' as $$
begin
 perform 1 from public.families where id=target_family for update;
 if not exists(select 1 from public.members where family=target_family and seat=1 and user_id=target_member)
  then raise exception 'Endast en vanlig medlem i det här hushållet kan tas bort.'; end if;
 delete from public.ballots b using public.weeks w where b.week=w.id and w.family=target_family and w.status<>'ready' and b.user_id=target_member;
 delete from public.votes v using public.weeks w where v.week=w.id and w.family=target_family and w.status<>'ready' and v.user_id=target_member;
 update public.mat_household_invites i set revoked=now() from auth.users u
  where u.id=target_member and lower(btrim(u.email))=i.email and i.family=target_family and i.used is null and i.revoked is null;
 delete from public.members where user_id=target_member and family=target_family;
 update public.families set generation_revision=generation_revision+1 where id=target_family;
end
$$;
revoke all on function public.mat_remove_household_member(uuid,uuid) from public,anon,authenticated,service_role;

create function public.mat_system_manage_household(action text,data jsonb,actor uuid) returns jsonb
language plpgsql set search_path='' as $$
declare target public.families; member_id uuid; audit_id uuid; active_members integer;
begin
 -- Serialize status changes and member removals with invitation redemption.
 perform pg_advisory_xact_lock(180025);
 select * into target from public.families f where f.id::text=data->>'householdId' for update;
 if not found then raise exception 'Hushållet kunde inte hittas.'; end if;
 audit_id:=target.id;
 if action='systemRemoveMember' then
  if data->'confirmed' is distinct from 'true'::jsonb then raise exception 'Bekräfta borttagningen.'; end if;
  select m.user_id into member_id from public.members m where m.family=target.id and m.user_id::text=data->>'memberId' and m.seat=1;
  perform public.mat_remove_household_member(target.id,member_id);
  audit_id:=member_id;
 elsif action='systemReactivate' then
  if target.inactive_at is null then raise exception 'Hushållet är redan aktivt.'; end if;
  if (select count(*) from public.families where inactive_at is null)>=10 then raise exception 'Matvalet har redan tio aktiva hushåll.'; end if;
  select count(*) into active_members from public.members m join public.families f on f.id=m.family where f.inactive_at is null or f.id=target.id;
  if active_members>20 then raise exception 'Återaktivering skulle överskrida tjugo aktiva medlemmar.'; end if;
  update public.families set inactive_at=null where id=target.id;
 else
  if exists(select 1 from public.members where user_id=actor and family=target.id) then
   raise exception 'Systemadministratörens eget hushåll är skyddat.';
  end if;
  if action='systemDelete' then
   if target.inactive_at is null then raise exception 'Inaktivera hushållet innan det raderas.'; end if;
   if data->>'confirmation' is distinct from target.name then raise exception 'Skriv hushållets exakta namn för att radera det.'; end if;
   delete from public.meals m using public.weeks w where m.week=w.id and w.family=target.id;
   delete from public.families where id=target.id;
  elsif action='systemDeactivate' then
   if data->'confirmed' is distinct from 'true'::jsonb then raise exception 'Bekräfta inaktiveringen.'; end if;
   if target.inactive_at is not null then raise exception 'Hushållet är redan inaktivt.'; end if;
   update public.families set inactive_at=clock_timestamp(),generation_revision=generation_revision+1 where id=target.id;
   update public.mat_household_invites set revoked=clock_timestamp() where family=target.id and used is null and revoked is null;
   update public.invites set used=clock_timestamp() where family=target.id and used is null;
   delete from public.mat_ready_events e using public.weeks w where e.week=w.id and w.family=target.id;
   update public.generation_log g set outcome='expired' from public.weeks w where w.family=target.id and w.lease=g.id and g.outcome is null;
   update public.weeks set lease=null,
    status=case when status='generating' then case when source is null then 'waiting' else 'open' end else status end
    where family=target.id and lease is not null;
  else
   raise exception 'Okänd systemåtgärd.';
  end if;
 end if;
 perform public.mat_record_admin_action(actor,action,audit_id);
 return '{}'::jsonb;
end
$$;
revoke all on function public.mat_system_manage_household(text,jsonb,uuid) from public,anon,authenticated,service_role;

create or replace function public.mat_lock_member(actor uuid) returns public.members
language plpgsql set search_path='' as $$
declare family_id uuid; member public.members;
begin
 select m.family into family_id from public.members m where m.user_id=actor;
 if not found then return null; end if;
 perform 1 from public.families f where f.id=family_id and f.inactive_at is null for update;
 if not found then return null; end if;
 select * into member from public.members m where m.user_id=actor and m.family=family_id;
 return member;
end $$;

create or replace function public.mat_snapshot(requested date default null) returns jsonb
language sql security definer set search_path='' as $$
 select case when public.mat_active_actor(auth.uid()) then public.mat_snapshot_before_system(requested)
  || jsonb_build_object('systemAdmin',public.mat_is_system_administrator(auth.uid())) else null end
$$;

alter function public.mat_archived_plan(uuid) rename to mat_archived_plan_before_household_status;
revoke all on function public.mat_archived_plan_before_household_status(uuid) from public,anon,authenticated,service_role;
create function public.mat_archived_plan(revision uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if not public.mat_active_actor(auth.uid()) then raise exception 'Hushållet är inte tillgängligt.'; end if;
 return public.mat_archived_plan_before_household_status(revision);
end $$;
revoke all on function public.mat_archived_plan(uuid) from public,anon;
grant execute on function public.mat_archived_plan(uuid) to authenticated;


create or replace function public.mat_command_before_meal_preferences(action text,data jsonb default '{}') returns jsonb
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
   if (select count(*) from public.families where inactive_at is null)>=10 then raise exception 'Matvalet har nått gränsen på tio hushåll.'; end if;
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
  if invite_kind='household' and (select count(*) from public.families where inactive_at is null)>=10 then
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
  perform public.mat_remove_household_member(m.family,member_id);
 end if;
 return '{}'::jsonb;
end $$;

create or replace function public.mat_command(action text,data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); token text; invite_id uuid; address text;
 invitation public.mat_household_invites; households jsonb; invitations jsonb; members_count integer; result jsonb;
begin
 if uid is null then raise exception 'Logga in för att fortsätta.'; end if;
 if action in ('systemOverview','systemInvite','systemRevoke','systemDeactivate','systemReactivate','systemDelete','systemRemoveMember') then
  if not public.mat_is_system_administrator(uid) then raise exception 'Bara systemadministratören kan göra det.'; end if;
  if action='systemOverview' then
   select coalesce(jsonb_agg(jsonb_build_object('id',f.id,'name',f.name,'members',h.members,
     'active',f.inactive_at is null,'protected',h.protected,'people',h.people) order by f.name,f.id),'[]'),
     coalesce(sum(h.members) filter(where f.inactive_at is null),0)::integer into households,members_count
   from public.families f cross join lateral (
     select count(*)::integer as members,coalesce(bool_or(m.user_id=uid),false) as protected,
      coalesce(jsonb_agg(jsonb_build_object('id',m.user_id,'name',m.name,'role',case when m.seat=0 then 'admin' else 'member' end)
        order by m.seat),'[]') as people
     from public.members m where m.family=f.id
   ) h;
   select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'email',i.email,'expires',i.expires,'status',
      case when i.used is not null then 'accepted' when i.revoked is not null then 'revoked'
       when i.expires<=now() then 'expired'
       when not public.mat_is_system_administrator(i.issued_by) then 'revoked' else 'pending' end)
      order by i.expires desc,i.id),'[]') into invitations
   from public.mat_household_invites i where i.kind='household';
   return jsonb_build_object('system',jsonb_build_object('households',households,'activeMembers',members_count,'invitations',invitations));
  end if;
  if action in ('systemDeactivate','systemReactivate','systemDelete','systemRemoveMember') then
   return public.mat_system_manage_household(action,data,uid);
  end if;
  perform pg_advisory_xact_lock(180025);
  if action='systemRevoke' then
   update public.mat_household_invites set revoked=clock_timestamp()
    where kind='household' and id::text=data->>'inviteId' and used is null and revoked is null and expires>clock_timestamp() returning id into invite_id;
   if not found then raise exception 'Inbjudan är inte längre aktiv.'; end if;
   perform public.mat_record_admin_action(uid,action,invite_id);
   return '{}'::jsonb;
  end if;
  if (select count(*) from public.families)>=15 then raise exception 'Matvalet har nått lagringsgränsen på femton hushåll.'; end if;
  if (select count(*) from public.families where inactive_at is null)>=10 then raise exception 'Matvalet har nått gränsen på tio hushåll.'; end if;
  if (select count(*) from public.members m join public.families f on f.id=m.family where f.inactive_at is null)>=20 then raise exception 'Matvalet har nått gränsen på tjugo aktiva medlemmar.'; end if;
  address:=lower(btrim(data->>'email'));
  if coalesce(length(address),0) not between 3 and 254
     or address !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then raise exception 'Kontrollera e-postadressen.'; end if;
  if exists(select 1 from public.members m join auth.users u on u.id=m.user_id where lower(btrim(u.email))=address)
   then raise exception 'Personen ingår redan i ett hushåll.'; end if;
  update public.mat_household_invites set revoked=clock_timestamp()
   where kind='household' and email=address and used is null and revoked is null;
  token:=encode(extensions.gen_random_bytes(24),'hex');
  insert into public.mat_household_invites(token_hash,email,kind,issued_by)
   values(extensions.digest(token,'sha256'),address,'household',uid) returning id into invite_id;
  perform public.mat_record_admin_action(uid,action,invite_id);
  return jsonb_build_object('token',token,'inviteId',invite_id);
 end if;
 if action='householdInvite' then
  if data->>'kind'='household' then raise exception 'Använd Systemadministration för att bjuda in ett nytt hushåll.'; end if;
  if not exists(select 1 from public.members m join public.families f on f.id=m.family where m.user_id=uid and m.seat=0 and f.inactive_at is null) then
   raise exception 'Bara hushållets administratör kan hantera inbjudningar.';
  end if;
  perform pg_advisory_xact_lock(180025);
  if (select count(*) from public.members m join public.families f on f.id=m.family where f.inactive_at is null)>=20 then raise exception 'Matvalet har nått gränsen på tjugo aktiva medlemmar.'; end if;
 elsif action in ('inspectHouseholdInvite','acceptHouseholdInvite') then
  token:=data->>'token';
  if action='acceptHouseholdInvite' then
   perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
   perform pg_advisory_xact_lock(180025);
  end if;
  if coalesce(token,'') ~ '^[a-f0-9]{48}$' then
   select * into invitation from public.mat_household_invites i
    where i.token_hash=extensions.digest(token,'sha256');
   if invitation.kind='household' and not public.mat_is_system_administrator(invitation.issued_by) then
    raise exception 'Inbjudan gäller inte det här kontot eller är inte längre aktiv.';
   end if;
   if invitation.kind='member' and not exists(select 1 from public.families where id=invitation.family and inactive_at is null) then
    raise exception 'Inbjudan gäller inte det här kontot eller är inte längre aktiv.';
   end if;
   if action='acceptHouseholdInvite' and invitation.kind='household' and (select count(*) from public.families)>=15 then
    raise exception 'Matvalet har nått lagringsgränsen på femton hushåll.';
   end if;
   if action='acceptHouseholdInvite' and invitation.id is not null
      and invitation.used is null and invitation.revoked is null and invitation.expires>clock_timestamp()
      and exists(select 1 from auth.users u where u.id=uid and u.email_confirmed_at is not null
       and lower(btrim(u.email))=invitation.email)
      and (select count(*) from public.members m join public.families f on f.id=m.family where f.inactive_at is null)>=20 then
    raise exception 'Matvalet har nått gränsen på tjugo aktiva medlemmar.';
   end if;
  end if;
 end if;
 result:=public.mat_command_before_system(action,data);
 if action='acceptHouseholdInvite' and invitation.kind='household' then
  update public.mat_household_invites i set family=m.family from public.members m
   where i.id=invitation.id and m.user_id=uid;
 end if;
 return result;
end
$$;

create or replace function public.mat_schedule_targets() returns table(actor uuid,start_on date)
language sql security definer set search_path='' as $$
 select m.user_id,t.start_on
 from public.members m join public.families f on f.id=m.family
 cross join lateral (select date_trunc('week',now() at time zone 'Europe/Stockholm')::date+7 as start_on) t
 left join public.weeks w on w.family=f.id and w.start_on=t.start_on
 where f.inactive_at is null and m.seat=0 and public.mat_slot_due(f.id,'generate',now(),40)
 and w.source is null and w.status is distinct from 'ready'
 and not exists(select 1 from public.generation_log g where g.week=w.id and g.started>now()-interval '10 minutes')
 and (select count(*) from public.generation_log g where g.week=w.id)<2
 and exists(select 1 from jsonb_array_elements_text(f.settings->'days') d
   where not exists(select 1 from public.planning_pauses p where p.family=f.id and p.day_on=t.start_on+d.value::integer))
 order by m.family limit 3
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

create or replace function public.mat_active_actor(actor uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.members m join public.families f on f.id=m.family where m.user_id=actor and f.inactive_at is null)
$$;

create or replace function public.mat_notice_delivery_allowed(recipient uuid,target_family uuid,device jsonb)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.members m join public.mat_push_devices d on d.user_id=m.user_id
 join public.families f on f.id=m.family and f.inactive_at is null
 where m.user_id=recipient and m.family=target_family and d.endpoint=device->>'endpoint' and d.subscription=device)
$$;

create or replace function public.mat_claim_test_notice(actor uuid) returns boolean language plpgsql security definer set search_path='' as $$
begin
 perform public.mat_lock_member(actor);
 if not public.mat_active_actor(actor) then return false; end if;
 if not found then return false; end if;
 insert into public.mat_push_test_limit(user_id,last_sent) values(actor,now())
 on conflict(user_id) do update set last_sent=excluded.last_sent
 where public.mat_push_test_limit.last_sent<now()-interval '1 minute';
 return found;
end $$;

commit;
