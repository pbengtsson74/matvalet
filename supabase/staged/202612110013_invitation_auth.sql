begin;

alter table public.mat_household_invites add column auth_email_requested_at timestamptz;

create function public.mat_claim_invitation_email(code text) returns text
language plpgsql security definer set search_path='' as $$
declare address text;
begin
 if coalesce(code,'') !~ '^[a-f0-9]{48}$' then return null; end if;
 perform pg_advisory_xact_lock(180025);
 update public.mat_household_invites i set auth_email_requested_at=clock_timestamp()
 where i.token_hash=extensions.digest(code,'sha256')
   and i.used is null and i.revoked is null and i.expires>clock_timestamp()
   and (i.auth_email_requested_at is null or i.auth_email_requested_at<clock_timestamp()-interval '1 minute')
   and not exists(select 1 from public.members m join auth.users u on u.id=m.user_id where lower(btrim(u.email))=i.email)
   and (select count(*) from public.members m join public.families f on f.id=m.family where f.inactive_at is null)<20
   and (
     (i.kind='member' and exists(select 1 from public.families f where f.id=i.family and f.inactive_at is null
       and (select count(*) from public.members m where m.family=f.id)<2))
     or (i.kind='household' and public.mat_is_system_administrator(i.issued_by)
       and (select count(*) from public.families where inactive_at is null)<10
       and (select count(*) from public.families)<15)
   )
 returning i.email into address;
 return address;
end
$$;
revoke all on function public.mat_claim_invitation_email(text) from public,anon,authenticated;
grant execute on function public.mat_claim_invitation_email(text) to service_role;
commit;
