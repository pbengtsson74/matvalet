import { expect, it } from 'vitest'
import type { Snapshot } from '../src/api'
import { dateAt, defaults, isoWeek, mondayOf } from '../supabase/functions/_shared/domain.ts'
import { claim, makeDb, newUser, publish, query, read, rpc } from './db.ts'

it('hanterar paus, ny bekräftelse, personligt resultat och slutlig låsning',async()=>{
  const db=await makeDb()
  try {
    const a=await newUser(db,'a@example.test'), b=await newUser(db,'b@example.test')
    await rpc(db,a,'create',{name:'Anna',family:'Testfamilj'})
    const {token}=await rpc(db,a,'invite')
    await rpc(db,b,'join',{name:'Bo',token})
    await rpc(db,a,'settings',{settings:{...defaults,release:0}})
    const start=(await read<Snapshot>(db,a)).start
    const to=dateAt(start,6).toISOString().slice(0,10)
    const pause=(from:string,to:string,paused:boolean)=>rpc(db,b,'pause',{from,to,paused,confirmed:true})
    await expect(rpc(db,b,'pause',{from:start,to,paused:true})).rejects.toThrow(/Bekräfta/)
    await pause(start,to,true)
    expect(await claim(db,a,false,true)).toBeNull()
    expect(await read<Snapshot>(db,a)).toMatchObject({status:'waiting',activeDays:[],pausedDays:[0,1,2,3,4,5,6]})
    await expect(query(db,'authenticated',b,'select count(*) value from public.planning_pauses')).rejects.toThrow(/permission denied/)
    const second=dateAt(start,1).toISOString().slice(0,10)
    await pause(second,to,false)
    const initial=await claim(db,a)
    expect(initial?.settings.days).toEqual([1,2,3])
    await publish(db,initial!)
    let snap=await read<Snapshot>(db,a)
    const vote=(user:string,day:number,slot:number)=>rpc(db,user,'vote',{
      start,day,proposal:snap.proposals.find(p=>p.day===day&&p.slot===slot)!.id,
    })
    for(const day of [1,2,3]) await vote(a,day,0)
    await rpc(db,a,'confirm',{start})
    expect((await read<Snapshot>(db,b)).results).toEqual([])
    await vote(a,1,1)
    expect((await read<Snapshot>(db,b)).members.find(m=>m.id===a)?.done).toBe(false)
    expect((await read<Snapshot>(db,b)).votes).toEqual({})
    await rpc(db,a,'confirm',{start})
    await pause(second,second,true)
    const changed=await read<Snapshot>(db,a)
    expect(changed.votes[1]).toBeUndefined()
    expect(changed.votes[2]).toBeDefined()
    expect(changed.members.every(m=>!m.done)).toBe(true)
    await pause(start,start,false)
    const append=await claim(db,a)
    expect(append?.settings.days).toEqual([0])
    await publish(db,append!)
    snap=await read<Snapshot>(db,a)
    expect(snap.activeDays).toEqual([0,2,3])
    expect(snap.votes[2]).toBe(changed.votes[2])
    await vote(a,0,0)
    for(const day of [0,2,3]) await vote(b,day,1)
    await Promise.all([rpc(db,a,'confirm',{start}),rpc(db,b,'confirm',{start})])
    const result=await read<Snapshot>(db,a,start)
    expect(result.status).toBe('ready')
    expect(result.meals.map(m=>m.day)).toEqual([0,2,3])
    expect(result.results).toHaveLength(6)
    expect(result.votes[0]).toBe(snap.proposals.find(p=>p.day===0&&p.slot===0)!.id)
    await expect(vote(a,0,1)).rejects.toThrow(/inte öppen/)
    const blocked=await pause(start,start,true)
    expect(blocked).toMatchObject({changed:0,lockedWeeks:[start]})
    expect((await read<Snapshot>(db,a,start)).pausedDays).toEqual([1])

    const future=dateAt(start,7).toISOString().slice(0,10)
    const futureEnd=dateAt(future,6).toISOString().slice(0,10)
    const saved=await pause(future,futureEnd,true)
    expect(saved).toMatchObject({changed:7,firstChanged:future,lockedWeeks:[]})
    for(const user of [a,b]) {
      const reopened=await read<Snapshot>(db,user,dateAt(future,2).toISOString().slice(0,10))
      expect(reopened).toMatchObject({start:future,activeDays:[],proposals:[],meals:[],items:[]})
    }
    expect((await read<Snapshot>(db,a,start)).status).toBe('ready')
    await pause(future,future,false)
    expect((await read<Snapshot>(db,b,future)).activeDays).toEqual([0])

    let winter=mondayOf(start.slice(0,4)+'-12-31')
    if(winter<=futureEnd) winter=mondayOf(String(Number(start.slice(0,4))+1)+'-12-31')
    const winterEnd=dateAt(winter,20).toISOString().slice(0,10)
    await pause(winter,winterEnd,true)
    expect(dateAt(winterEnd,0).getUTCFullYear()).toBeGreaterThan(dateAt(winter,0).getUTCFullYear())
    for(const offset of [0,7,14]) {
      const entry=await read<Snapshot>(db,b,dateAt(winter,offset).toISOString().slice(0,10))
      expect(entry.activeDays).toEqual([])
    }

    const replacement=result.proposals.find(p=>p.day===0&&p.slot===2)!
    const original=result.meals[0].original
    await rpc(db,b,'replace',{start,day:0,proposal:replacement.id,confirmed:true})
    const after=await read<Snapshot>(db,a,start)
    const partner=await read<Snapshot>(db,b,start)
    expect(after.meals[0]).toMatchObject({proposal:replacement.id,original})
    expect(partner.meals).toEqual(after.meals)
    expect(partner.items).toEqual(after.items)
    expect(after.votes).toEqual(result.votes)
    expect(after.results).toEqual(result.results)
    expect(after.items).not.toEqual(result.items)

  } finally {await db.close()}
})

it('bevarar datum och ISO-veckor vid semester över ett årsskifte',()=>{
  const first='2025-12-29'
  expect(isoWeek(first)).toEqual({year:2026,week:1})
  expect(dateAt(first,5).toISOString().slice(0,10)).toBe('2026-01-03')
  expect(isoWeek('2026-01-05')).toEqual({year:2026,week:2})
})
