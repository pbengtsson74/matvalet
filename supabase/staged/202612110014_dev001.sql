begin;

-- Keep existing rows, invitation tokens, grants and RLS policies.
-- Capacity increases still serialize on the existing advisory lock.
create or replace function public.mat_system_manage_household(action text,data jsonb,actor uuid) returns jsonb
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
  if (select count(*) from public.families where inactive_at is null)>=4 then raise exception 'Matvalet har redan fyra aktiva hushåll.'; end if;
  select count(*) into active_members from public.members m join public.families f on f.id=m.family where f.inactive_at is null or f.id=target.id;
  if active_members>8 then raise exception 'Återaktivering skulle överskrida åtta aktiva medlemmar.'; end if;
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
   if (select count(*) from public.families where inactive_at is null)>=4 then raise exception 'Matvalet har nått gränsen på fyra hushåll.'; end if;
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
  if invite_kind='household' and (select count(*) from public.families where inactive_at is null)>=4 then
   raise exception 'Matvalet har nått gränsen på fyra hushåll.';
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
  if (select count(*) from public.families where inactive_at is null)>=4 then raise exception 'Matvalet har nått gränsen på fyra hushåll.'; end if;
  if (select count(*) from public.members m join public.families f on f.id=m.family where f.inactive_at is null)>=8 then raise exception 'Matvalet har nått gränsen på åtta aktiva medlemmar.'; end if;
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
  if (select count(*) from public.members m join public.families f on f.id=m.family where f.inactive_at is null)>=8 then raise exception 'Matvalet har nått gränsen på åtta aktiva medlemmar.'; end if;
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
      and (select count(*) from public.members m join public.families f on f.id=m.family where f.inactive_at is null)>=8 then
    raise exception 'Matvalet har nått gränsen på åtta aktiva medlemmar.';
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

-- Old Edge deployments can still call this RPC. A tick now only sends notices.
create or replace function public.mat_schedule_targets() returns table(actor uuid,start_on date)
language sql security definer set search_path='' as $$
 select null::uuid,null::date where false
$$;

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
  select r.data as recipe from public.weeks w join public.meals m on m.week=w.id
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
