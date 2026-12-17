begin;

-- Keep the maintenance singleton update and explicit purge compatible with safeupdate.
create or replace function public.mat_receptapi_cleanup(removed text[] default '{}', complete boolean default false, purge_all boolean default false)
returns void language plpgsql security definer set search_path='' as $$
declare target uuid;
begin
 -- Serialize removal with the state marker. A completed poll advances from its start,
 -- so removals that arrive during pagination are covered by the next overlapping poll.
 perform 1 from public.mat_receptapi_maintenance for update;
 insert into public.mat_receptapi_removed(slug) select slug from unnest(removed) slug
 where slug ~ '^[a-z0-9][a-z0-9-]{0,159}$' on conflict do nothing;
 delete from public.mat_receptapi_cache c where purge_all or expires_at<=now() or exists(
  select from jsonb_array_elements(c.recipes) r join public.mat_receptapi_removed t on t.slug=r#>>'{external,slug}');
 for target in
  with expired as (
   update public.recipes r set data=public.mat_receptapi_summary(r.data)
   where r.data ? 'external' and (purge_all
    or (r.data#>>'{external,expiresAt}')::timestamptz<=now()
    or exists(select from public.mat_receptapi_removed t where t.slug=r.data#>>'{external,slug}')
    or exists(select from public.weeks w where w.id=r.week and w.start_on+7<=(now() at time zone 'Europe/Stockholm')::date))
   returning r.id,r.week
  ), erased as (
   delete from public.ingredients i using expired where i.recipe=expired.id
  )
  select distinct e.week from expired e join public.proposals p on p.recipe=e.id
  join public.meals m on m.proposal=p.id
 loop
  perform public.mat_refresh_shopping(target);
 end loop;
 if complete then
  update public.mat_receptapi_maintenance set checked_at=attempted_at where singleton;
 end if;
 if purge_all then
  update public.mat_receptapi_maintenance set checked_at=null,attempted_at=null where singleton;
  delete from public.mat_receptapi_removed where slug is not null;
 end if;
 delete from public.mat_receptapi_removed where removed_at<now()-interval '31 days';
 delete from public.mat_receptapi_quota where utc_day<(now() at time zone 'UTC')::date-7;
end
$$;

commit;
