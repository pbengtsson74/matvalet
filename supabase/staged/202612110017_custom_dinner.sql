begin;

alter table public.meals add column custom_name text check (length(btrim(custom_name)) between 1 and 80);
alter table public.shopping add column carried_purchased boolean not null default false,
 add column purchased_amount numeric, add column purchased_unit text;

create function public.mat_shop_amount(amount numeric, unit text) returns numeric
language sql immutable set search_path='' as $$
 select amount * case unit when 'kg' then 1000 when 'l' then 1000 when 'liter' then 1000
  when 'dl' then 100 when 'cl' then 10 when 'msk' then 15 when 'tsk' then 5 else 1 end
$$;

create function public.mat_refresh_shopping(target uuid, preserve_purchases boolean) returns void language plpgsql set search_path='' as $$
declare keys text[];
begin
 perform 1 from public.weeks where id=target for update;
 with ingredient_totals as (
  select public.mat_ingredient(i.name) name,
   case when i.unit in ('kg','g') then 'g' when i.unit in ('ml','cl','dl','l','liter','tsk','msk') then 'ml' when i.unit='styck' then 'st' else i.unit end unit,
   i.amount*m.portions/(r.data->>'portions')::numeric *
    case i.unit when 'kg' then 1000 when 'cl' then 10 when 'dl' then 100 when 'l' then 1000 when 'liter' then 1000 when 'tsk' then 5 when 'msk' then 15 else 1 end amount,
   i.shop_group
  from public.meals m join public.proposals p on p.id=m.proposal
  join public.recipes r on r.id=p.recipe join public.ingredients i on i.recipe=r.id where m.week=target and m.custom_name is null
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
    amount=case when (s.base_amount,s.base_unit) is not distinct from (excluded.base_amount,excluded.base_unit) then s.amount else excluded.amount end,
    unit=case when (s.base_amount,s.base_unit) is not distinct from (excluded.base_amount,excluded.base_unit) then s.unit else excluded.unit end,
    checked=s.checked and ((s.base_amount,s.base_unit) is not distinct from (excluded.base_amount,excluded.base_unit)
      or ((preserve_purchases or s.purchased_amount is not null or s.carried_purchased)
        and public.mat_shop_amount(coalesce(s.purchased_amount,s.amount),coalesce(s.purchased_unit,s.unit))
            >=public.mat_shop_amount(excluded.base_amount,excluded.base_unit))),
    purchased_amount=case when s.checked and (preserve_purchases or s.carried_purchased or s.purchased_amount is not null)
        and public.mat_shop_amount(coalesce(s.purchased_amount,s.amount),coalesce(s.purchased_unit,s.unit))
            >=public.mat_shop_amount(excluded.base_amount,excluded.base_unit)
      then coalesce(s.purchased_amount,s.amount) end,
    purchased_unit=case when s.checked and (preserve_purchases or s.carried_purchased or s.purchased_amount is not null)
        and public.mat_shop_amount(coalesce(s.purchased_amount,s.amount),coalesce(s.purchased_unit,s.unit))
            >=public.mat_shop_amount(excluded.base_amount,excluded.base_unit)
      then coalesce(s.purchased_unit,s.unit) end,
    carried_purchased=false,
    home=s.home and ((s.base_amount,s.base_unit) is not distinct from (excluded.base_amount,excluded.base_unit)
      or (preserve_purchases and public.mat_shop_amount(s.amount,s.unit)>=public.mat_shop_amount(excluded.base_amount,excluded.base_unit))),
    deleted=s.deleted and (s.base_amount,s.base_unit) is not distinct from (excluded.base_amount,excluded.base_unit),
    changed=s.changed or (s.base_amount,s.base_unit) is distinct from (excluded.base_amount,excluded.base_unit),
    base_amount=excluded.base_amount,base_unit=excluded.base_unit,shop_group=excluded.shop_group
  returning key
 )
 select coalesce(array_agg(key),'{}') into keys from upserted;
 delete from public.shopping where week=target and not manual and not (key=any(keys))
    and not (checked and not deleted and (preserve_purchases or carried_purchased));
 if preserve_purchases then
  update public.shopping set carried_purchased=true,changed=false,
     amount=coalesce(purchased_amount,amount),unit=coalesce(purchased_unit,unit),
     base_amount=null,base_unit=null
   where week=target and not manual and checked and not deleted and not (key=any(keys));
 end if;
end $$;

create or replace function public.mat_refresh_shopping(target uuid) returns void
language sql set search_path='' as $$
 select public.mat_refresh_shopping(target,false)
$$;
revoke all on function public.mat_shop_amount(numeric,text),public.mat_refresh_shopping(uuid,boolean)
 from public,anon,authenticated,service_role;

create table public.mat_household_updates (
 family uuid primary key references public.families on delete cascade,
 revision bigint not null
);
alter table public.mat_household_updates enable row level security;
revoke all on public.mat_household_updates from public,anon,authenticated,service_role;
grant select on public.mat_household_updates to authenticated;
create function public.mat_can_read_household_update(target uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.members m join public.families f on f.id=m.family
   where m.user_id=auth.uid() and m.family=target and f.inactive_at is null)
$$;
revoke all on function public.mat_can_read_household_update(uuid) from public,anon;
grant execute on function public.mat_can_read_household_update(uuid) to authenticated;
create policy mat_household_updates_read on public.mat_household_updates
 for select to authenticated using (public.mat_can_read_household_update(family));
do $$
begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime' and not puballtables) then
  alter publication supabase_realtime add table public.mat_household_updates;
 end if;
end
$$;

create function public.mat_signal_household_update(target uuid) returns void
language sql set search_path='' as $$
 insert into public.mat_household_updates as h(family,revision) values(target,1)
 on conflict (family) do update set revision=h.revision+1
$$;
revoke all on function public.mat_signal_household_update(uuid) from public,anon,authenticated,service_role;

create function public.mat_save_manual_shopping(target uuid, item_key text, data jsonb)
returns void language plpgsql set search_path='' as $$
declare old_item public.shopping; item_name text; item_amount numeric; item_unit text; item_group text;
begin
 if item_key is not null then
  select * into old_item from public.shopping where week=target and key=item_key and manual and not deleted for update;
  if not found then raise exception 'Varan har redan tagits bort.'; end if;
 end if;
 item_name:=case when data ? 'name' then btrim(data->>'name') else old_item.name end;
 item_amount:=case when data ? 'amount' then (data->>'amount')::numeric else old_item.amount end;
 item_unit:=case when data ? 'unit' then data->>'unit' else old_item.unit end;
 item_group:=case when data ? 'group' then data->>'group' else old_item.shop_group end;
 if coalesce(length(item_name),0) not between 1 and 70 or item_amount is null or item_amount not between 0.01 and 10000
   or item_unit is null or item_unit not in ('g','kg','ml','cl','dl','l','tsk','msk','st')
   or item_group is null or item_group not in ('Frukt och grönt','Kött och chark','Mejeri och ägg','Bröd','Skafferi','Frysvaror','Kryddor och smaksättning','Övrigt')
 then raise exception 'Kontrollera varans namn, mängd och enhet.'; end if;
 if item_key is null then
  insert into public.shopping(week,key,name,amount,unit,shop_group,manual)
   values(target,'manual:'||gen_random_uuid(),item_name,item_amount,item_unit,item_group,true);
 else
  update public.shopping set name=item_name,amount=item_amount,unit=item_unit,shop_group=item_group,
   checked=coalesce((data->>'checked')::boolean,checked),
   home=coalesce((data->>'home')::boolean,home),
   deleted=coalesce((data->>'deleted')::boolean,deleted),changed=coalesce((data->>'changed')::boolean,changed)
   where week=target and key=item_key;
 end if;
end
$$;
revoke all on function public.mat_save_manual_shopping(uuid,text,jsonb) from public,anon,authenticated,service_role;

alter function public.mat_command(text,jsonb) rename to mat_command_before_dev004;
revoke all on function public.mat_command_before_dev004(text,jsonb) from public,anon,authenticated,service_role;
create function public.mat_command(action text,data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare member public.members; target public.weeks; dinner public.meals; item public.shopping;
 week_start date; day_no integer; name text; result jsonb;
begin
 if action not in ('customDinner','add','item','replace','portions','rate') then
  return public.mat_command_before_dev004(action,data);
 end if;
 member:=public.mat_lock_member(auth.uid());
 if member.user_id is null then raise exception 'Anslut till ett hushåll först.'; end if;
 week_start:=coalesce((data->>'start')::date,public.mat_planning_start(member.family));
 if not isfinite(week_start) or extract(isodow from week_start)<>1 then raise exception 'Välj en giltig vecka.'; end if;

 if action='add' then
  insert into public.weeks(family,start_on,settings)
   select member.family,week_start,f.settings from public.families f where f.id=member.family
   on conflict(family,start_on) do nothing;
 end if;
 select * into target from public.weeks where family=member.family and start_on=week_start for update;
 if not found then raise exception 'Veckan finns inte ännu.'; end if;

 if action='customDinner' then
  if member.seat<>0 or data->'confirmed' is distinct from 'true'::jsonb then
   raise exception 'Bara hushållets ägare kan bekräfta ett eget middagsval.';
  end if;
  if target.status<>'ready' or week_start<date_trunc('week',clock_timestamp() at time zone 'Europe/Stockholm')::date then
   raise exception 'Välj en fastställd middag i pågående eller en framtida vecka.';
  end if;
  day_no:=(data->>'day')::integer;
  select * into dinner from public.meals where week=target.id and day=day_no for update;
  if not found or exists(select 1 from public.planning_pauses where family=member.family and day_on=week_start+day_no)
  then raise exception 'Det finns ingen fastställd middag på den dagen.'; end if;
  if not (data ? 'expectedName') or (data->>'expected') is distinct from dinner.proposal::text
    or (data->>'expectedName') is distinct from dinner.custom_name
  then raise exception 'Matsedeln har ändrats. Öppna middagen igen.'; end if;
  if data ? 'name' and jsonb_typeof(data->'name') not in ('string','null') then raise exception 'Ange ett giltigt maträttsnamn.'; end if;
  name:=coalesce(nullif(btrim(data->>'name'),''),'Eget val');
  if length(name)>80 then raise exception 'Använd högst 80 tecken i maträttsnamnet.'; end if;
  update public.meals set custom_name=name where week=target.id and day=day_no;
  if dinner.custom_name is null then perform public.mat_refresh_shopping(target.id,true); end if;
 elsif action='add' then
  perform public.mat_save_manual_shopping(target.id,null,data);
 elsif action='item' then
  select * into item from public.shopping where week=target.id and key=data->>'key' for update;
  if not found or item.deleted then raise exception 'Varan har redan tagits bort.'; end if;
  if item.manual then
   if data ? 'expected' and data->'expected' is distinct from
     jsonb_build_object('name',item.name,'amount',item.amount,'unit',item.unit,'group',item.shop_group)
   then raise exception 'Varan har ändrats. Öppna den igen.'; end if;
   perform public.mat_save_manual_shopping(target.id,item.key,data->'patch');
  else
   result:=public.mat_command_before_dev004(action,data);
   update public.shopping set purchased_amount=null,purchased_unit=null,deleted=deleted or (carried_purchased and not checked)
   where week=target.id and key=item.key and (not checked or (amount,unit) is distinct from (item.amount,item.unit));
  end if;
 else
  if exists(select 1 from public.meals x where x.week=target.id and x.custom_name is not null and
    (case when action='rate' then x.proposal::text=data->>'proposal' else x.day=(data->>'day')::integer end))
  then raise exception 'Ett eget middagsval kan inte bytas tillbaka till ett recept.'; end if;
  return public.mat_command_before_dev004(action,data);
 end if;
 perform public.mat_signal_household_update(member.family);
 return coalesce(result,'{}'::jsonb);
end
$$;
revoke all on function public.mat_command(text,jsonb) from public,anon;
grant execute on function public.mat_command(text,jsonb) to authenticated;

alter function public.mat_snapshot(date) rename to mat_snapshot_before_dev004;
revoke all on function public.mat_snapshot_before_dev004(date) from public,anon,authenticated,service_role;
create function public.mat_snapshot(requested date default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare state jsonb; week_id uuid;
begin
 state:=public.mat_snapshot_before_dev004(requested);
 if state is null then return null; end if;
 week_id:=(state->>'weekId')::uuid;
 if week_id is null then return state; end if;
 return state||jsonb_build_object('meals',coalesce((
  select jsonb_agg(x.original||case when meal.custom_name is null then '{}'::jsonb else jsonb_build_object('customName',meal.custom_name) end order by ord)
  from jsonb_array_elements(state->'meals') with ordinality as x(original,ord)
  join public.meals meal on meal.week=week_id and meal.day=(x.original->>'day')::integer
 ),'[]'),'items',coalesce((
  select jsonb_agg(x.original||jsonb_strip_nulls(jsonb_build_object(
    'purchasedAmount',item.purchased_amount,'purchasedUnit',item.purchased_unit,'carriedPurchased',item.carried_purchased)) order by ord)
  from jsonb_array_elements(state->'items') with ordinality as x(original,ord)
  join public.shopping item on item.week=week_id and item.key=x.original->>'key'
 ),'[]'));
end
$$;
revoke all on function public.mat_snapshot(date) from public,anon;
grant execute on function public.mat_snapshot(date) to authenticated;

commit;
