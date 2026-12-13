import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { readdir, readFile } from 'node:fs/promises'
import { fallback } from '../supabase/functions/_shared/recipes.ts'
import type { Preferences, Settings } from '../supabase/functions/_shared/domain.ts'

export async function makeDb(through?:string) {
  const db=new PGlite({extensions:{pgcrypto}})
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create schema extensions;
    create table auth.users(id uuid primary key default gen_random_uuid(),email text unique,email_confirmed_at timestamptz default now(), raw_app_meta_data jsonb not null default '{}');
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
    $$;
    grant usage on schema auth to anon,authenticated,service_role;
  `)
  await migrateDb(db,undefined,through)
  return db
}
export async function migrateDb(db:PGlite,after?:string,through?:string) {
  const migrations = new URL('../supabase/migrations/', import.meta.url)
  for (const migration of (await readdir(migrations)).filter(name => name.endsWith('.sql')).sort()) {
    if((!after||migration>after)&&(!through||migration<=through)) await db.exec(await readFile(new URL(migration, migrations), 'utf8'))
  }
}
export type Db = Awaited<ReturnType<typeof makeDb>>
export async function query<T>(db:Db,role:string,user:string|null,statement:string,params:unknown[]=[]) {
  if(!['anon','authenticated','service_role'].includes(role)) throw new Error('Invalid test role')
  return db.transaction(async tx=>{
    await tx.exec('set local role '+role)
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[user??''])
    return (await tx.query<{value:T}>(statement,params)).rows[0]?.value
  })
}
export async function newUser(db:Db,email:string) {
  return (await db.query<{id:string}>('insert into auth.users(email) values($1) returning id',[email])).rows[0].id
}
export const rpc = (db:Db,user:string|null,action:string,data:unknown={}) =>
  query<{token?:string;inviteId?:string}>(db,user?'authenticated':'anon',user,'select public.mat_command($1,$2) value',[action,data])
export const read = <T>(db:Db,user:string|null,start?:string) =>
  query<T>(db,user?'authenticated':'anon',user,'select public.mat_snapshot($1) value',[start??null])
export interface Claim {lease:string;start:string;settings:Settings;prefs:Preferences[];history:string[];useAI:boolean}
export const claim = (db:Db,user:string,manual=false,ai=false) =>
  query<Claim|null>(db,'service_role',null,'select public.mat_claim($1,$2,$3) value',[user,manual,ai])
export function publish(db:Db,c:Claim) {
  return query<boolean>(db,'service_role',null,'select public.mat_publish($1,$2,$3,$4) value',
    [c.lease,'reserve',c.settings,JSON.stringify(fallback(c.settings,c.prefs,c.history,c.start))])
}
