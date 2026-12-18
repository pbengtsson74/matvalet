import { readdir,readFile } from 'node:fs/promises'
import { afterAll,beforeAll,expect,it } from 'vitest'
import { makeDb,newUser,query,read,rpc,type Db } from './db'
import { defaults } from '../supabase/functions/_shared/domain.ts'
import { nextPlanningWeek } from '../supabase/functions/_shared/schedule.ts'
import type { Snapshot } from '../src/api'
import { normalizeReceptApi } from '../supabase/functions/_shared/receptapi.ts'
import { planningCatalog } from '../supabase/functions/_shared/catalog/planner.ts'

let db:Db, owner:string
const dir=new URL('../supabase/staged/',import.meta.url)
beforeAll(async()=>{
  db=await makeDb()
  owner=await newUser(db,'receptapi-test@example.test')
  await rpc(db,owner,'create',{name:'Ägare',family:'Provhushåll'})
  for(const file of (await readdir(dir)).filter(n=>n.endsWith('.sql')&&n<'202612110016').sort()) await db.exec(await readFile(new URL(file,dir),'utf8'))
  await db.exec(await readFile(new URL('202612170019_receptapi_safeupdate.sql',dir),'utf8'))
},25000)
afterAll(async()=>{await db?.close()})
const service=<T>(sql:string,params:unknown[]=[])=>query<T>(db,'service_role',null,sql,params)

it('delar atomärt 90 planeringsanrop och 10 underhållsanrop per UTC-dag utan klientåtkomst',async()=>{
  await expect(query(db,'authenticated',owner,"select public.mat_receptapi_reserve('plan') value")).rejects.toThrow(/permission denied/)
  const allocation=(pool:string,max:number)=>service<number>(
    'select count(*) filter(where granted)::int value from (select public.mat_receptapi_reserve($1) granted from generate_series(1,$2)) attempts',[pool,max])
  expect(await allocation('plan',96)).toBe(90)
  expect(await allocation('maintenance',15)).toBe(10)
  expect(await allocation('plan',1)).toBe(0)
  const rows=(await db.query("select plan,maintenance,utc_day=(clock_timestamp() at time zone 'UTC')::date as utc from public.mat_receptapi_quota")).rows
  expect(rows).toEqual([{plan:90,maintenance:10,utc:true}])
  await db.exec("update public.mat_receptapi_quota set utc_day=utc_day-1")
  expect(await allocation('plan',1)).toBe(1)
})

it('skyddar mot borttagna recept och bevarar historiken som en sammanfattning',async()=>{
  expect(await service('select public.mat_receptapi_ready() value')).toBe(false)
  await service('select public.mat_receptapi_begin_maintenance() value')
  await service('select public.mat_receptapi_cleanup(array[]::text[],true,false) value')
  expect(await service('select public.mat_receptapi_ready() value')).toBe(true)
  const start=nextPlanningWeek()
  const settings={...defaults,days:[0],options:2,exclude:[]}
  await rpc(db,owner,'settings',{settings})
  const base=planningCatalog.find(entry=>entry.dishGroup==='kyckling-med-rostade-rotfrukter')!.recipe
  const slug='fixture-kyckling'
  const recipe=normalizeReceptApi({slug,title:base.name,description:'Exempel',servings:4,total_minutes:35,
    category:'huvudratt',text_status:'rewritten',source:{name:'Exempel',url:'https://example.test/recept'},tags:[],
    allergens:[],ingredients:[{amount:600,unit:'g',ingredient:{name_sv:'Kycklingfilé',category:'kott_chark',allergens:[]}},
      {amount:800,unit:'g',ingredient:{name_sv:'Potatis',category:'frukt_gront',allergens:[]}},
      {amount:null,unit:null,raw_text:'vitpeppar',ingredient:{name_sv:'Vitpeppar',category:'krydda',allergens:[]}}],
    steps:[{text:'Skär potatis.'},{text:'Tillaga kyckling och potatis.'}]},slug,new Date(Date.now()+86400000).toISOString())!
  expect(recipe).toBeDefined()
  await service('select public.mat_receptapi_cache_write($1,$2,6) value',['kyckling',JSON.stringify([recipe])])
  expect(await service('select public.mat_receptapi_cache_read($1) value',['kyckling'])).toEqual([recipe])
  const claim=await service<{lease:string;settings:unknown}>('select public.mat_claim_for_week($1,true,false,$2,false) value',[owner,start])
  const local={...planningCatalog.find(entry=>entry.recipe.category==='Vegetariskt')!.recipe,price:20}
  expect(await service('select public.mat_publish($1,$2,$3,$4) value',[claim.lease,'reserve',claim.settings,JSON.stringify([recipe,local])])).toBe(true)
  const live=await read<Snapshot>(db,owner,start)
  const offer=live.proposals.find(p=>p.recipe.external)!
  expect(offer.recipe.external?.source.name).toBe('Exempel')
  expect(offer.recipe.external?.seasonings).toEqual(['vitpeppar'])
  await rpc(db,owner,'preferences',{name:'Ägare',preferences:{avoid:['vitpeppar'],allergies:[],favorites:[]}})
  await expect(rpc(db,owner,'vote',{start,day:0,proposal:offer.id})).rejects.toThrow()
  await rpc(db,owner,'preferences',{name:'Ägare',preferences:{avoid:[],allergies:[],favorites:[]}})
  await rpc(db,owner,'vote',{start,day:0,proposal:offer.id})
  await rpc(db,owner,'preferences',{name:'Ägare',preferences:{avoid:['kyckling'],allergies:[],favorites:[]}})
  await expect(rpc(db,owner,'close',{start,confirmed:true})).rejects.toThrow(/uteslutningar/)
  await rpc(db,owner,'preferences',{name:'Ägare',preferences:{avoid:[],allergies:[],favorites:[]}})
  await rpc(db,owner,'close',{start,confirmed:true})
  const shopping=await read<Snapshot>(db,owner,start)
  expect(shopping.items.map(item=>item.name)).toEqual(expect.arrayContaining(['kycklingfilé','potatis']))
  expect(shopping.items.some(item=>item.name==='vitpeppar')).toBe(false)
  await db.query('select public.mat_archive_plan($1)',[live.weekId])
  const archive=(await db.query<{plan:unknown}>('select plan from public.mat_plan_archive where week=$1',[live.weekId])).rows[0].plan
  expect(JSON.stringify(archive)).toContain('externalUnavailable')
  expect(JSON.stringify(archive)).not.toContain(slug)
  expect(JSON.stringify(archive)).not.toContain('Skär potatis.')
  await service('select public.mat_receptapi_cleanup($1,false,false) value',[[slug]])
  expect(await service('select public.mat_receptapi_cache_read($1) value',['kyckling'])).toBeNull()
  const after=await read<Snapshot>(db,owner,start)
  expect(after.meals).toHaveLength(1)
  const summary=after.proposals.find(p=>p.id===offer.id)!.recipe
  expect(summary).toMatchObject({name:recipe.name,externalUnavailable:true,steps:[],ingredients:[]})
  expect(summary.external).toBeUndefined()
  expect((await db.query('select i.name from public.ingredients i join public.proposals p on p.recipe=i.recipe where p.id=$1',[offer.id])).rows).toHaveLength(0)
  expect(after.items).toHaveLength(0)
})

it('avslutar underhåll och kan återställa kontrollpunkten och rensa borttagningslistan',async()=>{
  await service('select public.mat_receptapi_cleanup(purge_all => true) value')
  expect(await service('select public.mat_receptapi_ready() value')).toBe(false)
  expect(await service('select public.mat_receptapi_begin_maintenance() value')).toBeTruthy()
  await service("select public.mat_receptapi_cleanup(removed => array['borttagen-ett','borttagen-tva'], complete => true) value")
  expect(await service('select public.mat_receptapi_ready() value')).toBe(true)
  expect((await db.query('select slug from public.mat_receptapi_removed order by slug')).rows).toEqual([
    {slug:'borttagen-ett'},{slug:'borttagen-tva'},
  ])
  await service('select public.mat_receptapi_cleanup(purge_all => true) value')
  expect(await service('select public.mat_receptapi_ready() value')).toBe(false)
  expect((await db.query('select checked_at,attempted_at from public.mat_receptapi_maintenance')).rows).toEqual([
    {checked_at:null,attempted_at:null},
  ])
  expect((await db.query('select slug from public.mat_receptapi_removed')).rows).toEqual([])
})
