import { expect,it } from 'vitest'
import { acceptsOffers, assertMeals, defaultMealPreferences, mealDate, ownerMealPreferences, type DatedMeal, type MealPlanLimits } from '../supabase/functions/_shared/catalog/meal-preferences.ts'
import { eligibleRecipes, planRecipes, planningCatalog, RecipeSelectionError } from '../supabase/functions/_shared/catalog/planner.ts'
import { defaults, emptyPreferences, type Settings } from '../supabase/functions/_shared/domain.ts'

const history=new Set<string>()
const noFavorites=new Set<string>()
const limited=(start:string,finalized:DatedMeal[]=[],preferences=ownerMealPreferences)=>({start,preferences,finalized})
const offer=(day:number,category:string)=>({day,recipe:{category}})
const veggie=(day:number)=>offer(day,'Vegetariskt')

it('räknar rullande intervall åt båda håll över veckor, månad och år',()=>{
  const past={date:'2026-12-28',category:'Vegetariskt'}
  expect(acceptsOffers(limited('2027-01-04',[past]),[veggie(6)])).toBe(false)
  expect(acceptsOffers(limited('2027-01-11',[past]),[veggie(0)])).toBe(true)
  expect(()=>assertMeals(limited('2026-12-28',[{date:'2027-01-04',category:'Vegetariskt'}]),[veggie(2)])).toThrow(/frekvens|matpreferenser/)
  expect(acceptsOffers(limited('2026-12-28'),[veggie(0),veggie(0),veggie(1)])).toBe(false)
  expect(acceptsOffers(limited('2026-12-28'),[veggie(0),veggie(0)])).toBe(true)
  for(const [key,days] of [['weekly',7],['fortnightly',14],['monthly',30]] as const){
    const prefs={...ownerMealPreferences,Vegetariskt:key}
    const limit=limited('2026-12-20',[{date:'2026-12-20',category:'Vegetariskt'}],prefs)
    expect(acceptsOffers(limit,[veggie(days-1)])).toBe(false)
    expect(acceptsOffers(limit,[veggie(days)])).toBe(true)
  }
})

it('filtrerar favoriter och allergier och erbjuder en begränsad rätt på högst en aktiv dag',()=>{
  const vegetarian=planningCatalog.find(entry=>entry.recipe.category==='Vegetariskt')!
  const fish=planningCatalog.find(entry=>entry.recipe.category==='Fisk')!
  const slots=[{day:0,slot:0},{day:2,slot:0},{day:4,slot:0}]
  const minimal:MealPlanLimits['preferences']={...ownerMealPreferences,Kyckling:'never',Nöt:'never',Fläsk:'never'}
  expect(()=>planRecipes({settings:{...defaults,exclude:[]},preferences:[emptyPreferences],history,
    favorites:new Set([vegetarian.dishGroup,fish.dishGroup]),limits:limited('2027-01-04',[],minimal),slots})).toThrow(RecipeSelectionError)
  const preferences=[{...emptyPreferences,allergies:['mjölk','gluten']}]
  const limits=limited('2027-01-04',[{date:'2027-01-11',category:'Vegetariskt'}])
  const picks=planRecipes({settings:defaults,preferences,history,favorites:new Set([vegetarian.dishGroup]),limits,slots})
  expect(picks.map(p=>p.day)).toEqual([0,2,4])
  expect(picks.every(p=>!['Vegetariskt','Fisk','Skaldjur'].includes(p.recipe.category))).toBe(true)
})

it('placerar en begränsad kategori på den enda dag där dess förslag behövs',()=>{
  const entries=planningCatalog.filter(entry=>entry.recipe.category==='Vegetariskt').slice(0,3)
    .concat(planningCatalog.filter(entry=>entry.recipe.category==='Kyckling').slice(0,2))
  const limits=limited('2027-01-04',[{date:'2026-12-22',category:'Vegetariskt'}],{...ownerMealPreferences,Kyckling:'often'})
  const slots=[{day:0,slot:0},{day:1,slot:0},{day:1,slot:1},{day:1,slot:2}]
  const result=planRecipes({entries,settings:{...defaults,minutes:60,exclude:[]},preferences:[],history,favorites:noFavorites,slots,limits,random:()=>0})
  expect(result[0].recipe.category).toBe('Kyckling')
  expect(result.slice(1).filter(p=>p.recipe.category==='Vegetariskt').length).toBeGreaterThanOrEqual(2)
})

const profiles:[string,MealPlanLimits['preferences'],Partial<Settings>,string[]][]=[
  ['Bengtssons',ownerMealPreferences,{},[]],
  ['Standard',defaultMealPreferences,{},[]],
  ['Mjölkfritt',ownerMealPreferences,{},['mjölk']],
  ['Glutenfritt',ownerMealPreferences,{},['gluten']],
  ['Max 30 minuter',ownerMealPreferences,{minutes:30},[]],
  ['Max 20 kr',ownerMealPreferences,{maxPerPortion:20},[]],
  ['Kombinerat',ownerMealPreferences,{minutes:30,maxPerPortion:20},['mjölk','gluten']],
  ['Veckovis nöt',{...defaultMealPreferences,Nöt:'weekly'},{},[]],
  ['Månadsvis fläsk',{...defaultMealPreferences,Fläsk:'monthly'}, {},[]],
  ['Otillräckligt',{...ownerMealPreferences,Kyckling:'never',Nöt:'never',Fläsk:'never'},{},[]],
]

it('simulerar 52 kalenderveckor per profil i tio hushåll och redovisar första obrutna serien',()=>{
  const report=profiles.map(([profile,prefs,config,allergies],index)=>{
    const settings={...defaults,...config}
    const winners=new Set<string>()
    const finalized:DatedMeal[]=[]
    const categories:Record<string,number>={}
    let seed=index+5,completed=0,streak=0
    let blocked=false
    for(let week=0;week<52;week++){
      const start=mealDate('2026-12-28',week*7)
      const limits=limited(start,finalized,prefs)
      const slots=settings.days.flatMap(day=>Array.from({length:settings.options},(_,slot)=>({day,slot})))
      try {
        const proposals=planRecipes({settings,history:winners,favorites:noFavorites,limits,slots,
          preferences:[{...emptyPreferences,allergies}],random:()=>((seed=(seed*1664525+1013904223)>>>0)/2**32)})
        expect(acceptsOffers(limits,proposals)).toBe(true)
        const chosen=proposals.filter(p=>p.slot===0)
        assertMeals(limits,chosen)
        expect(chosen.every(p=>!winners.has(p.recipe.dishGroup!))).toBe(true)
        for(const p of chosen){
          winners.add(p.recipe.dishGroup!)
          finalized.push({date:mealDate(start,p.day),category:p.recipe.category})
          categories[p.recipe.category]=(categories[p.recipe.category]??0)+1
        }
        completed++
        if(!blocked) streak++
      } catch(error) {
        expect(error).toBeInstanceOf(RecipeSelectionError)
        blocked=true
      }
    }
    return {profile,streak,completed,categories}
  })
  // Even if all prior winners consumed one unrestricted recipe per dinner,
  // this many weeks can still fill every proposal slot from that pool alone.
  const unrestricted=eligibleRecipes(planningCatalog,defaults,[])
    .filter(recipe=>ownerMealPreferences[recipe.category]==='often').length
  const days=defaults.days.length
  const minimumStreak=Math.floor((unrestricted-days*defaults.options)/days)+1
  expect(minimumStreak).toBeGreaterThan(10)
  expect(report[0].streak).toBeGreaterThanOrEqual(minimumStreak)
  expect(report[0].categories.Fisk).toBeUndefined()
  expect(report[0].categories.Skaldjur).toBeUndefined()
  expect(Object.keys(report[0].categories)).toEqual(expect.arrayContaining(['Kyckling','Nöt','Fläsk','Vegetariskt']))
  expect(report.at(-1)?.completed).toBe(0)
  console.info(JSON.stringify(report))
},60000)
