import { expect, it } from 'vitest'
import type { Snapshot } from '../src/api'
import { defaults, isoWeek } from '../supabase/functions/_shared/domain.ts'
import { defaultSchedule, nextPlanningWeek, noticeMessage } from '../supabase/functions/_shared/schedule.ts'
import { makeDb, newUser, publish, query, read, rpc, type Claim } from './db.ts'

it('väljer nästa ISO-vecka även över årsskiftet i svensk tid',()=>{
  expect(isoWeek(nextPlanningWeek(new Date('2026-12-27T23:15:00Z')))).toEqual({year:2027,week:1})
  expect(nextPlanningWeek(new Date('2026-12-27T22:15:00Z'))).toBe('2026-12-28')
  expect(noticeMessage('shopping',3,true)).toMatchObject({view:'shop',body:expect.stringContaining('3 varor')})
  expect(noticeMessage('shopping',0,false).view).toBe('vote')
})

it('reserverar planering och notiser atomärt, respekterar pauser, status och svensk tid',async()=>{
  const db=await makeDb()
  try {
    const a=await newUser(db,'a@schedule.test'), b=await newUser(db,'b@schedule.test')
    await rpc(db,a,'create',{name:'Anna',family:'Test'})
    await rpc(db,b,'join',{name:'Bo',token:(await rpc(db,a,'invite')).token})
    const family=(await db.query<{family:string}>('select family from public.members where user_id=$1',[a])).rows[0].family
    const time=(await db.query<{now:string;day:number;next:string}>(`select to_char(now() at time zone 'Europe/Stockholm','HH24:MI') as now,
     extract(isodow from now() at time zone 'Europe/Stockholm')::int-1 as day,
     (date_trunc('week',now() at time zone 'Europe/Stockholm')::date+7)::text as next`)).rows[0]
    const due={enabled:true,day:time.day,time:time.now}
    const actor=(user:string,input:unknown)=>query(db,'authenticated',user,'select public.mat_notification_settings($1) value',[input])
    const schedule={...defaultSchedule,generate:due,tuesday:due,wednesday:due,shopping:due}
    const dueAt=async (at:string)=> (await db.query<{due:boolean}>('select public.mat_slot_due($1,\'generate\',$2,10) due',[family,at])).rows[0].due
    expect(await dueAt('2026-01-05T17:00:00Z')).toBe(true)
    expect(await dueAt('2026-07-06T16:00:00Z')).toBe(true)
    expect(await dueAt('2026-07-06T17:00:00Z')).toBe(false)
    expect(await dueAt('2026-07-06T16:30:00Z')).toBe(false)
    await actor(a,{...schedule,generate:{...due,enabled:false}})
    const claim=()=>query<Claim|null>(db,'service_role',null,'select public.mat_claim_for_week($1,false,false,$2,true) value',[a,time.next])
    expect(await claim()).toBeNull()
    await actor(a,schedule)
    await db.query("insert into public.planning_pauses select $1::uuid,$2::date+n from generate_series(0,3) n",[family,time.next])
    expect(await claim()).toBeNull()
    await db.query('delete from public.planning_pauses where day_on<>$1',[time.next])
    const claimed=(await Promise.all([claim(),claim()])).filter((c):c is Claim=>!!c)
    expect(claimed).toHaveLength(1)
    expect(claimed[0].settings.days).toEqual([1,2,3])
    await publish(db,claimed[0])
    expect(await claim()).toBeNull()
    const snap=await read<Snapshot>(db,a,time.next)
    expect(snap.votes).toEqual({})
    expect(snap.settings).toMatchObject({options:defaults.options})
    for(const [user,id] of [[a,'a'],[b,'b']]) await query(db,'authenticated',user,
      'select public.mat_notification_settings(null,null,$1) value',[{
        endpoint:'https://fcm.googleapis.com/fcm/send/'+id,keys:{auth:'a'.repeat(22),p256dh:'b'.repeat(87)},
      }])
    const take=(mode:string)=>query<{kind:string;remaining:number;ready:boolean;subscription:{endpoint:string}}[]>(db,'service_role',null,
     'select coalesce(jsonb_agg(x),\'[]\') value from public.mat_take_notices($1) x',[mode])
    const vote=async(user:string)=>{
      for(const proposal of snap.proposals.filter(p=>p.slot===0)) await rpc(db,user,'vote',{start:time.next,day:proposal.day,proposal:proposal.id})
      await rpc(db,user,'confirm',{start:time.next})
    }
    await vote(a)
    const reminders=await take('tick')
    expect(reminders.map(x=>x.kind).sort()).toEqual(['generate','shopping','tuesday','wednesday'])
    expect(reminders.every(x=>x.subscription.endpoint.endsWith('/b')&&!x.ready)).toBe(true)
    expect(await take('tick')).toEqual([])
    await vote(b)
    const ready=await Promise.all([take('ready'),take('ready')])
    expect(ready.flat().map(x=>x.kind)).toEqual(['ready','ready'])
    const week=(await read<Snapshot>(db,a,time.next)).weekId
    await db.query('update public.shopping set home=true where week=$1',[week])
    expect(await take('tick')).toEqual([])
    await db.query('update public.shopping set home=false where week=$1 and key=(select min(key) from public.shopping where week=$1)',[week])
    expect(await take('tick')).toMatchObject([{kind:'shopping',remaining:1,ready:true}])
    await expect(query(db,'authenticated',a,"select public.mat_take_notices('tick') value")).rejects.toThrow(/permission denied/)
    const c=await newUser(db,'c@schedule.test')
    await rpc(db,c,'create',{name:'Cleo',family:'Reservtest'})
    await actor(c,schedule)
    const claimFailed=()=>query<Claim|null>(db,'service_role',null,
      'select public.mat_claim_for_week($1,false,true,$2,true) value',[c,time.next])
    const fail=async(lease:string)=>{
      await query(db,'service_role',null,"select public.mat_publish($1,'reserve','{}','[]','Testavbrott') value",[lease])
    }
    const first=await claimFailed()
    expect(first?.useAI).toBe(true)
    await fail(first!.lease)
    expect(await claimFailed()).toBeNull()
    await db.query("update public.generation_log set started=now()-interval '11 minutes' where id=$1",[first!.lease])
    const retry=await claimFailed()
    expect(retry?.lease).not.toBe(first?.lease)
    await fail(retry!.lease)
    await db.query("update public.generation_log set started=now()-interval '11 minutes' where id=$1",[retry!.lease])
    expect(await claimFailed()).toBeNull()
    expect((await read<Snapshot>(db,c,time.next)).proposals).toEqual([])
  } finally {await db.close()}
})
