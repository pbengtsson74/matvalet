import { readFile,readdir } from 'node:fs/promises'
import { expect,it,beforeAll,afterAll } from 'vitest'
import { claim,makeDb,newUser,publish,query,read,rpc,type Db } from './db'
import type { Snapshot } from '../src/api'
import type { SystemOverview } from '../src/households-preview'

let db:Db, system:string, owner:string, guest:string, other:string
let ownHousehold:string, household:string, saved:Snapshot, pending:string|undefined
const device={endpoint:'https://fcm.googleapis.com/lifecycle-test',keys:{p256dh:'A'.repeat(87),auth:'B'.repeat(22)}}
const manage=(action:string,data:Record<string,unknown>={})=>rpc(db,system,action,{householdId:household,confirmed:true,...data})
const overview=()=>query<{system:SystemOverview}>(db,'authenticated',system,"select public.mat_command('systemOverview','{}') value")
const allowed=()=>query<boolean>(db,'service_role',null,'select public.mat_notice_delivery_allowed($1,$2,$3) value',[guest,household,device])
const active=()=>query<boolean>(db,'service_role',null,'select public.mat_active_actor($1) value',[guest])

beforeAll(async()=>{
  db=await makeDb()
  system=await newUser(db,'system-lifecycle@example.test')
  owner=await newUser(db,'owner-lifecycle@example.test')
  guest=await newUser(db,'guest-lifecycle@example.test')
  other=await newUser(db,'not-joined@example.test')
  await rpc(db,system,'create',{name:'Ägare',family:'Skyddat hushåll'})
  await rpc(db,owner,'create',{name:'Familjens ägare',family:'Hushåll att hantera'})
  ownHousehold=(await db.query<{family:string}>('select family from public.members where user_id=$1',[system])).rows[0].family
  household=(await db.query<{family:string}>('select family from public.members where user_id=$1',[owner])).rows[0].family
  const path=new URL('../supabase/staged/',import.meta.url)
  for(const name of (await readdir(path)).filter(name=>name.endsWith('.sql')&&name<'202612110016'&&!name.startsWith('202612110014_')).sort()) await db.exec(await readFile(new URL(name,path),'utf8'))
  await db.query('insert into public.mat_system_administrator(user_id) values($1)',[system])
  const invitation=await rpc(db,owner,'householdInvite',{email:'guest-lifecycle@example.test',kind:'member'})
  pending=(await rpc(db,owner,'householdInvite',{email:'not-joined@example.test',kind:'member'})).token
  await rpc(db,guest,'acceptHouseholdInvite',{token:invitation.token,name:'Vanlig medlem'})
  const lease=await claim(db,owner,true)
  await publish(db,lease!)
  const open=await read<Snapshot>(db,owner)
  await rpc(db,guest,'vote',{start:open.start,day:0,proposal:open.proposals[0].id})
  await rpc(db,owner,'close',{start:open.start,confirmed:true})
  saved=await read<Snapshot>(db,owner,open.start)
  await query(db,'authenticated',guest,'select public.mat_notification_settings(null,null,$1,null) value',[device])
},25000)
afterAll(async()=>{await db?.close()})

it('uppgraderar befintlig historik, medlemskap och pushinställningar utan dataskrivningar',async()=>{
  const counts=()=>db.query('select (select count(*) from auth.users) as accounts, (select count(*) from public.mat_household_invites) as invitations, (select count(*) from public.generation_log) as generations')
  await db.exec("insert into public.families(name) select 'Övergång '||i from generate_series(1,3) i")
  const before=await counts()
  await db.exec(await readFile(new URL('../supabase/staged/202612110014_dev001.sql',import.meta.url),'utf8'))
  expect((await counts()).rows).toEqual(before.rows)
  expect(await read<Snapshot>(db,owner,saved.start)).toEqual(saved)
  expect(await allowed()).toBe(true)
  expect((await overview()).system.households.filter(home=>home.active)).toHaveLength(5)
  await expect(rpc(db,system,'systemInvite',{email:'over-limit@example.test'})).rejects.toThrow(/fyra hushåll/)
  expect(await query(db,'service_role',null,'select count(*)::int value from public.mat_schedule_targets()')).toBe(0)
  expect(await query(db,'service_role',null,'select public.mat_claim_for_week($1,false,false,null,true) value',[owner])).toBeNull()
  expect(await claim(db,owner,false)).toBeNull()
  expect((await counts()).rows).toEqual(before.rows)
  await db.exec("delete from public.families where name like 'Övergång %'")
})

it('avgränsar administrationen till identitet, roller och medlemsstatus',async()=>{
  for(const action of ['systemDeactivate','systemReactivate','systemDelete','systemRemoveMember']) {
    await expect(rpc(db,owner,action,{householdId:household,actor:system,confirmed:true})).rejects.toThrow(/systemadministratören/)
  }
  expect((await overview()).system.households.find(row=>row.id===household)?.people).toEqual([
    {id:owner,role:'admin',name:'Familjens ägare'},
    {id:guest,role:'member',name:'Vanlig medlem'},
  ])
  expect((await read<Snapshot>(db,system,saved.start)).meals).toEqual([])
  await expect(manage('systemDeactivate',{householdId:ownHousehold})).rejects.toThrow(/skyddat/)
  await expect(manage('systemDelete',{confirmation:'Hushåll att hantera'})).rejects.toThrow(/Inaktivera/)
  await expect(manage('systemRemoveMember',{memberId:owner})).rejects.toThrow(/vanlig medlem/)
  expect(await allowed()).toBe(true)
})

it('inaktiverar hushållet, stoppar åtkomst och återställer historiken utan att återöppna inbjudningar',async()=>{
  const results=await Promise.allSettled([manage('systemDeactivate'),manage('systemDeactivate')])
  expect(results.filter(result=>result.status==='fulfilled')).toHaveLength(1)
  expect((await overview()).system.activeMembers).toBe(1)
  expect(await read(db,guest)).toBeNull()
  expect(await active()).toBe(false)
  expect(await allowed()).toBe(false)
  await expect(rpc(db,owner,'settings',{settings:saved.settings})).rejects.toThrow()
  await expect(claim(db,owner,true)).rejects.toThrow()
  await expect(rpc(db,other,'acceptHouseholdInvite',{token:pending,name:'Utanför'})).rejects.toThrow(/inte längre aktiv/)
  await manage('systemReactivate')
  expect(await allowed()).toBe(true)
  expect((await read<Snapshot>(db,guest,saved.start)).meals).toEqual(saved.meals)
  await expect(rpc(db,other,'acceptHouseholdInvite',{token:pending,name:'Utanför'})).rejects.toThrow(/inte längre aktiv/)
})

it('bevarar färdig historik när en medlem tas bort och tillåter en ersättare',async()=>{
  await manage('systemRemoveMember',{memberId:guest})
  expect(await read(db,guest)).toBeNull()
  expect(await allowed()).toBe(false)
  expect((await read<Snapshot>(db,owner,saved.start)).meals).toEqual(saved.meals)
  const invite=await rpc(db,owner,'householdInvite',{email:'not-joined@example.test',kind:'member'})
  await rpc(db,other,'acceptHouseholdInvite',{token:invite.token,name:'Ersättare'})
  expect((await read<Snapshot>(db,other,saved.start)).members).toHaveLength(2)
  expect((await db.query('select user_id from public.votes where user_id=$1',[guest])).rows).toHaveLength(1)
})

it('frigör aktiv kapacitet, skyddar lagringstaket och raderar bara det namngivna hushållet',async()=>{
  await manage('systemDeactivate')
  // Fill the active and stored limits without creating client data.
  await db.exec("insert into public.families(name) select 'Extra '||i from generate_series(1,3) i")
  await expect(manage('systemReactivate')).rejects.toThrow(/fyra aktiva/)
  await db.exec("update public.families set inactive_at=now() where name='Extra 1'")
  await db.exec("insert into public.families(name,inactive_at) select 'Vilande '||i,now() from generate_series(1,10) i")
  await expect(rpc(db,system,'systemInvite',{email:'new-limit@example.test'})).rejects.toThrow(/lagringsgränsen/)
  await expect(manage('systemDelete',{confirmation:'fel namn'})).rejects.toThrow(/exakta namn/)
  await manage('systemDelete',{confirmation:'Hushåll att hantera'})
  expect((await overview()).system.households.some(home=>home.id===household)).toBe(false)
  expect(await read(db,owner)).toBeNull()
  expect((await db.query('select id from auth.users where id in ($1,$2,$3)',[owner,guest,other])).rows).toHaveLength(3)
  expect((await db.query('select id from public.weeks where id=$1',[saved.weekId])).rows).toHaveLength(0)
  expect((await read<Snapshot>(db,system)).householdId).toBe(ownHousehold)
  await expect(rpc(db,system,'systemInvite',{email:'new-limit@example.test'})).resolves.toHaveProperty('token')
  const audit=(await db.query<{action:string;actor:string;target_id:string}>('select action,actor,target_id from public.mat_admin_audit order by id')).rows
  expect(audit.filter(row=>row.action==='systemDelete')).toEqual([{action:'systemDelete',actor:system,target_id:household}])
  await expect(query(db,'authenticated',system,'select actor value from public.mat_admin_audit')).rejects.toThrow(/permission denied/)
})
