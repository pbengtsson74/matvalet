-- Candidate only. Apply after staged household access 008 in an approved test environment.
begin;

create function public.mat_valid_meal_preferences(value jsonb) returns boolean
language sql immutable set search_path='' as $$
 select jsonb_typeof(value)='object'
  and value ?& array['Kyckling','Nöt','Fläsk','Vegetariskt','Fisk','Skaldjur']
  and value - array['Kyckling','Nöt','Fläsk','Vegetariskt','Fisk','Skaldjur']='{}'::jsonb
  and not exists(select 1 from jsonb_each_text(case when jsonb_typeof(value)='object' then value else '{}'::jsonb end) entry
    where entry.value is null or entry.value not in ('often','sometimes','weekly','fortnightly','monthly','never'))
$$;

alter table public.families add column meal_preferences jsonb not null
 default '{"Kyckling":"sometimes","Nöt":"sometimes","Fläsk":"sometimes","Vegetariskt":"sometimes","Fisk":"sometimes","Skaldjur":"sometimes"}'
 check(public.mat_valid_meal_preferences(meal_preferences) is true);

create function public.mat_meal_interval(frequency text) returns integer
language sql immutable set search_path='' as $$
 select case frequency when 'weekly' then 7 when 'fortnightly' then 14 when 'monthly' then 30 else 0 end
$$;

alter function public.mat_command(text,jsonb) rename to mat_command_before_meal_preferences;
revoke all on function public.mat_command_before_meal_preferences(text,jsonb) from public,anon,authenticated;
create function public.mat_command(action text,data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare m public.members;
begin
 if action='mealPreferences' then
  m:=public.mat_lock_member(auth.uid());
  if m.user_id is null or m.seat<>0 then raise exception 'Bara hushållets administratör kan ändra matpreferenser.'; end if;
  if public.mat_valid_meal_preferences(data->'preferences') is distinct from true then
   raise exception 'Välj en giltig matpreferens för varje kategori.';
  end if;
  update public.families set meal_preferences=data->'preferences',generation_revision=generation_revision+1
   where id=m.family and meal_preferences is distinct from data->'preferences';
  return '{}'::jsonb;
 end if;
 return public.mat_command_before_meal_preferences(action,data);
end
$$;
revoke all on function public.mat_command(text,jsonb) from public,anon;
grant execute on function public.mat_command(text,jsonb) to authenticated;

-- Offers reserve distinct days within the affected week. Meals consider live dinners
-- in both date directions, including meals already inserted by this finalization.
create function public.mat_guard_meal_frequency() returns trigger
language plpgsql security definer set search_path='' as $$
declare target public.weeks; chosen jsonb; frequency text; span integer; dinner_on date; other_day date;
  raw_limits text[]; restricted text;
begin
 select * into target from public.weeks where id=new.week;
 if tg_table_name='proposals' then
  select data into chosen from public.recipes where id=new.recipe and week=new.week;
 else
  select r.data into chosen from public.proposals p join public.recipes r on r.id=p.recipe
   where p.id=new.proposal and p.week=new.week and p.day=new.day;
 end if;
 if chosen is null then raise exception 'Förslaget tillhör inte den här dagen.'; end if;
 select meal_preferences->>(chosen->>'category') into frequency
 from public.families where id=target.family for update;
 if frequency is null or frequency='never' then
  raise exception 'Rättens kategori är spärrad av hushållets matpreferenser.';
 end if;
 dinner_on:=target.start_on+new.day;
 if exists(select 1 from public.planning_pauses where family=target.family and day_on=dinner_on) then
  raise exception 'Dagen har ett planeringsuppehåll.';
 end if;
 span:=public.mat_meal_interval(frequency);
 if span>0 then
  if exists(
   select 1 from public.weeks w join public.meals m on m.week=w.id
   join public.proposals p on p.id=m.proposal join public.recipes r on r.id=p.recipe
   where w.family=target.family and (w.status='ready' or w.id=target.id)
    and (w.id<>target.id or m.day<>new.day)
    and (tg_table_name<>'proposals' or w.id<>target.id)
    and w.start_on+m.day between dinner_on-(span-1) and dinner_on+(span-1)
    and r.data->>'category'=chosen->>'category'
  ) then raise exception 'Rätten skulle överskrida hushållets frekvensgräns för kategorin.'; end if;
  if tg_table_name='proposals' then
   select target.start_on+p.day into other_day
   from public.proposals p join public.recipes r on r.id=p.recipe
   where p.week=target.id and p.day<>new.day and r.data->>'category'=chosen->>'category'
    and not exists(select 1 from public.planning_pauses x where x.family=target.family and x.day_on=target.start_on+p.day)
   limit 1;
   if other_day is not null then
    raise exception 'Kategorin får bara erbjudas en dag inom frekvensgränsen.';
   end if;
  end if;
 end if;
 -- Current preferences can change after a catalog offer was published.
 if tg_table_name='meals' and chosen ? 'allergenKeys' then
  select array(select jsonb_array_elements_text(f.settings->'exclude'))
   || coalesce(array(select trim(value)
      from public.members member cross join lateral jsonb_array_elements_text(
       (member.preferences->'allergies')||(member.preferences->'avoid')) as prefs(value)
      where member.family=f.id),'{}'::text[])
   || array(select jsonb_array_elements_text(coalesce(target.temporary_exclusions,'[]')))
   into raw_limits from public.families f where f.id=target.family;
  foreach restricted in array raw_limits loop
   restricted:=regexp_replace(lower(btrim(restricted)),'^(allergi mot |intolerans mot )','');
   restricted:=case restricted
    when 'laktos' then 'mjölk' when 'laktosintolerans' then 'mjölk' when 'mjölkprotein' then 'mjölk'
    when 'komjölk' then 'mjölk' when 'mjölkprodukter' then 'mjölk' when 'celiaki' then 'gluten'
    when 'glutenintolerans' then 'gluten' when 'svaveldioxid' then 'sulfiter' when 'sulfit' then 'sulfiter'
    else regexp_replace(restricted,'allergi$','') end;
   if chosen->'allergenKeys' ? restricted then
    raise exception 'Rätten stämmer inte längre med hushållets allergier eller uteslutningar.';
   end if;
  end loop;
 end if;
 return new;
end
$$;
create trigger mat_guard_proposal_frequency before insert on public.proposals
 for each row execute function public.mat_guard_meal_frequency();
create trigger mat_guard_dinner_frequency before insert or update of proposal on public.meals
 for each row execute function public.mat_guard_meal_frequency();
revoke all on function public.mat_valid_meal_preferences(jsonb),public.mat_meal_interval(text),public.mat_guard_meal_frequency() from public,anon,authenticated;

alter function public.mat_snapshot(date) rename to mat_snapshot_before_meal_preferences;
revoke all on function public.mat_snapshot_before_meal_preferences(date) from public,anon,authenticated;
create function public.mat_snapshot(requested date default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb; family_id uuid; config jsonb; shown jsonb;
begin
 result:=public.mat_snapshot_before_meal_preferences(requested);
 if result is null then return null; end if;
 family_id:=(result->>'householdId')::uuid;
 select meal_preferences into config from public.families where id=family_id;
 if result->>'status' in ('open','waiting','generating') then
  with offers as (
   select p,(p->>'day')::integer as day,p#>>'{recipe,category}' as category
   from jsonb_array_elements(result->'proposals') p
   where config->>(p#>>'{recipe,category}') is distinct from 'never'
  ), eligible as (
   select offer.* from offers offer
   where not exists(
    select 1 from public.weeks w join public.meals m on m.week=w.id
    join public.proposals p on p.id=m.proposal join public.recipes r on r.id=p.recipe
    where w.family=family_id and w.status='ready' and w.start_on<>(result->>'start')::date
     and r.data->>'category'=offer.category
     and abs(w.start_on+m.day-((result->>'start')::date+offer.day))<public.mat_meal_interval(config->>offer.category)
   )
  )
  select coalesce(jsonb_agg(eligible.p order by day,(eligible.p->>'slot')::integer),'[]') into shown
  from eligible where public.mat_meal_interval(config->>category)=0
   or day=(select min(other.day) from eligible other where other.category=eligible.category);
  if jsonb_array_length(shown)<jsonb_array_length(result->'proposals') then
   result:=result||jsonb_build_object('error','Några förslag har blivit spärrade av matpreferenser eller en närliggande matsedel. Välj ett tillåtet alternativ.');
  end if;
  result:=result||jsonb_build_object('proposals',shown);
 end if;
 return result||jsonb_build_object('mealPreferences',config)
  ||case when exists(select 1 from jsonb_array_elements(result->'proposals') p where p#>>'{recipe,catalogId}' is not null)
    then jsonb_build_object('source','catalog') else '{}'::jsonb end;
end
$$;
revoke all on function public.mat_snapshot(date) from public,anon;
grant execute on function public.mat_snapshot(date) to authenticated;

alter function public.mat_claim_week_plan(uuid,boolean,boolean,date,boolean,integer,integer,jsonb,boolean)
 rename to mat_claim_week_plan_before_meal_preferences;
revoke all on function public.mat_claim_week_plan_before_meal_preferences(uuid,boolean,boolean,date,boolean,integer,integer,jsonb,boolean)
 from public,anon,authenticated,service_role;
create function public.mat_claim_week_plan(actor uuid,manual boolean,has_ai boolean,requested date,scheduled boolean,change_day integer,change_slot integer,exclusions jsonb,replan_ack boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; target public.weeks; config jsonb; dinners jsonb; kept jsonb; history jsonb;
begin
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
 return result||jsonb_build_object('mealLimits',jsonb_build_object('start',target.start_on,'preferences',config,'finalized',dinners),
  'catalogKept',kept,'catalogHistory',history);
end
$$;
revoke all on function public.mat_claim_week_plan(uuid,boolean,boolean,date,boolean,integer,integer,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.mat_claim_week_plan(uuid,boolean,boolean,date,boolean,integer,integer,jsonb,boolean) to service_role;
commit;
