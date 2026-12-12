-- Optional operator step. Run only on an approved Supabase deployment.
-- In Supabase Vault first add matvalet_schedule_url (HTTPS generate function URL)
-- and matvalet_schedule_secret (same random value as Edge secret MATVALET_CRON_SECRET).
do $$
begin
 if not exists(select 1 from vault.decrypted_secrets where name='matvalet_schedule_url')
   or not exists(select 1 from vault.decrypted_secrets where name='matvalet_schedule_secret')
 then raise exception 'Matvalets schema kräver två Vault-inställningar.'; end if;
end $$;

create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule('matvalet-schedule','*/5 * * * *',$job$
 select net.http_post(
  url:=(select decrypted_secret from vault.decrypted_secrets where name='matvalet_schedule_url'),
  headers:=jsonb_build_object('Content-Type','application/json','x-matvalet-cron',
    (select decrypted_secret from vault.decrypted_secrets where name='matvalet_schedule_secret')),
  body:='{"mode":"tick"}'::jsonb,
  timeout_milliseconds:=140000
 );
$job$);

-- A pg_net request is released only after the confirmation transaction commits.
create or replace function public.mat_signal_ready() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 perform net.http_post(
  url:=(select decrypted_secret from vault.decrypted_secrets where name='matvalet_schedule_url'),
  headers:=jsonb_build_object('Content-Type','application/json','x-matvalet-cron',
    (select decrypted_secret from vault.decrypted_secrets where name='matvalet_schedule_secret')),
  body:='{"mode":"ready-cron"}'::jsonb,
  timeout_milliseconds:=30000
 );
 return new;
exception when others then
 -- A notification service fault must never roll back a confirmed menu.
 return new;
end $$;
revoke all on function public.mat_signal_ready() from public,anon,authenticated;
drop trigger if exists mat_signal_ready on public.mat_ready_events;
create trigger mat_signal_ready after insert on public.mat_ready_events
 for each row execute function public.mat_signal_ready();
