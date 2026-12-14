import { readdir,readFile } from 'node:fs/promises'
import { afterAll,beforeAll,expect,it } from 'vitest'
import { makeDb,newUser,publish,query,read,rpc,type Claim,type Db } from './db'
import { dateAt,isoWeek } from '../supabase/functions/_shared/domain.ts'
import { calendarWeek,canPlan,nextPlanningWeek } from '../supabase/functions/_shared/schedule.ts'
import type { Snapshot } from '../src/api'

let db:Db,owner:string,member:string,solo:string,outsider:string
const current=calendarWeek(),next=nextPlanningWeek(),later=dateAt(current,14).toISOString().slice(0,10)
const outside=dateAt(current,21).toISOString().slice(0,10)
const service=<T>(sql:string,args:unknown[]=[])=>query<T>(db,'service_role',null,sql,args)
const claim=(actor:string,start:string,change:number|null=null,replan:boolean|null=null)=>
  service<Claim|null>('select public.mat_claim_week_plan($1,true,false,$2,false,$3,null,null,$4) value',[actor,start,change,replan])
const state=(actor:string,start:string)=>read<Snapshot>(db,actor,start)
const vote=(actor:string,start:string,day:number,proposal:string)=>rpc(db,actor,'vote',{start,day,proposal})
async function choose(actor:string,start:string,slot:number){
  const s=await state(actor,start)
  for(const p of s.proposals.filter(p=>p.slot===slot)) await vote(actor,start,p.day,p.id)
}
beforeAll(async()=>{
  db=await makeDb()
  owner=await newUser(db,'dev003-owner@example.test')
  member=await newUser(db,'dev003-member@example.test')
  solo=await newUser(db,'dev003-solo@example.test')
  outsider=await newUser(db,'dev003-outsider@example.test')
  await rpc(db,owner,'create',{name:'Ägare',family:'Två personer'})
  const invite=await rpc(db,owner,'invite')
  await rpc(db,member,'join',{name:'Medlem',token:invite.token})
  await rpc(db,solo,'create',{name:'Ensam',family:'En person'})
  const dir=new URL('../supabase/staged/',import.meta.url)
  for(const file of (await readdir(dir)).filter(n=>n.endsWith('.sql')&&n<'202612110016').sort()) await db.exec(await readFile(new URL(file,dir),'utf8'))
  // Existing plan, persisted before migration. New policy must leave its data and access intact.
  await db.query("insert into public.weeks(family,start_on,settings,status,source) select family,$1,'{\"days\":[0,1,2,3],\"options\":3}'::jsonb,'ready','reserve' from public.members where user_id=$2",[current,owner])
  await db.exec(await readFile(new URL('202612110016_week_planning.sql',dir),'utf8'))
},25000)
afterAll(async()=>{await db?.close()})

it('avgränsar nästa och nästnästa ISO-vecka även vid veckoskifte och årsskifte',async()=>{
  for(const [at,start,expected] of [
    ['2027-01-03T22:59:59Z','2027-01-04',true],
    ['2027-01-03T23:00:00Z','2027-01-04',false],
    ['2027-01-03T23:00:00Z','2027-01-18',true],
    ['2027-01-03T23:00:00Z','2027-01-25',false],
    ['2027-06-06T22:00:00Z','2027-06-07',false],
  ] as const){
    expect(canPlan(start,new Date(at))).toBe(expected)
    expect(await db.query('select public.mat_manual_week_allowed($1,$2) ok',[start,at])).toMatchObject({rows:[{ok:expected}]})
  }
  expect(isoWeek(nextPlanningWeek(new Date('2027-01-03T22:59:59Z')))).toEqual({week:1,year:2027})
  expect(await state(owner,current)).toMatchObject({status:'ready',plannedDays:[0,1,2,3],canPlan:false,canGenerate:false})
  await db.query("insert into public.weeks(family,start_on,settings,status,source) select family,$1,'{\"days\":[0,1,2,3],\"options\":2}'::jsonb,'open','reserve' from public.members where user_id=$2",[current,solo])
  expect(await state(solo,current)).toMatchObject({status:'closed',canPlan:false})
  await expect(rpc(db,solo,'confirm',{start:current})).rejects.toThrow(/stängd/)
  await expect(rpc(db,solo,'close',{start:current,confirmed:true})).rejects.toThrow(/stängd/)
  expect(await claim(owner,current)).toBeNull()
  expect(await claim(owner,outside)).toBeNull()
  await expect(claim(outsider,next)).rejects.toThrow(/hushåll/)
  await expect(query(db,'authenticated',owner,'select public.mat_claim_for_week($1,true,false,$2,false) value',[owner,next])).rejects.toThrow(/permission denied/)
})

it('låser samtidig generering, tillåter återförsök och spärrar ny generering efter publicering',async()=>{
  const results=await Promise.all([claim(member,next),claim(owner,next)])
  const first=results.filter((result):result is Claim=>!!result)
  expect(first).toHaveLength(1)
  expect(first[0].settings).toMatchObject({options:2,days:[0,1,2,3],dinner:2,boxes:2})
  await service('select public.mat_publish($1,$2,$3,$4,$5) value',[first[0].lease,'reserve',first[0].settings,'[]','Tillfälligt avbrott'])
  expect(await state(owner,next)).toMatchObject({status:'waiting',canGenerate:true})
  const retry=await claim(member,next)
  expect(retry).not.toBeNull()
  await db.query('update public.weeks set start_on=$1 where lease=$2',[outside,retry!.lease])
  expect(await publish(db,retry!)).toBe(false)
  await db.query('update public.weeks set start_on=$1 where lease=$2',[next,retry!.lease])
  expect(await publish(db,retry!)).toBe(true)
  expect(await claim(owner,next)).toBeNull()
  expect(await claim(owner,next,0)).toBeNull()
  expect(await claim(owner,next,null,true)).toBeNull()
  expect((await state(member,next)).proposals.map(p=>[p.day,p.slot,p.recipe.portions])).toEqual(
    [0,1,2,3].flatMap(day=>[[day,0,4],[day,1,4]]))
})

it('ångrar och byter egna röster, döljer dem och fastställer atomärt vid samtidiga bekräftelser',async()=>{
  await choose(owner,next,0)
  await rpc(db,owner,'confirm',{start:next})
  const [first,second]=(await state(owner,next)).proposals.filter(p=>p.day===0)
  await vote(owner,next,0,first.id)
  expect((await state(owner,next)).votes[0]).toBeUndefined()
  expect((await state(member,next)).members[0].done).toBe(false)
  expect(await state(member,next)).toMatchObject({votes:{},results:[]})
  await vote(owner,next,0,second.id)
  await vote(owner,next,0,first.id)
  await choose(member,next,1)
  await Promise.all([rpc(db,owner,'confirm',{start:next}),rpc(db,member,'confirm',{start:next})])
  const ready=await state(owner,next)
  expect(ready.meals.map(m=>m.decider)).toEqual([owner,member,owner,member])
  expect(ready.items.length).toBeGreaterThan(0)
  expect(ready.results).toHaveLength(8)
  await rpc(db,member,'confirm',{start:next})
  expect((await state(owner,next)).meals).toEqual(ready.meals)
  await expect(vote(owner,current,0,first.id)).rejects.toThrow(/stängd/)
})

it('fastställer ensamhushållet direkt och respekterar hoppade dagar och pausade veckor',async()=>{
  await rpc(db,solo,'pause',{from:next,to:next,paused:true,confirmed:true})
  await rpc(db,solo,'pause',{from:later,to:dateAt(later,6).toISOString().slice(0,10),paused:true,confirmed:true})
  expect(await claim(solo,later)).toBeNull()
  expect(await state(solo,later)).toMatchObject({status:'paused',canGenerate:false})
  const lease=await claim(solo,next)
  expect(lease?.settings.days).toEqual([1,2,3])
  expect(await publish(db,lease!)).toBe(true)
  await expect(rpc(db,solo,'pause',{from:next,to:next,paused:false,confirmed:true})).rejects.toThrow(/utan förslag/)
  await choose(solo,next,0)
  await rpc(db,solo,'confirm',{start:next})
  expect((await state(solo,next)).meals.map(m=>m.day)).toEqual([1,2,3])
  expect(await state(solo,next)).toMatchObject({status:'ready'})
})

it('använder endast ägarens kompletta val och lämnar utslagsrösten orörd vid manuellt fastställande',async()=>{
  expect(await publish(db,(await claim(member,later))!)).toBe(true)
  const tentative=(await state(member,later)).proposals.find(p=>p.day===0&&p.slot===1)!
  await vote(member,later,0,tentative.id)
  await expect(rpc(db,member,'close',{start:later,confirmed:true})).rejects.toThrow(/ägaren/)
  await expect(rpc(db,owner,'close',{start:later,confirmed:true})).rejects.toThrow(/varje aktiv dag/)
  await choose(owner,later,0)
  await expect(rpc(db,owner,'close',{start:later})).rejects.toThrow(/ägaren/)
  const before=await state(owner,later)
  const tie=()=>db.query('select next_tie from public.families where id=$1',[before.householdId])
  const originalTie=(await tie()).rows
  const device={endpoint:'https://fcm.googleapis.com/dev003-notice',keys:{p256dh:'A'.repeat(87),auth:'B'.repeat(22)}}
  await query(db,'authenticated',member,'select public.mat_notification_settings(null,null,$1,null) value',[device])
  await rpc(db,owner,'close',{start:later,confirmed:true})
  const noticeRows=(await db.query("select kind,start_on::text from public.mat_take_notices('ready',$1,null)",[owner])).rows
  expect(noticeRows).toHaveLength(2)
  expect(noticeRows).toEqual(expect.arrayContaining([{kind:'ready',start_on:next},{kind:'ready',start_on:later}]))
  expect((await db.query("select kind from public.mat_take_notices('ready',$1,null)",[owner])).rows).toEqual([])
  const ready=await state(owner,later)
  expect(ready.meals.map(m=>m.proposal)).toEqual(Object.values(before.votes))
  expect(ready.meals.every(m=>m.reason==='Fastställd av ägaren')).toBe(true)
  expect(ready.results).toEqual([])
  expect(ready.items.length).toBeGreaterThan(0)
  expect((await tie()).rows).toEqual(originalTie)
  await expect(vote(solo,later,0,ready.meals[0].proposal)).rejects.toThrow()
})
