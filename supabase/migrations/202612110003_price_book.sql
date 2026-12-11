-- Store private derived medians, not a copy of the supplier's catalogue.
create table public.mat_price_book (
 id boolean primary key default true check(id),
 attempted_at timestamptz,
 lease uuid,
 prices jsonb not null default '{}'
);
insert into public.mat_price_book(id) values(true);
alter table public.mat_price_book enable row level security;
revoke all on public.mat_price_book from public,anon,authenticated;

create function public.mat_claim_price_refresh(enabled boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare book public.mat_price_book; token uuid;
begin
 select * into book from public.mat_price_book where id for update;
 if enabled and (book.attempted_at is null or book.attempted_at<=now()-interval '7 days') then
  token:=gen_random_uuid();
  update public.mat_price_book set lease=token,attempted_at=now() where id;
 end if;
 return jsonb_build_object('lease',token,'prices',book.prices);
end $$;

create function public.mat_publish_prices(token uuid, data jsonb) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if jsonb_typeof(data) is distinct from 'object' then return false; end if;
 update public.mat_price_book set prices=data,lease=null where id and lease=token;
 return found;
end $$;
revoke all on function public.mat_claim_price_refresh(boolean),public.mat_publish_prices(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.mat_claim_price_refresh(boolean),public.mat_publish_prices(uuid,jsonb) to service_role;
