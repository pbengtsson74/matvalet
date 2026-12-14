import { readFile,readdir } from 'node:fs/promises'
import { afterAll,beforeAll,expect,it } from 'vitest'
import { makeDb,newUser,query,read,rpc,type Claim,type Db } from './db'
import { classifyRestrictions,pilotRecipe,restrictionMatches,type CatalogEntry } from '../supabase/functions/_shared/catalog/catalog.ts'
import { eligibleRecipes,planningCatalog,planRecipes } from '../supabase/functions/_shared/catalog/planner.ts'
import { defaults,mondayOf,type Recipe } from '../supabase/functions/_shared/domain.ts'
import { mealDate,type MealPlanLimits } from '../supabase/functions/_shared/catalog/meal-preferences.ts'
import type { Snapshot } from '../src/api'

let db:Db,admin:string,member:string
const current=mondayOf(new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Stockholm'}).format(new Date()))
const start=mealDate(current,14)
type CatalogClaim=Claim&{mealLimits:MealPlanLimits;catalogKept?:Snapshot['proposals']}
const coded=(entry:CatalogEntry):Recipe=>({...pilotRecipe(entry,4),catalogId:entry.id,catalogVersion:entry.version})
const settings={...defaults,days:[0],options:2,exclude:['fisk','skaldjur']}
const blocked=planningCatalog.find(entry=>entry.recipe.name==='Korvstroganoff med ris')!
const safe=planningCatalog.find(entry=>entry.recipe.name==='Kycklingplåt med rostad potatis')!
const published=(claim:CatalogClaim,recipes:Recipe[])=>query<boolean>(db,'service_role',null,
  "select public.mat_publish($1,'reserve',$2,$3) value",[claim.lease,claim.settings,JSON.stringify(recipes)])

beforeAll(async()=>{
  db=await makeDb()
  admin=await newUser(db,'bug003-admin@example.test')
  member=await newUser(db,'bug003-member@example.test')
  await rpc(db,admin,'create',{name:'Ägare',family:'BUG-003'})
  await rpc(db,member,'join',{name:'Medlem',token:(await rpc(db,admin,'invite')).token})
  const staged=new URL('../supabase/staged/',import.meta.url)
  for(const name of (await readdir(staged)).filter(file=>file.endsWith('.sql')&&file<'202612110016').sort()) {
    await db.exec(await readFile(new URL(name,staged),'utf8'))
  }
})
afterAll(async()=>{await db?.close()})

it('har samma beslut för alla 200 rättgrupper och varje strikt profil',async()=>{
  const profiles=[
    [],defaults.exclude,['bönor'],['baljväxter'],['bönor','mjölk','gluten'],['mjölkprotein','intolerans mot gluten','jordnöt'],
    ['ALLERGI MOT  SOJA'],['sesam','selleri','svaveldioxid'],['vitlöksklyfta','gul lök','tomatkross'],['crème fraîche','morot','nötter'],
  ]
  expect(new Set(planningCatalog.map(entry=>entry.dishGroup)).size).toBe(200)
  const expected=planningCatalog.flatMap(entry=>profiles.map(limits=>({
    recipe:coded(entry),limits,blocked:restrictionMatches(entry,limits).length>0,
  })))
  const comparison=await db.query<{matches:boolean}>(`
    select bool_and(blocked=public.mat_catalog_recipe_blocked(recipe,limits)) matches
    from jsonb_to_recordset($1::jsonb) rows(recipe jsonb,limits text[],blocked boolean)
  `,[JSON.stringify(expected)])
  expect(comparison.rows[0].matches).toBe(true)
  expect(restrictionMatches(blocked,['bönor'])).toEqual(['bönor'])
  expect(restrictionMatches(blocked,[])).toEqual([])
  const lentils=planningCatalog.find(entry=>classifyRestrictions(entry.recipe).keys.includes('baljväxter')
    &&!classifyRestrictions(entry.recipe).keys.includes('bönor'))!
  expect(restrictionMatches(lentils,['bönor'])).toEqual([])
  expect(restrictionMatches(lentils,['baljväxter'])).toEqual(['baljväxter'])
  expect(eligibleRecipes(planningCatalog,defaults,[]).length).toBeGreaterThan(100)
  const unknown={...safe,recipe:{...safe.recipe,ingredients:[{...safe.recipe.ingredients[0],name:'ogranskad råvara'}]}}
  expect(restrictionMatches(unknown,['gluten'])).toEqual(['gluten'])
  const unknownIdentity=await db.query<{blocked:boolean}>("select public.mat_catalog_recipe_blocked($1,array['gluten']) blocked",
    [JSON.stringify({...coded(safe),catalogVersion:999})])
  expect(unknownIdentity.rows[0].blocked).toBe(true)
})

it('använder aktuella begränsningar vid receptbyte, omplanering och fastställande',async()=>{
  await rpc(db,admin,'settings',{settings})
  const lease=await query<CatalogClaim>(db,'service_role',null,
    'select public.mat_claim_for_week($1,true,false,$2,false) value',[admin,start])
  await expect(published(lease,[coded(blocked),coded(safe)])).resolves.toBe(true)
  await rpc(db,admin,'settings',{settings:{...settings,exclude:defaults.exclude}})
  const visible=await read<Snapshot>(db,admin,start)
  expect(visible.proposals.map(p=>p.recipe.catalogId)).toEqual([safe.id])
  const swap=await query<CatalogClaim>(db,'service_role',null,
    'select public.mat_claim_recipes($1,true,false,$2,false,0,0,null) value',[admin,start])
  expect(swap.settings.exclude).toContain('bönor')
  await expect(published(swap,[coded(blocked)])).rejects.toThrow(/allergier eller uteslutningar/)
  const replacement=planRecipes({settings:swap.settings,preferences:swap.prefs,history:new Set(),favorites:new Set(),
    slots:[{day:0,slot:0}],kept:swap.catalogKept,limits:swap.mealLimits})[0].recipe
  await expect(published(swap,[replacement])).resolves.toBe(true)
  const draft=await read<Snapshot>(db,admin,start)
  const winning=draft.proposals.find(p=>p.recipe.catalogId===safe.id)!
  await rpc(db,admin,'vote',{start,day:0,proposal:winning.id})
  await rpc(db,member,'vote',{start,day:0,proposal:winning.id})
  await expect(query(db,'service_role',null,
    'select public.mat_claim_recipes($1,true,false,$2,false,0,0,null) value',[admin,start])).rejects.toThrow(/låsta/)
  await rpc(db,member,'preferences',{name:'Medlem',preferences:{avoid:['kyckling'],allergies:[],favorites:[]}})
  await rpc(db,admin,'confirm',{start})
  await expect(rpc(db,member,'confirm',{start})).rejects.toThrow(/allergier eller uteslutningar/)
  expect((await read<Snapshot>(db,admin,start)).meals).toEqual([])
  await rpc(db,member,'preferences',{name:'Medlem',preferences:{avoid:[],allergies:[],favorites:[]}})
  await rpc(db,member,'confirm',{start})
  expect((await read<Snapshot>(db,admin,start)).status).toBe('ready')
  const replan=await query<CatalogClaim>(db,'service_role',null,
    'select public.mat_claim_week_plan($1,true,false,$2,false,null,null,null,true) value',[admin,start])
  await expect(published(replan,[coded(blocked),coded(safe)])).rejects.toThrow(/allergier eller uteslutningar/)
})

it('blockerar ett schemalagt anspråk vid rätt tid och tillämpar spärrarna vid manuell generering',async()=>{
  const next=mealDate(current,7)
  await db.query(`insert into public.mat_schedule(family,config)
    select family,jsonb_set(public.mat_default_schedule(),'{generate}',jsonb_build_object(
      'enabled',true,'day',extract(isodow from now() at time zone 'Europe/Stockholm')::int-1,
      'time',to_char(now() at time zone 'Europe/Stockholm','HH24:MI')))
    from public.members where user_id=$1`,[admin])
  expect(await query(db,'service_role',null,
    'select public.mat_claim_for_week($1,false,false,$2,true) value',[admin,next])).toBeNull()
  const manual=await query<CatalogClaim>(db,'service_role',null,
    'select public.mat_claim_for_week($1,true,false,$2,false) value',[admin,next])
  expect(manual.settings.exclude).toContain('bönor')
  await expect(published(manual,[coded(blocked),coded(safe)])).rejects.toThrow(/allergier eller uteslutningar/)
})
