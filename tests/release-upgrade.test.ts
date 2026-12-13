import { readFile,readdir } from 'node:fs/promises'
import { expect,it } from 'vitest'
import type { Snapshot } from '../src/api'
import { defaults } from '../supabase/functions/_shared/domain.ts'
import { defaultSchedule } from '../supabase/functions/_shared/schedule.ts'
import { mealDate,type MealPlanLimits } from '../supabase/functions/_shared/catalog/meal-preferences.ts'
import { planRecipes } from '../supabase/functions/_shared/catalog/planner.ts'
import { makeDb,newUser,publish,query,read,rpc,type Claim } from './db'

it('uppgraderar publicerat v1.0.0-schema med befintliga familje- och Auth-data',async()=>{
  const db=await makeDb()
  try {
    await db.exec(`
      create table auth.identities(user_id uuid references auth.users, provider text);
      create table auth.sessions(id uuid primary key default gen_random_uuid(),user_id uuid references auth.users);
    `)
    const admin=await newUser(db,'upgrade-admin@example.test')
    const member=await newUser(db,'upgrade-member@example.test')
    await db.query("insert into auth.identities values ($1,'email'),($2,'email')",[admin,member])
    await db.query('insert into auth.sessions(user_id) values ($1),($2)',[admin,member])
    await rpc(db,admin,'create',{name:'Anna',family:'Provfamiljen från v1.0.0'})
    await rpc(db,member,'join',{name:'Bo',token:(await rpc(db,admin,'invite')).token})
    const settings={...defaults,days:[0,1],options:2,exclude:['fisk','skaldjur','bönor'],minutes:45}
    await rpc(db,admin,'settings',{settings})
    const now=(await db.query<{start:string}>("select date_trunc('week',now() at time zone 'Europe/Stockholm')::date::text start")).rows[0].start
    const history=mealDate(now,-7), future=mealDate(now,7), newWeek=mealDate(now,14)
    const claimWeek=(start:string)=>query<Claim|null>(db,'service_role',null,
      'select public.mat_claim_for_week($1,true,false,$2,false) value',[admin,start])
    const plan=await claimWeek(now)
    expect(await publish(db,plan!)).toBe(true)
    const draft=await read<Snapshot>(db,admin,now)
    for(const [actor,slot] of [[admin,0],[member,1]] as const) {
      for(const proposal of draft.proposals.filter(p=>p.slot===slot)) {
        await rpc(db,actor,'vote',{start:now,day:proposal.day,proposal:proposal.id})
      }
      await rpc(db,actor,'confirm',{start:now})
    }
    await rpc(db,member,'add',{start:now,name:'Provkaffe',amount:2,unit:'st',group:'Skafferi'})
    const checked=(await read<Snapshot>(db,admin,now)).items.find(item=>item.name==='Provkaffe')!
    await rpc(db,admin,'item',{start:now,key:checked.key,patch:{checked:true}})
    await db.query('select public.mat_archive_plan($1)',[draft.weekId])
    await db.query('update public.weeks set start_on=$1 where id=$2',[history,draft.weekId])
    for(const start of [now,future]) expect(await publish(db,(await claimWeek(start))!)).toBe(true)
    const current=(await read<Snapshot>(db,admin,now)).proposals[0]
    await rpc(db,admin,'vote',{start:now,day:current.day,proposal:current.id})
    await rpc(db,member,'pause',{from:mealDate(future,1),to:mealDate(future,1),paused:true,confirmed:true})
    const prefs={avoid:['bönor'],allergies:['jordnötter'],favorites:['Provgryta']}
    await rpc(db,member,'preferences',{name:'Bo',preferences:prefs})
    const schedule={...defaultSchedule,generate:{enabled:true,day:4,time:'17:24'}}
    const device={endpoint:'https://fcm.googleapis.com/fcm/send/upgrade-fixture',keys:{auth:'a'.repeat(22),p256dh:'b'.repeat(87)}}
    const kinds=['tuesday','shopping']
    await query(db,'authenticated',admin,'select public.mat_notification_settings($1,null,null) value',[schedule])
    await query(db,'authenticated',member,'select public.mat_notification_settings(null,$1,$2) value',[kinds,device])
    const tables=['auth.users','auth.identities','auth.sessions','members','weeks','recipes','ingredients','proposals','votes','ballots',
      'meals','shopping','ratings','planning_pauses','mat_plan_archive','mat_push_devices','mat_push_preferences','mat_schedule']
    const records=async()=>Object.fromEntries(await Promise.all(tables.map(async name=>[name,
      (await db.query<{rows:unknown}>(`select jsonb_agg(to_jsonb(row) order by to_jsonb(row)::text) rows from ${name.includes('.')?name:'public.'+name} row`)).rows[0].rows,
    ])))
    const before=await records()
    const oldSnapshots=await Promise.all([history,now,future].map(start=>read<Snapshot>(db,member,start)))
    const staged=new URL('../supabase/staged/',import.meta.url)
    for(const filename of (await readdir(staged)).filter(file=>/^2026121100(?:08|09|10|11|12)_/.test(file)).sort()) {
      await db.exec(await readFile(new URL(filename,staged),'utf8'))
    }
    expect(await records()).toEqual(before)
    for(const [index,start] of [history,now,future].entries()) {
      const after=await read<Snapshot>(db,member,start)
      expect(after).toMatchObject({me:member,family:'Provfamiljen från v1.0.0',preferences:prefs})
      for(const key of ['start','status','proposals','meals','votes','results','items','pausedDays','archivedPlans'] as const) {
        expect(after[key]).toEqual(oldSnapshots[index][key])
      }
    }
    const old=await read<Snapshot>(db,member,history)
    expect(old.items).toContainEqual(expect.objectContaining({name:'Provkaffe',checked:true}))
    expect(old.meals.length).toBe(2)
    expect(old.results.length).toBe(4)
    expect(old.archivedPlans).toHaveLength(1)
    const archived=await query<Snapshot>(db,'authenticated',member,'select public.mat_archived_plan($1) value',[old.archivedPlans![0].id])
    expect(archived.meals).toHaveLength(2)
    expect(await query(db,'authenticated',member,'select public.mat_notification_settings(null,null,null) value'))
      .toMatchObject({schedule,kinds,endpoints:[device.endpoint]})
    const catalogClaim=await query<Claim&{mealLimits:MealPlanLimits}>(db,'service_role',null,
      'select public.mat_claim_for_week($1,true,false,$2,false) value',[admin,newWeek])
    expect(catalogClaim.useAI).toBe(false)
    const slots=catalogClaim.settings.days.flatMap(day=>Array.from({length:catalogClaim.settings.options},(_,slot)=>({day,slot})))
    const proposed=planRecipes({settings:catalogClaim.settings,preferences:catalogClaim.prefs,history:new Set(),favorites:new Set(),
      slots,limits:catalogClaim.mealLimits}).map(offer=>offer.recipe)
    expect(await query(db,'service_role',null,"select public.mat_publish($1,'reserve',$2,$3) value",
      [catalogClaim.lease,catalogClaim.settings,JSON.stringify(proposed)])).toBe(true)
    expect((await read<Snapshot>(db,admin,newWeek)).source).toBe('catalog')
    expect((await read<Snapshot>(db,member,history)).meals).toEqual(old.meals)
  } finally {await db.close()}
})
