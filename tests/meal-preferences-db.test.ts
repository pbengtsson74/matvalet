import { readFile } from 'node:fs/promises'
import { afterAll,beforeAll,expect,it } from 'vitest'
import { makeDb, newUser, query, read, rpc, type Db } from './db'
import { defaultMealPreferences, mealDate, ownerMealPreferences, type MealPlanLimits } from '../supabase/functions/_shared/catalog/meal-preferences.ts'
import { planningCatalog } from '../supabase/functions/_shared/catalog/planner.ts'
import { pilotRecipe } from '../supabase/functions/_shared/catalog/catalog.ts'
import { defaults, mondayOf, type Settings } from '../supabase/functions/_shared/domain.ts'
import type { Snapshot } from '../src/api'

let db:Db,admin:string,member:string,other:string
const monday=mondayOf(new Date().toISOString().slice(0,10))
const earlier=mealDate(monday,14), later=mealDate(monday,21)
const settings:Settings={...defaults,days:[0],options:2,exclude:['skaldjur','bönor']}
type Lease={lease:string;settings:Settings;mealLimits:MealPlanLimits;catalogHistory:{name:string}[]}

const claim=(start:string,replan:boolean|null=null)=>query<Lease>(db,'service_role',null,
  'select public.mat_claim_week_plan($1,true,true,$2,false,null,null,null,$3) value',[admin,start,replan])
const draft=(lease:Lease,categories:string[])=>query<boolean>(db,'service_role',null,
  "select public.mat_publish($1,'reserve',$2,$3) value",
  [lease.lease,lease.settings,JSON.stringify(categories.map((category,index)=>pilotRecipe(
    planningCatalog.filter(entry=>entry.recipe.category===category)[index],4)))])
const close=(start:string)=>rpc(db,admin,'close',{start,confirmed:true})

beforeAll(async()=>{
  db=await makeDb()
  admin=await newUser(db,'mat031-owner@example.test')
  member=await newUser(db,'mat031-member@example.test')
  other=await newUser(db,'mat031-other@example.test')
  await rpc(db,admin,'create',{name:'Ägare',family:'Första hushållet'})
  await rpc(db,member,'join',{name:'Medlem',token:(await rpc(db,admin,'invite')).token})
  await rpc(db,other,'create',{name:'Annan',family:'Andra hushållet'})
  for(const name of ['202612110008_household_access.sql','202612110009_meal_preferences.sql']) {
    await db.exec(await readFile(new URL('../supabase/staged/'+name,import.meta.url),'utf8'))
  }
})
afterAll(async()=>{await db?.close()})

it('sparar kompletta hushållspreferenser med administratörsbehörighet',async()=>{
  await expect(rpc(db,member,'mealPreferences',{preferences:ownerMealPreferences})).rejects.toThrow(/administratör/)
  await expect(rpc(db,admin,'mealPreferences',{preferences:{...ownerMealPreferences,Nöt:'unlimited'}})).rejects.toThrow(/giltig/)
  await rpc(db,admin,'mealPreferences',{preferences:ownerMealPreferences})
  expect((await read<Snapshot>(db,member)).mealPreferences).toEqual(ownerMealPreferences)
  expect((await read<Snapshot>(db,other)).mealPreferences).toEqual(defaultMealPreferences)
  await rpc(db,admin,'settings',{settings})
})

it('nekar spärrade kategorier och flera erbjudandedagar men tillåter flera alternativ samma dag',async()=>{
  const plan=await claim(earlier)
  expect(plan.mealLimits.preferences).toEqual(ownerMealPreferences)
  await expect(draft(plan,['Fisk','Kyckling'])).rejects.toThrow(/spärrad/)
  await expect(draft(plan,['Vegetariskt','Vegetariskt'])).resolves.toBe(true)
  const snapshot=await read<Snapshot>(db,admin,earlier)
  expect(snapshot.proposals).toHaveLength(2)
  expect(snapshot.status).toBe('open')
  await expect(db.query('insert into public.proposals(week,day,slot,recipe) select week,1,0,recipe from public.proposals where id=$1',
    [snapshot.proposals[0].id])).rejects.toThrow(/en dag/)
})

it('skyddar mot omvänd fastställelseordning och räknar bara aktuell middag efter omplanering',async()=>{
  const newer=await claim(later)
  await draft(newer,['Vegetariskt','Kyckling'])
  await close(later)
  expect((await read<Snapshot>(db,member,earlier)).proposals).toHaveLength(0)
  await expect(close(earlier)).rejects.toThrow(/frekvensgräns/)
  expect((await read<Snapshot>(db,admin,earlier)).status).toBe('open')
  const replan=await claim(later,false)
  expect(replan.catalogHistory.some(recipe=>recipe.name)).toBe(true)
  await draft(replan,['Kyckling','Vegetariskt'])
  await close(later)
  await expect(close(earlier)).resolves.toEqual({})
  const nowLater=await read<Snapshot>(db,admin,later)
  const replacement=nowLater.proposals.find(p=>p.recipe.category==='Vegetariskt')!
  await expect(rpc(db,admin,'replace',{start:later,proposal:replacement.id,day:0,confirmed:true})).rejects.toThrow(/frekvensgräns/)
  const previous=(await read<Snapshot>(db,admin,earlier)).meals
  await rpc(db,admin,'mealPreferences',{preferences:{...ownerMealPreferences,Vegetariskt:'never'}})
  expect((await read<Snapshot>(db,admin,earlier)).meals).toEqual(previous)
})
