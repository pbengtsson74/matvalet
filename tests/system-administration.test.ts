import { readFile } from 'node:fs/promises'
import { afterAll,beforeAll,expect,it } from 'vitest'
import { claim,makeDb,newUser,publish,query,read,rpc,type Db } from './db'
import type { Snapshot } from '../src/api'
import type { SystemOverview } from '../src/households-preview'

let db:Db, system:string, owner:string, guest:string, firstInvite:string|undefined
let saved:Snapshot
const makeInvite=(email:string)=>rpc(db,system,'systemInvite',{email})
const redeem=(user:string,token?:string)=>rpc(db,user,'acceptHouseholdInvite',{token,name:'Testperson',family:'Separat testhushåll'})
const overview=(user:string,data:unknown={})=>query<{system:SystemOverview}>(db,'authenticated',user,'select public.mat_command($1,$2) value',['systemOverview',data])
const candidate=async(name:string)=>db.exec(await readFile(new URL('../supabase/staged/'+name,import.meta.url),'utf8'))

beforeAll(async()=>{
  db=await makeDb()
  system=await newUser(db,'system@example.test')
  owner=await newUser(db,'owner@example.test')
  guest=await newUser(db,'guest-system@example.test')
  await rpc(db,system,'create',{name:'Systemägaren',family:'Systemägarens hushåll'})
  await rpc(db,owner,'create',{name:'Hushållsägaren',family:'Självständigt hushåll'})
  await candidate('202612110008_household_access.sql')
  await candidate('202612110009_meal_preferences.sql')
  const old=await rpc(db,owner,'householdInvite',{kind:'household',email:'legacy-owner@example.test'})
  firstInvite=old.token
  const lease=await claim(db,owner,true)
  await publish(db,lease!)
  const open=await read<Snapshot>(db,owner)
  await rpc(db,owner,'vote',{start:open.start,day:0,proposal:open.proposals[0].id})
  await rpc(db,owner,'close',{start:open.start,confirmed:true})
  saved=await read<Snapshot>(db,owner,open.start)
  await candidate('202612110010_system_administration.sql')
},25000)
afterAll(async()=>{await db?.close()})

it('kräver en privat, verifierad singleton och bevarar befintliga hushållsdata',async()=>{
  await expect(overview(system)).rejects.toThrow(/systemadministratören/)
  await expect(query(db,'authenticated',system,'insert into public.mat_system_administrator(user_id) values($1) returning user_id value',[system])).rejects.toThrow(/permission denied/)
  await expect(query(db,'service_role',null,'insert into public.mat_system_administrator(user_id) values($1) returning user_id value',[system])).rejects.toThrow(/permission denied/)
  await db.query('insert into public.mat_system_administrator(user_id) values($1)',[system])
  await expect(db.query('insert into public.mat_system_administrator(user_id) values($1)',[owner])).rejects.toThrow(/duplicate/)
  expect((await read<Snapshot>(db,system)).systemAdmin).toBe(true)
  expect((await read<Snapshot>(db,owner)).systemAdmin).toBe(false)
  const after=await read<Snapshot>(db,owner,saved.start)
  expect(after.meals).toEqual(saved.meals)
  expect(after.items).toEqual(saved.items)
  expect(after.votes).toEqual(saved.votes)
  await db.query('update auth.users set email_confirmed_at=null where id=$1',[system])
  await expect(overview(system)).rejects.toThrow(/systemadministratören/)
  await db.query('update auth.users set email_confirmed_at=now() where id=$1',[system])
})

it('begränsar översikten till hushållsnamn, antal och globala inbjudningsstatusar',async()=>{
  const existing=await newUser(db,'legacy-owner@example.test')
  await expect(redeem(existing,firstInvite)).rejects.toThrow(/inte längre aktiv/)
  const forged={actor:system,user_id:system,systemAdmin:true,family:(await read<Snapshot>(db,owner)).householdId}
  await expect(overview(owner,forged)).rejects.toThrow(/systemadministratören/)
  await expect(rpc(db,owner,'systemInvite',{...forged,email:'obehorig@example.test'})).rejects.toThrow(/systemadministratören/)
  await expect(rpc(db,owner,'householdInvite',{kind:'household',email:'obehorig@example.test'})).rejects.toThrow(/Systemadministration/)
  const view=(await overview(system)).system
  expect(view.activeMembers).toBe(2)
  expect(view.households).toHaveLength(2)
  expect(Object.keys(view.households[0]).sort()).toEqual(['id','members','name'])
  expect(view.invitations).toHaveLength(1)
  expect(view.invitations[0]).toMatchObject({email:'legacy-owner@example.test',status:'revoked'})
  const isolated=await read<Snapshot>(db,system,saved.start)
  expect(isolated.meals).toEqual([])
  expect(isolated.items).toEqual([])
  expect(isolated.votes).toEqual({})
  await expect(query(db,'authenticated',system,'select preferences value from public.members')).rejects.toThrow(/permission denied/)
  await expect(query(db,'authenticated',system,'select vote.proposal value from public.votes vote')).rejects.toThrow(/permission denied/)
  const pending=await makeInvite('new-house@example.test')
  await expect(rpc(db,owner,'systemRevoke',{...forged,inviteId:pending.inviteId})).rejects.toThrow(/systemadministratören/)
  await expect(rpc(db,owner,'revokeHouseholdInvite',{inviteId:pending.inviteId})).rejects.toThrow(/inte längre aktiv/)
  expect((await overview(system)).system.invitations[0]).toMatchObject({status:'pending'})
  await rpc(db,system,'systemRevoke',{inviteId:pending.inviteId})
  expect((await overview(system)).system.invitations[0]).toMatchObject({status:'revoked'})
  const expired=await makeInvite('expired@example.test')
  await db.query("update public.mat_household_invites set expires=now()-interval '1 second' where id=$1",[expired.inviteId])
  expect((await overview(system)).system.invitations.find(invite=>invite.id===expired.inviteId)?.status).toBe('expired')
})

it('behåller medlemsinbjudningar och tillåter högst två aktiva per hushåll',async()=>{
  const extra=await newUser(db,'third-member-system@example.test')
  const one=await rpc(db,owner,'householdInvite',{kind:'member',email:'guest-system@example.test'})
  const two=await rpc(db,owner,'householdInvite',{kind:'member',email:'third-member-system@example.test'})
  await redeem(guest,one.token)
  await expect(redeem(extra,two.token)).rejects.toThrow(/redan två medlemmar/)
  await expect(rpc(db,owner,'householdInvite',{kind:'member',email:'another@example.test'})).rejects.toThrow(/redan två medlemmar/)
  expect((await read<Snapshot>(db,guest)).householdId).toBe((await read<Snapshot>(db,owner)).householdId)
  expect((await overview(system)).system.activeMembers).toBe(3)
})

it('begränsar samtidiga inlösen till tio hushåll och sammanlagt tjugo aktiva',async()=>{
  const pending=await Promise.all(Array.from({length:9},async(_,index)=>{
    const email='limit'+index+'@example.test'
    return {account:await newUser(db,email),invite:await makeInvite(email)}
  }))
  const results=await Promise.allSettled(pending.map(({account,invite})=>redeem(account,invite.token)))
  const accepted=pending.filter((_,index)=>results[index].status==='fulfilled')
  expect(accepted).toHaveLength(8)
  const refused=results.find(result=>result.status==='rejected')
  expect(refused).toMatchObject({reason:{message:expect.stringMatching(/tio hushåll/)}})
  await expect(makeInvite('limit-extra@example.test')).rejects.toThrow(/tio hushåll/)
  for(const [index,account] of [system,...accepted.map(entry=>entry.account)].entries()){
    const email='plus'+index+'@example.test'
    const person=await newUser(db,email)
    const invite=await rpc(db,account,'householdInvite',{email,kind:'member'})
    await redeem(person,invite.token)
  }
  expect((await overview(system)).system).toMatchObject({households:expect.any(Array),activeMembers:20})
  expect((await overview(system)).system.households).toHaveLength(10)
  expect((await overview(system)).system.households.every(home=>home.members===2)).toBe(true)
  expect((await overview(system)).system.invitations.filter(invite=>invite.status==='accepted')).toHaveLength(8)
})
