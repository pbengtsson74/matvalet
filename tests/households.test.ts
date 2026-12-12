import { afterAll, beforeAll, expect, it } from 'vitest'
import { readFile } from 'node:fs/promises'
import { makeDb, newUser, publish, query, read, rpc, type Claim, type Db } from './db'
import type { Snapshot } from '../src/api'

let db:Db
let alice:string
let bob:string
let other:string
let legacy:string
const invite=(actor:string,email:string,kind='member')=>rpc(db,actor,'householdInvite',{email,kind})
const accept=(actor:string,token?:string,family='Eget hushåll')=>rpc(db,actor,'acceptHouseholdInvite',{token,name:'Testperson',family})
const claim=(actor:string)=>query<Claim|null>(db,'service_role',null,
  'select public.mat_claim_week_plan($1,true,false,null,false,null,null,null,null) value',[actor])

beforeAll(async()=>{
  db=await makeDb()
  alice=await newUser(db,'alice@example.test')
  bob=await newUser(db,'bob@example.test')
  other=await newUser(db,'other@example.test')
  await rpc(db,alice,'create',{name:'Alice',family:'Bengtssons'})
  legacy=(await rpc(db,alice,'invite')).token!
  await db.exec(await readFile(new URL('../supabase/staged/202612110008_household_access.sql',import.meta.url),'utf8'))
})
afterAll(async()=>{await db?.close()})

it('kräver verifierad mottagare, avvisar utgångna, ersatta och återkallade länkar och förbrukar rätt länk en gång',async()=>{
  await expect(rpc(db,bob,'create',{family:'Eget'})).rejects.toThrow(/personlig/)
  await expect(rpc(db,bob,'join',{token:legacy})).rejects.toThrow(/personlig/)
  await expect(read(db,null)).rejects.toThrow(/permission denied/)
  const expired=await invite(alice,'bob@example.test')
  await db.query("update public.mat_household_invites set expires=now()-interval '1 second' where id=$1",[expired.inviteId])
  await expect(accept(bob,expired.token)).rejects.toThrow(/inte längre aktiv/)
  const revoked=await invite(alice,'bob@example.test')
  await rpc(db,alice,'revokeHouseholdInvite',{inviteId:revoked.inviteId})
  await expect(accept(bob,revoked.token)).rejects.toThrow(/inte längre aktiv/)
  const inviteBob=await invite(alice,' BOB@example.test ')
  const extra=await newUser(db,'extra-seat@example.test')
  const lastSeat=await invite(alice,'extra-seat@example.test')
  await expect(rpc(db,bob,'inspectHouseholdInvite',{token:inviteBob.token})).resolves.toMatchObject({
    invitation:{kind:'member',email:'bob@example.test',family:'Bengtssons'}
  })
  await expect(rpc(db,extra,'inspectHouseholdInvite',{token:inviteBob.token})).rejects.toThrow(/inte längre aktiv/)
  const inviteOther=await invite(alice,'other@example.test','household')
  await expect(accept(other,inviteBob.token)).rejects.toThrow(/inte längre aktiv/)
  await db.query('update auth.users set email_confirmed_at=null where id=$1',[bob])
  await expect(accept(bob,inviteBob.token)).rejects.toThrow(/inte längre aktiv/)
  await db.query('update auth.users set email_confirmed_at=now() where id=$1',[bob])
  const sameToken=await Promise.allSettled([accept(bob,inviteBob.token),accept(bob,inviteBob.token)])
  expect(sameToken.filter(result=>result.status==='fulfilled')).toHaveLength(1)
  await expect(accept(extra,lastSeat.token)).rejects.toThrow(/redan två medlemmar/)
  expect((await db.query('select count(*)::int households from public.families')).rows).toEqual([{households:1}])
  await accept(other,inviteOther.token)
  expect((await db.query('select count(*)::int households from public.families')).rows).toEqual([{households:2}])
  expect((await read<Snapshot>(db,alice)).family).toBe('Bengtssons')
  expect((await read<Snapshot>(db,bob)).admin).toBe(false)
  expect((await read<Snapshot>(db,other)).admin).toBe(true)
  expect((await read<Snapshot>(db,other)).family).toBe('Eget hushåll')
  const pending=await invite(alice,'pending@example.test','household')
  expect((await read<Snapshot>(db,alice)).pendingInvites?.find(entry=>entry.id===pending.inviteId)).toMatchObject({email:'pending@example.test'})
  expect((await read<Snapshot>(db,bob)).pendingInvites).toEqual([])
  expect((await read<Snapshot>(db,other)).pendingInvites).toEqual([])
  await expect(rpc(db,other,'revokeHouseholdInvite',{inviteId:pending.inviteId})).rejects.toThrow(/inte längre aktiv/)
  await expect(invite(bob,'another@example.test','household')).rejects.toThrow(/administratör/)
  await expect(invite(alice,'third@example.test')).rejects.toThrow(/två medlemmar/)
})

it('skiljer på hushålls-ID, användar-ID och roller och nekar direkta administrativa anrop',async()=>{
  const admin=await read<Snapshot>(db,alice)
  const member=await read<Snapshot>(db,bob)
  expect(member.householdId).toBeTruthy()
  expect(member.householdId).toBe(admin.householdId)
  expect(member.me).not.toBe(admin.me)
  expect(member.members).toEqual(admin.members)
  expect(member.members.find(person=>person.id===member.me)?.role).toBe('member')
  expect(admin.members.find(person=>person.id===admin.me)?.role).toBe('admin')
  expect(member.settings).toEqual(admin.settings)
  const spoof={family:admin.householdId,memberId:admin.me,user_id:admin.me,admin:true}
  for(const [action,data] of [
    ['settings',{settings:admin.settings}],
    ['close',{start:admin.start,confirmed:true}],
    ['householdInvite',{email:'fake@example.test',kind:'household'}],
    ['revokeHouseholdInvite',{inviteId:admin.pendingInvites?.[0]?.id}],
    ['removeHouseholdMember',{confirmed:true}],
    ['renameHousehold',{name:'Obehörigt namn'}],
  ] as const) await expect(rpc(db,bob,action,{...spoof,...data})).rejects.toThrow(/administratör/)
  await expect(query(db,'authenticated',bob,'select public.mat_notification_settings($1,null,null,null) value',[{}])).rejects.toThrow(/administratör/)
  await expect(query(db,'authenticated',bob,'select public.mat_claim_week_plan($1,true,false,$2,false,null,null,null,true) value',[alice,admin.start])).rejects.toThrow(/permission denied/)
  await expect(query(db,'service_role',null,'select public.mat_claim_week_plan($1,true,false,$2,false,null,null,null,true) value',[bob,admin.start])).rejects.toThrow(/administratör/)
  await rpc(db,alice,'renameHousehold',{name:'Bengtssons test'})
  expect((await read<Snapshot>(db,bob)).family).toBe('Bengtssons test')
  await rpc(db,alice,'renameHousehold',{name:'Bengtssons'})
  await expect(query(db,'authenticated',bob,"select public.mat_notification_settings(null,array['ready'],null,null) value")).resolves.toMatchObject({kinds:['ready']})
  const pauseDate=new Date(Date.now()+21*86400000).toISOString().slice(0,10)
  await expect(rpc(db,bob,'pause',{from:pauseDate,to:pauseDate,confirmed:true,paused:true})).resolves.toMatchObject({changed:1})
  await rpc(db,bob,'pause',{from:pauseDate,to:pauseDate,confirmed:true,paused:false})
})

it('isolerar samtidiga hushåll, röstsekretess och tjänsteanrop',async()=>{
  const [a,b]=await Promise.all([claim(alice),claim(other)])
  expect(a?.start).toBe(b?.start)
  expect(a?.lease).not.toBe(b?.lease)
  expect(await Promise.all([publish(db,a!),publish(db,b!)])).toEqual([true,true])
  const [aliceState,otherState]=await Promise.all([read<Snapshot>(db,alice,a?.start),read<Snapshot>(db,other,b?.start)])
  expect(aliceState.proposals).toHaveLength(12)
  expect(otherState.proposals).toHaveLength(12)
  const proposal=aliceState.proposals[0]
  await expect(rpc(db,other,'vote',{start:a?.start,day:proposal.day,proposal:proposal.id})).rejects.toThrow()
  await rpc(db,alice,'vote',{start:a?.start,day:proposal.day,proposal:proposal.id,user_id:bob})
  expect((await read<Snapshot>(db,bob,a?.start)).votes).toEqual({})
  expect((await read<Snapshot>(db,bob,a?.start)).results).toEqual([])
  for(const sql of [
    'select email value from public.mat_household_invites',
    'select user_id value from public.votes',
    'select public.mat_active_actor($1) value',
    'select public.mat_command_legacy(\'invite\',\'{}\') value',
  ]) await expect(query(db,'authenticated',other,sql,sql.includes('$1')?[alice]:[])).rejects.toThrow(/permission denied/)
  await expect(rpc(db,other,'removeHouseholdMember',{memberId:bob,confirmed:true})).rejects.toThrow(/kunde inte hittas/)
})

it('stoppar borttagen medlem och push men bevarar fastställd historik',async()=>{
  const original=await read<Snapshot>(db,alice)
  for(const voter of [alice,bob]){
    for(const proposal of original.proposals.filter(p=>p.slot===0)) await rpc(db,voter,'vote',{start:original.start,day:proposal.day,proposal:proposal.id})
    await rpc(db,voter,'confirm',{start:original.start})
  }
  const finalized=await read<Snapshot>(db,alice,original.start)
  expect(finalized.results).toHaveLength(8)
  const device={endpoint:'https://fcm.googleapis.com/test-bob',keys:{p256dh:'A'.repeat(87),auth:'B'.repeat(22)}}
  const register=(actor:string)=>query(db,'authenticated',actor,'select public.mat_notification_settings(null,null,$1,null) value',[device])
  await register(bob)
  await expect(register(other)).rejects.toThrow(/redan registrerad/)
  const targets=(actor:string)=>query<unknown[]>(db,'service_role',null,"select coalesce(jsonb_agg(x),'[]') value from public.mat_notice_delivery_targets('test',$1,$2) x",[actor,device.endpoint])
  expect(await targets(other)).toEqual([])
  expect(await targets(bob)).toHaveLength(1)
  await rpc(db,alice,'removeHouseholdMember',{confirmed:true,memberId:bob})
  expect(await read(db,bob)).toBeNull()
  expect(await targets(bob)).toEqual([])
  await expect(claim(bob)).rejects.toThrow(/Anslut till ett hushåll/)
  await expect(rpc(db,bob,'preferences',{name:'Bob'})).rejects.toThrow(/Anslut till ett hushåll/)
  const retained=await read<Snapshot>(db,alice,original.start)
  expect(retained.meals).toEqual(finalized.meals)
  expect(retained.results).toEqual(finalized.results)
})

it('begränsar den totala kapaciteten till tio hushåll',async()=>{
  const invites=await Promise.all(Array.from({length:9},async(_,index)=>{
    const email='load'+index+'@example.test'
    const account=await newUser(db,email)
    return {account,token:(await invite(alice,email,'household')).token}
  }))
  const results=await Promise.allSettled(invites.map(({account,token},index)=>accept(account,token,'Hushåll '+index)))
  expect(results.filter(result=>result.status==='fulfilled')).toHaveLength(8)
  expect(results.find(result=>result.status==='rejected')).toMatchObject({reason:{message:expect.stringMatching(/tio hushåll/)}})
  expect((await db.query('select count(*)::int households from public.families')).rows).toEqual([{households:10}])
})
