import { readdir, readFile } from 'node:fs/promises'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { makeDb, newUser, query, rpc, type Db } from './db'

let db: Db, owner: string
const claim = (code: string | undefined, role = 'service_role') =>
  query<string | null>(db, role, null, 'select public.mat_claim_invitation_email($1) value', [code])
const invite = (email: string, kind: 'member' | 'household') => kind === 'member'
  ? rpc(db, owner, 'householdInvite', { email, kind })
  : rpc(db, owner, 'systemInvite', { email })
const accept = (user: string, token: string | undefined) =>
  rpc(db, user, 'acceptHouseholdInvite', { token, name: 'Ny användare', family: 'Andra hushållet' })

beforeAll(async () => {
  db = await makeDb()
  owner = await newUser(db, 'owner@example.test')
  await rpc(db, owner, 'create', { name: 'Ägare', family: 'Första hushållet' })
  const directory = new URL('../supabase/staged/', import.meta.url)
  for (const filename of (await readdir(directory)).filter(name => /^2026121100(?:08|09|10|11|12|13)_/.test(name)).sort())
    await db.exec(await readFile(new URL(filename, directory), 'utf8'))
  await db.query('insert into public.mat_system_administrator(user_id) values($1)', [owner])
}, 25000)
afterAll(async () => { await db?.close() })

it('members: pins the exact alias, rate limits requests, and requires the verified invited account', async () => {
  const email = 'test+member@example.test'
  const { token } = await invite(email, 'member')
  for (const role of ['anon', 'authenticated']) await expect(claim(token, role)).rejects.toThrow(/permission denied/)
  expect(await claim(token)).toBe(email)
  expect(await claim(token)).toBeNull()
  const wrongAccount = await newUser(db, 'test@example.test')
  const correctAccount = await newUser(db, email)
  await expect(accept(wrongAccount, token)).rejects.toThrow()
  await db.query('update auth.users set email_confirmed_at=null where id=$1', [correctAccount])
  await expect(accept(correctAccount, token)).rejects.toThrow()
  await db.query('update auth.users set email_confirmed_at=now() where id=$1', [correctAccount])
  await accept(correctAccount, token)
  expect(await claim(token)).toBeNull()
  await expect(accept(correctAccount, token)).rejects.toThrow()
})

it('new households: stops expired and revoked invitations before email is sent', async () => {
  const expired = await invite('test+expired@example.test', 'household')
  await db.query("update public.mat_household_invites set expires=now()-interval '1 minute' where id=$1", [expired.inviteId])
  expect(await claim(expired.token)).toBeNull()
  const revoked = await invite('test+revoked@example.test', 'household')
  await rpc(db, owner, 'systemRevoke', { inviteId: revoked.inviteId })
  expect(await claim(revoked.token)).toBeNull()
  const email = 'test+household@example.test'
  const valid = await invite(email, 'household')
  expect(await claim(valid.token)).toBe(email)
  await accept(await newUser(db, email), valid.token)
  expect(await claim(valid.token)).toBeNull()
})

it('rechecks household capacity when an already issued invitation requests its email', async () => {
  const valid = await invite('test+capacity@example.test', 'household')
  await db.exec("insert into public.families(name) select 'Kapacitet '||i from generate_series(1,8) i")
  expect(await claim(valid.token)).toBeNull()
})
