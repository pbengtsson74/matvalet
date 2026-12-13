begin;
create function public.mat_invitation_registration(code text) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('email',i.email,'kind',i.kind,'family',f.name)
 from public.mat_household_invites i left join public.families f on f.id=i.family
 where coalesce(code,'') ~ '^[a-f0-9]{48}$'
   and i.token_hash=extensions.digest(code,'sha256')
   and i.used is null and i.revoked is null and i.expires>statement_timestamp()
   and ((i.kind='household' and public.mat_is_system_administrator(i.issued_by))
     or (i.kind='member' and f.id is not null and f.inactive_at is null
       and (select count(*) from public.members m where m.family=i.family)<2))
$$;
revoke all on function public.mat_invitation_registration(text) from public,anon,authenticated;
grant execute on function public.mat_invitation_registration(text) to service_role;

create function public.mat_complete_invitation_registration() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 enrollment jsonb;
 previous_actor text := current_setting('request.jwt.claim.sub',true);
begin
 select u.raw_app_meta_data->'matvalet_enrollment' into enrollment from auth.users u where u.id=new.id;
 if enrollment is null then return new; end if;
 perform set_config('request.jwt.claim.sub',new.id::text,true);
 perform public.mat_command('acceptHouseholdInvite',enrollment);
 perform set_config('request.jwt.claim.sub',coalesce(previous_actor,''),true);
 update auth.users set raw_app_meta_data=raw_app_meta_data-'matvalet_enrollment' where id=new.id;
 return new;
end
$$;
revoke all on function public.mat_complete_invitation_registration() from public,anon,authenticated,service_role;

create constraint trigger mat_complete_invitation_registration
after insert or update of raw_app_meta_data on auth.users deferrable initially deferred for each row
when (new.raw_app_meta_data ? 'matvalet_enrollment')
execute function public.mat_complete_invitation_registration();
commit;
