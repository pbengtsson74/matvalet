import { afterAll, beforeAll, expect, it } from 'vitest'
import { claim, makeDb, newUser, publish, query, read, rpc, type Db } from './db.ts'
import type { Snapshot } from '../src/api'

let db:Db
let alice:string
let bob:string
let outsider:string
beforeAll(async()=>{
  db=await makeDb()
  alice=await newUser(db,'alice@example.test')
  bob=await newUser(db,'bob@example.test')
  outsider=await newUser(db,'outsider@example.test')
})
afterAll(async()=>{await db?.close()})

it('godkänner endast tre AI-försök i en aktiverad, konfigurerad familj',async()=>{
  const results=await db.query<{available:boolean}>(
    'select public.mat_ai_available(attempt,true,true) available from generate_series(0,3) attempt'
  )
  expect(results.rows.map(row=>row.available)).toEqual([true,true,true,false])
  const disabled=await db.query<{available:boolean}>('select public.mat_ai_available(0,true,false) available')
  expect(disabled.rows[0].available).toBe(false)
})

it('isolerar familjer och röster, respekterar medlemskap och låser genom hela veckoflödet',async()=>{
  await expect(read(db,null)).rejects.toThrow(/permission denied/)
  await expect(claim(db,outsider)).rejects.toThrow(/Anslut till en familj/)
  await expect(query(db,'authenticated',alice,'select public.mat_claim(null,false,true) value')).rejects.toThrow(/permission denied/)
  await rpc(db,alice,'create',{name:'Alice',family:'Familjen'})
  const {token}=await rpc(db,alice,'invite')
  await rpc(db,bob,'join',{name:'Bob',token})
  await expect(rpc(db,outsider,'join',{name:'Gäst',token})).rejects.toThrow(/förbrukad/)
  await rpc(db,outsider,'create',{name:'Gäst',family:'Annan familj'})
  const parallel=await Promise.all([claim(db,alice,false,true),claim(db,bob,false,true)])
  expect(parallel.filter(Boolean)).toHaveLength(1)
  const c=parallel.find(Boolean)!
  expect(c.useAI).toBe(true)
  expect(await publish(db,c)).toBe(true)
  expect(await publish(db,c)).toBe(false)
  for(let i=0;i<2;i++){
    const retry=await claim(db,alice,true,true)
    expect(retry?.useAI).toBe(true)
    await publish(db,retry!)
  }
  const exhausted=await claim(db,alice,true,true)
  expect(exhausted?.useAI).toBe(false)
  await publish(db,exhausted!)
  const a=await read<Snapshot>(db,alice)
  expect(a.members).toHaveLength(2)
  expect(a.attempts).toBe(3)
  expect((await read<Snapshot>(db,outsider,a.start)).proposals).toEqual([])
  await expect(query(db,'authenticated',bob,'select proposal value from public.votes')).rejects.toThrow(/permission denied/)
  await expect(rpc(db,outsider,'vote',{start:a.start,day:0,proposal:a.proposals[0].id})).rejects.toThrow(/Veckan finns inte/)
  await expect(rpc(db,bob,'close',{start:a.start,confirmed:true})).rejects.toThrow(/administratör/)
  await expect(rpc(db,alice,'vote',{start:a.start,day:1,proposal:a.proposals[0].id})).rejects.toThrow(/dagens alternativ/)
  await rpc(db,alice,'vote',{start:a.start,day:0,proposal:a.proposals[1].id})
  for(const p of a.proposals.filter(p=>p.slot===0)){
    await rpc(db,alice,'vote',{start:a.start,day:p.day,proposal:p.id,user_id:bob})
  }
  let b=await read<Snapshot>(db,bob)
  expect(b.votes).toEqual({})
  expect(b.results).toEqual([])
  await expect(claim(db,alice,true,true)).resolves.toBeNull()
  for(const p of a.proposals.filter(p=>p.slot===(p.day===3?0:1))){
    await rpc(db,bob,'vote',{start:a.start,day:p.day,proposal:p.id})
  }
  await Promise.all([rpc(db,alice,'confirm',{start:a.start}),rpc(db,bob,'confirm',{start:a.start})])
  b=await read<Snapshot>(db,bob)
  expect(b.meals.map(m=>m.decider)).toEqual([alice,bob,alice,null])
  expect(b.results).toHaveLength(8)
  const item=b.items[0]
  await rpc(db,alice,'item',{start:b.start,key:item.key,patch:{checked:true}})
  expect((await read<Snapshot>(db,bob)).items.find(i=>i.key===item.key)?.checked).toBe(true)
  await rpc(db,alice,'add',{start:b.start,name:'Glass',amount:2,unit:'st',group:'Frysvaror'})
  const newDish=b.proposals.find(p=>p.day===0&&p.id!==b.meals[0].proposal)!
  await rpc(db,bob,'replace',{start:b.start,day:0,proposal:newDish.id,confirmed:true})
  const after=await read<Snapshot>(db,alice)
  expect(after.items.find(i=>i.name==='Glass')).toMatchObject({amount:2,manual:true})
  expect(after.meals[0]).toMatchObject({proposal:newDish.id,original:b.meals[0].proposal,reason:'Utslagsröst'})
  expect(after.items.some(i=>i.changed)||after.items.length!==b.items.length).toBe(true)
  await rpc(db,alice,'confirm',{start:b.start})
  expect((await read<Snapshot>(db,bob)).meals).toEqual(after.meals)
  await db.query("update public.weeks set start_on=start_on-7 where id=$1",[after.weekId])
  expect((await read<Snapshot>(db,bob)).history).toHaveLength(1)
  const next=await claim(db,bob)
  await publish(db,next!)
  const upcoming=await read<Snapshot>(db,alice)
  await rpc(db,alice,'vote',{start:upcoming.start,day:0,proposal:upcoming.proposals[0].id})
  await rpc(db,bob,'vote',{start:upcoming.start,day:0,proposal:upcoming.proposals[1].id})
  await rpc(db,alice,'close',{start:upcoming.start,confirmed:true})
  const manuallyClosed=await read<Snapshot>(db,bob)
  expect(manuallyClosed.meals[0].decider).toBe(bob)
  expect(manuallyClosed.meals.slice(1).every(m=>m.reason==='Automatiskt vald')).toBe(true)
  expect(manuallyClosed.results).toEqual([])
})
