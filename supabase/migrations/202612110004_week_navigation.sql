-- Keep the existing RPC signatures and grants. Only report which plan dates changed and normalize the selected week.
create or replace function public.mat_change_pause(target_family uuid, data jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare first_day date; last_day date; today date:=(now() at time zone 'Europe/Stockholm')::date;
 pause boolean; changed date[]; locked jsonb; first_changed date; affected public.weeks;
begin
 -- Caller already holds the family lock.
 if data->'confirmed' is distinct from 'true'::jsonb or jsonb_typeof(data->'paused') is distinct from 'boolean'
 then raise exception 'Bekräfta ändringen av planeringsuppehållet.'; end if;
 if coalesce(data->>'from','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or coalesce(data->>'to','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
 then raise exception 'Ange två giltiga datum.'; end if;
 first_day:=(data->>'from')::date; last_day:=(data->>'to')::date; pause:=(data->>'paused')::boolean;
 if first_day < today or last_day < first_day or last_day-first_day>365 or last_day>today+730
 then raise exception 'Välj ett kommande datumintervall på högst 366 dagar inom de närmaste två åren.'; end if;
 select coalesce(jsonb_agg(start_on order by start_on),'[]') into locked from public.weeks
 where family=target_family and status='ready' and start_on<=last_day and start_on+6>=first_day;
 if pause then
  with inserted as (
   insert into public.planning_pauses(family,day_on)
   select target_family,first_day+n from generate_series(0,last_day-first_day) n
   where not exists(select 1 from public.weeks w where w.family=target_family and w.status='ready' and first_day+n between w.start_on and w.start_on+6)
   on conflict do nothing returning day_on
  ) select array_agg(day_on) into changed from inserted;
 else
  with removed as (
   delete from public.planning_pauses p where p.family=target_family and p.day_on between first_day and last_day
   and not exists(select 1 from public.weeks w where w.family=target_family and w.status='ready' and p.day_on between w.start_on and w.start_on+6)
   returning day_on
  ) select array_agg(day_on) into changed from removed;
 end if;

 for affected in select * from public.weeks w where w.family=target_family and w.status<>'ready'
   and exists(select 1 from unnest(changed) d where d-w.start_on in (select value::integer from jsonb_array_elements_text(w.settings->'days')))
   for update
 loop
   delete from public.votes where week=affected.id and (affected.start_on+day)=any(changed);
   delete from public.ballots where week=affected.id;
   update public.generation_log set outcome='expired' where id=affected.lease and outcome is null;
   update public.weeks set status=case when source is null then 'waiting' else 'open' end,lease=null,error=null where id=affected.id;
 end loop;
 select date_trunc('week',min(day)::timestamp)::date into first_changed from unnest(changed) day;
 return jsonb_build_object('changed',coalesce(cardinality(changed),0),'firstChanged',first_changed,'lockedWeeks',locked);
end $$;

create or replace function public.mat_snapshot(requested date default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.members; f public.families; w public.weeks; current_start date; requested_start date; planned jsonb; paused jsonb; active jsonb; stale boolean;
begin
 if auth.uid() is null then raise exception 'Logga in för att fortsätta.'; end if;
 select * into m from public.members where user_id=auth.uid();
 if not found then return null; end if;
 select * into f from public.families where id=m.family;
 current_start:=public.mat_week((f.settings->>'release')::integer);
 requested_start:=coalesce(date_trunc('week',requested::timestamp)::date,current_start);
 select * into w from public.weeks where family=f.id and start_on=requested_start;
 planned:=coalesce(w.settings,f.settings)->'days';
 paused:=public.mat_paused_days(f.id,requested_start);
 select coalesce(jsonb_agg(value order by value::integer),'[]') into active
 from jsonb_array_elements(planned) where not paused @> jsonb_build_array(value);
 select exists(select 1 from jsonb_array_elements_text(active) d where not exists(select 1 from public.proposals p where p.week=w.id and p.day=d.value::integer)) into stale;
 return jsonb_build_object(
 'me',m.user_id,'meName',m.name,'admin',m.seat=0,'family',f.name,'settings',f.settings,'preferences',m.preferences,
 'members',(select jsonb_agg(jsonb_build_object('id',x.user_id,'name',x.name,'done',b.user_id is not null) order by x.seat)
   from public.members x left join public.ballots b on b.user_id=x.user_id and b.week=w.id where x.family=f.id),
 'start',requested_start,'currentStart',current_start,'weekId',w.id,
 'plannedDays',planned,'pausedDays',paused,'activeDays',active,
 'pauseDates',coalesce((select jsonb_agg(day_on order by day_on) from public.planning_pauses where family=f.id and day_on>=(now() at time zone 'Europe/Stockholm')::date),'[]'),
 'status',case when active='[]' and w.status is distinct from 'ready' then 'waiting'
 when stale and (w.status is distinct from 'generating' or w.leased_at<now()-interval '2 minutes') and w.status is distinct from 'ready' then 'waiting'
 when w.status='generating' and w.leased_at<now()-interval '2 minutes' then case when w.source is null then 'waiting' else 'open' end else coalesce(w.status,'waiting') end,
 'source',w.source,'error',w.error,'attempts',coalesce(w.attempts,0),
 'proposals',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'day',p.day,'slot',p.slot,'recipe',r.data||jsonb_build_object('ingredients',
   (select jsonb_agg(jsonb_build_object('name',i.name,'amount',i.amount,'unit',i.unit,'group',i.shop_group) order by i.position)
     from public.ingredients i where i.recipe=r.id))) order by p.day,p.slot)
   from public.proposals p join public.recipes r on r.id=p.recipe where p.week=w.id and not paused @> jsonb_build_array(p.day)),'[]'),
 'votes',coalesce((select jsonb_object_agg(v.day,v.proposal) from public.votes v where v.week=w.id and v.user_id=m.user_id),'{}'),
 'results',case when w.results_visible then coalesce((select jsonb_agg(jsonb_build_object('day',v.day,'user',v.user_id,'proposal',v.proposal)) from public.votes v where v.week=w.id),'[]') else '[]'::jsonb end,
 'meals',coalesce((select jsonb_agg(jsonb_build_object('day',day,'proposal',proposal,'portions',portions,'reason',reason,'decider',decider,'original',original) order by day) from public.meals where week=w.id),'[]'),
 'items',coalesce((select jsonb_agg(jsonb_build_object('key',key,'name',name,'amount',amount,'unit',unit,'group',shop_group,'checked',checked,'home',home,'manual',manual,'deleted',deleted,'changed',changed) order by name) from public.shopping where week=w.id),'[]'),
 'history',coalesce((select jsonb_agg(to_jsonb(h) order by h.start desc) from (
   select start_on as start,status from public.weeks where family=f.id and status='ready' and start_on<>requested_start
   union
   select distinct date_trunc('week',day_on::timestamp)::date as start,'paused' as status
   from public.planning_pauses p where family=f.id and day_on<current_start and date_trunc('week',day_on::timestamp)::date<>requested_start
   and not exists(select 1 from public.weeks x where x.family=f.id and x.status='ready' and p.day_on between x.start_on and x.start_on+6)
   order by start desc limit 52
 ) h),'[]'),
 'ratings',coalesce((select jsonb_object_agg(recipe_name,label) from public.ratings where user_id=m.user_id),'{}'));
end $$;
