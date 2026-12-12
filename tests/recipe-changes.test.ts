import { expect, it } from 'vitest'
import type { Snapshot } from '../src/api'
import { makeDb, newUser, publish, query, read, rpc, type Claim } from './db.ts'

it('begränsar receptbyte till vald dag eller plats och bevarar identiteter och röster på andra dagar',async()=>{
  const db=await makeDb()
  try {
    const a=await newUser(db,'a@recipes.test'), b=await newUser(db,'b@recipes.test')
    await rpc(db,a,'create',{name:'Anna',family:'Test'})
    await rpc(db,b,'join',{name:'Bo',token:(await rpc(db,a,'invite')).token})
    const start=(await read<Snapshot>(db,a)).start
    const claim=(user:string,day:number|null,slot:number|null,exclude:string[]|null)=>
      query<Claim|null>(db,'service_role',null,
        'select public.mat_claim_recipes($1,true,false,$2,false,$3,$4,$5) value',[user,start,day,slot,exclude])
    await publish(db,(await claim(a,null,null,null))!)
    const initial=await read<Snapshot>(db,a,start)
    const day=initial.proposals[0].day
    const other=initial.proposals.find(p=>p.day!==day)!
    await expect(claim(b,day,0,null)).rejects.toThrow(/administratör/)
    const changed=await Promise.all([claim(a,day,0,null),claim(a,day,0,null)])
    expect(changed.filter(Boolean)).toHaveLength(1)
    await publish(db,changed.find(Boolean)!)
    let view=await read<Snapshot>(db,a,start)
    expect(view.proposals.filter(p=>p.id!==initial.proposals.find(old=>old.day===p.day&&old.slot===p.slot)?.id)).toHaveLength(1)
    await rpc(db,b,'vote',{start,day:other.day,proposal:other.id})
    await publish(db,(await claim(a,day,null,null))!)
    const after=await read<Snapshot>(db,a,start)
    expect(after.proposals.filter(p=>p.day===day).every(p=>!view.proposals.some(old=>old.recipe.name===p.recipe.name))).toBe(true)
    expect(after.proposals.filter(p=>p.day!==day)).toEqual(view.proposals.filter(p=>p.day!==day))
    expect((await read<Snapshot>(db,b,start)).votes[other.day]).toBe(other.id)
    expect(after.votes).toEqual({})
    await expect(claim(a,other.day,0,null)).rejects.toThrow(/redan har röstat/)
    await expect(claim(a,null,null,['paprika'])).rejects.toThrow(/innan någon har röstat/)
    await expect(query(db,'authenticated',a,"select public.mat_claim_recipes(null,true,false,null,false,null,null,null) value")).rejects.toThrow(/permission denied/)

    const c=await newUser(db,'c@recipes.test')
    await rpc(db,c,'create',{name:'Cleo',family:'Begränsningar'})
    await rpc(db,c,'preferences',{name:'Cleo',preferences:{avoid:[],allergies:['fisk'],favorites:[]}})
    const startC=(await read<Snapshot>(db,c)).start
    const restricted=await query<Claim>(db,'service_role',null,
      'select public.mat_claim_recipes($1,true,false,$2,false,null,null,$3) value',[c,startC,['paprika']])
    expect(restricted.settings.exclude).toContain('paprika')
    expect(restricted.prefs[0].allergies).toEqual(['fisk'])
    await publish(db,restricted)
    view=await read<Snapshot>(db,c,startC)
    expect(view.temporaryExclusions).toEqual(['paprika'])
    expect(JSON.stringify(view.proposals)).not.toMatch(/paprika|laxfilé/i)
    expect(view.settings.exclude).not.toContain('paprika')
  } finally {await db.close()}
})
