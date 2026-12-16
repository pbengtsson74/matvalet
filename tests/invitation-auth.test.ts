import { readdir, readFile } from 'node:fs/promises'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { makeDb, newUser, query, rpc, type Db } from './db'

let db: Db, owner: string
const inspect = (code: string | undefined, role = 'service_role') =>
  query<{email:string;kind:string} | null>(db, role, null, 'select public.mat_invitation_registration($1) value', [code])
const invite = (email: string, kind: 'member' | 'household') => kind === 'member'
  ? rpc(db, owner, 'householdInvite', { email, kind })
  : rpc(db, owner, 'systemInvite', { email })
const enroll = (email: string, token: string | undefined, family = 'Andra hushållet') => db.transaction(async tx => {
  const { rows } = await tx.query<{id:string}>('insert into auth.users(email,email_confirmed_at) values($1,null) returning id', [email])
  const id = rows[0].id
  // GoTrue creates the row, writes privileged metadata, and confirms it in one transaction.
  await tx.query('update auth.users set raw_app_meta_data=$2 where id=$1', [id,{matvalet_enrollment:{token,name:'Ny användare',family}}])
  await tx.query('update auth.users set email_confirmed_at=now() where id=$1',[id])
  return id
})

beforeAll(async () => {
  db = await makeDb()
  owner = await newUser(db, 'owner@example.test')
  await rpc(db, owner, 'create', { name: 'Ägare', family: 'Första hushållet' })
  const directory = new URL('../supabase/staged/', import.meta.url)
  for (const filename of (await readdir(directory)).filter(name => /^2026121100(?:08|09|10|11|12|13|14)_/.test(name)).sort())
    await db.exec(await readFile(new URL(filename, directory), 'utf8'))
  await db.query('insert into public.mat_system_administrator(user_id) values($1)', [owner])
}, 25000)
afterAll(async () => { await db?.close() })

it('atomically enrolls the exact alias as a member and removes registration metadata', async () => {
  const email = 'test+member@example.test'
  const { token } = await invite(email, 'member')
  for (const role of ['anon', 'authenticated']) await expect(inspect(token, role)).rejects.toThrow(/permission denied/)
  expect(await inspect(token)).toMatchObject({email,kind:'member'})
  await expect(enroll('test@example.test', token)).rejects.toThrow()
  expect((await db.query("select id from auth.users where email='test@example.test'")).rows).toHaveLength(0)
  const id = await enroll(email, token)
  expect((await db.query('select m.seat,u.raw_app_meta_data from public.members m join auth.users u on u.id=m.user_id where u.id=$1',[id])).rows)
    .toEqual([{seat:1,raw_app_meta_data:{}}])
  expect(await inspect(token)).toBeNull()
})

it('rejects existing accounts and invalid invites without persisting an Auth row', async () => {
  const email = 'test+household@example.test'
  const {token} = await invite(email, 'household')
  const existing = await newUser(db,email)
  await expect(enroll(email,token)).rejects.toThrow()
  expect(await inspect(token)).toMatchObject({email,kind:'household'})
  await rpc(db,existing,'acceptHouseholdInvite',{token,name:'Befintlig',family:'Befintligt konto'})
  const expired=await invite('test+expired@example.test','household')
  await db.query("update public.mat_household_invites set expires=now()-interval '1 minute' where id=$1",[expired.inviteId])
  expect(await inspect(expired.token)).toBeNull()
  const revoked=await invite('test+revoked@example.test','household')
  await rpc(db, owner, 'systemRevoke', {inviteId:revoked.inviteId})
  expect(await inspect(revoked.token)).toBeNull()
  await expect(enroll('test+revoked@example.test',revoked.token)).rejects.toThrow()
  expect((await db.query("select id from auth.users where email='test+revoked@example.test'")).rows).toHaveLength(0)
})

it('allows retry after rollback and gives a new household its own administrator', async () => {
  const email='test+newhome@example.test'
  const {token}=await invite(email,'household')
  await expect(enroll(email,token,'')).rejects.toThrow()
  expect((await db.query('select id from auth.users where email=$1',[email])).rows).toHaveLength(0)
  expect(await inspect(token)).toMatchObject({email,kind:'household'})
  const id=await enroll(email,token,'Nytt hushåll')
  expect((await db.query('select m.seat,f.name from public.members m join public.families f on f.id=m.family where m.user_id=$1',[id])).rows).toEqual([{seat:0,name:'Nytt hushåll'}])
  expect(await inspect(token)).toBeNull()
})

it('blocks redemption at capacity and admits the same invitation after capacity is freed', async () => {
  const email='test+capacity@example.test'
  const {token}=await invite(email,'household')
  const extra=(await db.query<{id:string}>("insert into public.families(name) values ('Fjärde hushållet') returning id")).rows[0].id
  await expect(invite('test+beyond@example.test','household')).rejects.toThrow(/fyra hushåll/)
  await expect(enroll(email,token)).rejects.toThrow(/fyra hushåll/)
  expect((await db.query('select id from auth.users where email=$1',[email])).rows).toHaveLength(0)
  expect(await inspect(token)).toMatchObject({email})
  await db.query('update public.families set inactive_at=now() where id=$1',[extra])
  await expect(enroll(email,token)).resolves.toEqual(expect.any(String))
  expect(await inspect(token)).toBeNull()
})
