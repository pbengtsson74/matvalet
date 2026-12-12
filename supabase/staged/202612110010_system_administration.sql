-- Candidate only. Apply after 008–009 in an approved test environment.
begin;

create table public.mat_system_administrator (
 singleton boolean primary key default true check(singleton),
 user_id uuid unique not null references auth.users(id) on delete cascade
);
alter table public.mat_system_administrator enable row level security;
revoke all on public.mat_system_administrator from public,anon,authenticated,service_role;

create function public.mat_is_system_administrator(actor uuid) returns boolean
language sql stable set search_path='' as $$
 select exists(select 1 from public.mat_system_administrator a join auth.users u on u.id=a.user_id
  where a.user_id=actor and u.email_confirmed_at is not null)
$$;
revoke all on function public.mat_is_system_administrator(uuid) from public,anon,authenticated,service_role;

alter table public.mat_household_invites alter column family drop not null;
alter table public.mat_household_invites add column issued_by uuid references auth.users(id) on delete set null;
-- Pending household links from older versions have no verifiable system issuer.
update public.mat_household_invites set revoked=now()
 where kind='household' and used is null and revoked is null;
create unique index mat_system_pending_invite_email on public.mat_household_invites(email)
 where kind='household' and used is null and revoked is null;

alter function public.mat_command(text,jsonb) rename to mat_command_before_system;
revoke all on function public.mat_command_before_system(text,jsonb) from public,anon,authenticated,service_role;
create function public.mat_command(action text,data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); token text; invite_id uuid; address text;
 invitation public.mat_household_invites; households jsonb; invitations jsonb; members_count integer;
begin
 if uid is null then raise exception 'Logga in för att fortsätta.'; end if;
 if action in ('systemOverview','systemInvite','systemRevoke') then
  if not public.mat_is_system_administrator(uid) then raise exception 'Bara systemadministratören kan göra det.'; end if;
  if action='systemOverview' then
   select coalesce(jsonb_agg(jsonb_build_object('id',h.id,'name',h.name,'members',h.members) order by h.name,h.id),'[]'),
    coalesce(sum(h.members),0)::integer into households,members_count
   from (select f.id,f.name,count(m.user_id)::integer as members
      from public.families f left join public.members m on m.family=f.id group by f.id) h;
   select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'email',i.email,'expires',i.expires,'status',
      case when i.used is not null then 'accepted' when i.revoked is not null then 'revoked'
       when i.expires<=now() then 'expired'
       when not public.mat_is_system_administrator(i.issued_by) then 'revoked' else 'pending' end)
      order by i.expires desc,i.id),'[]') into invitations
   from public.mat_household_invites i where i.kind='household';
   return jsonb_build_object('system',jsonb_build_object('households',households,'activeMembers',members_count,'invitations',invitations));
  end if;
  perform pg_advisory_xact_lock(180025);
  if action='systemRevoke' then
   update public.mat_household_invites set revoked=clock_timestamp()
    where kind='household' and id::text=data->>'inviteId' and used is null and revoked is null and expires>clock_timestamp();
   if not found then raise exception 'Inbjudan är inte längre aktiv.'; end if;
   return '{}'::jsonb;
  end if;
  if (select count(*) from public.families)>=10 then raise exception 'Matvalet har nått gränsen på tio hushåll.'; end if;
  if (select count(*) from public.members)>=20 then raise exception 'Matvalet har nått gränsen på tjugo aktiva medlemmar.'; end if;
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
  return jsonb_build_object('token',token,'inviteId',invite_id);
 end if;
 if action='householdInvite' then
  if data->>'kind'='household' then raise exception 'Använd Systemadministration för att bjuda in ett nytt hushåll.'; end if;
  if not exists(select 1 from public.members where user_id=uid and seat=0) then
   raise exception 'Bara hushållets administratör kan hantera inbjudningar.';
  end if;
  perform pg_advisory_xact_lock(180025);
  if (select count(*) from public.members)>=20 then raise exception 'Matvalet har nått gränsen på tjugo aktiva medlemmar.'; end if;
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
   if action='acceptHouseholdInvite' and invitation.id is not null
      and invitation.used is null and invitation.revoked is null and invitation.expires>clock_timestamp()
      and exists(select 1 from auth.users u where u.id=uid and u.email_confirmed_at is not null
       and lower(btrim(u.email))=invitation.email)
      and (select count(*) from public.members)>=20 then
    raise exception 'Matvalet har nått gränsen på tjugo aktiva medlemmar.';
   end if;
  end if;
 end if;
 return public.mat_command_before_system(action,data);
end
$$;
revoke all on function public.mat_command(text,jsonb) from public,anon;
grant execute on function public.mat_command(text,jsonb) to authenticated;

alter function public.mat_snapshot(date) rename to mat_snapshot_before_system;
revoke all on function public.mat_snapshot_before_system(date) from public,anon,authenticated,service_role;
create function public.mat_snapshot(requested date default null) returns jsonb
language sql security definer set search_path='' as $$
 select public.mat_snapshot_before_system(requested)
  || jsonb_build_object('systemAdmin',public.mat_is_system_administrator(auth.uid()))
$$;
revoke all on function public.mat_snapshot(date) from public,anon;
grant execute on function public.mat_snapshot(date) to authenticated;

commit;
