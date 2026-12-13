import { existsSync } from 'node:fs'
import { expect, it } from 'vitest'
import { allergenReview, pilotRecipe, restrictionMatches, validateEntry } from '../supabase/functions/_shared/catalog/catalog.ts'
import { expandedRecipes } from '../supabase/functions/_shared/catalog/expanded-recipes.ts'
import { foodImage } from '../src/food'
import { eligibleRecipes, planRecipes, planningCatalog, RecipeSelectionError } from '../supabase/functions/_shared/catalog/planner.ts'
import { canonical, defaults, emptyPreferences, type Settings } from '../supabase/functions/_shared/domain'
import { hasInternalPrice } from '../supabase/functions/_shared/pricing'

it('granskar samtliga rättgrupper, råvarupriser, allergendata, källor och bilder',()=>{
  const errors=expandedRecipes.flatMap(entry=>validateEntry(entry).map(error=>[entry.id,error]))
  expect(errors).toEqual([])
  expect(planningCatalog).toHaveLength(200)
  expect(new Set(planningCatalog.map(entry=>entry.dishGroup)).size).toBe(200)
  expect(new Set(planningCatalog.map(entry=>canonical(entry.recipe.name))).size).toBe(200)
  for(const entry of planningCatalog){
    expect(allergenReview(entry.recipe.ingredients).unknown).toEqual([])
    expect(entry.recipe.ingredients.every(hasInternalPrice)).toBe(true)
    const recipe=pilotRecipe(entry,4)
    const double=pilotRecipe(entry,8)
    expect(double.ingredients.map(i=>i.amount)).toEqual(recipe.ingredients.map(i=>i.amount*2))
    expect(Math.abs(double.pricing.total-recipe.pricing.total*2)).toBeLessThanOrEqual(0.011)
    expect(recipe.price).toBeGreaterThan(0)
    if(entry.image==='local-category') expect(existsSync('public/'+foodImage(recipe).slice(2))).toBe(true)
  }
  expect(new Set(expandedRecipes.map(entry=>entry.source))).toEqual(new Set(['eget']))
  const review=allergenReview(planningCatalog.flatMap(entry=>entry.recipe.ingredients))
  const priced=planningCatalog.map(entry=>pilotRecipe(entry,4).price)
  const minutes=planningCatalog.map(entry=>entry.recipe.minutes)
  const categories=Object.fromEntries([...new Set(planningCatalog.map(entry=>entry.recipe.category))].map(category=>
    [category,planningCatalog.filter(entry=>entry.recipe.category===category).length]))
  expect(categories).toEqual({Kyckling:50,Vegetariskt:51,Nöt:45,Fläsk:40,Fisk:11,Skaldjur:3})
  console.info(JSON.stringify({categories,price:[Math.min(...priced),Math.max(...priced)],
    time:[Math.min(...minutes),Math.max(...minutes)],rawMaterials:new Set(planningCatalog.flatMap(entry=>entry.recipe.ingredients.map(i=>i.name))).size,review}))
})

const profiles:[string,Partial<Settings>,string[]][]=[
  ['Standard',{},[]],
  ['Mjölkfritt',{},['mjölk']],
  ['Glutenfritt',{},['gluten']],
  ['Max 30 minuter',{minutes:30},[]],
  ['Max 18 kr',{maxPerPortion:18},[]],
  ['Mjölk- och glutenfritt',{},['mjölk','gluten']],
  ['Mjölk- och glutenfritt, 30 minuter, 18 kr',{minutes:30,maxPerPortion:18},['mjölk','gluten']],
  ['Alla råvaror',{exclude:[]},[]],
  ['Vegetariskt, max 25 kr',{exclude:[...defaults.exclude,'kyckling','nötfärs','blandfärs','lövbiff','fläsk','skinka','bacon','korv'],maxPerPortion:25},[]],
  ['Otillräckligt, max 1 kr',{maxPerPortion:1},[]],
]

it('simulerar 52 kalenderveckor i vart och ett av tio hushåll med oberoende historik',()=>{
  const report=profiles.map(([profile,overrides,allergies],index)=>{
    const settings={...defaults,...overrides}
    const preferences=[emptyPreferences,{...emptyPreferences,allergies}]
    const slots=settings.days.flatMap(day=>Array.from({length:settings.options},(_,slot)=>({day,slot})))
    const eligible=new Set(eligibleRecipes(planningCatalog,settings,preferences).map(recipe=>recipe.dishGroup))
    const history=new Set<string>()
    let state=index+1
    let completed=0
    let shortage: string|undefined
    for(let week=0;week<52;week++){
      const random=()=>((state=(state*1664525+1013904223)>>>0)/2**32)
      try {
        const picks=planRecipes({settings,preferences,history,favorites:new Set(),slots,random})
        const groups=picks.map(p=>p.recipe.dishGroup!)
        expect(new Set(groups).size).toBe(slots.length)
        for(const group of groups){
          expect(eligible.has(group)).toBe(true)
          expect(history.has(group)).toBe(false)
          expect(restrictionMatches(planningCatalog.find(entry=>entry.dishGroup===group)!,allergies)).toEqual([])
        }
        for(const winner of picks.filter(p=>p.slot===0)) history.add(winner.recipe.dishGroup!)
        completed++
      } catch(error) {
        expect(error).toBeInstanceOf(RecipeSelectionError)
        shortage??=(error as RecipeSelectionError).shortage.cause.kind
      }
    }
    expect(history.size).toBe(completed*settings.days.length)
    expect(completed).toBe(Math.max(0,Math.floor((eligible.size-slots.length)/settings.days.length)+1))
    return {profile,eligible:eligible.size,completed,blocked:52-completed,shortage}
  })
  expect(report[0].completed).toBeGreaterThan(12)
  expect(report.at(-1)).toMatchObject({completed:0,shortage:'price'})
  console.info(JSON.stringify(report))
})

it('kan återanvända en godkänd favorit när historiken blockerar, men aldrig vid allergi',()=>{
  const dal=planningCatalog.find(entry=>entry.id==='linser-dal')!
  const apricot=planningCatalog.find(entry=>entry.id==='kikart-bulgurgryta')!
  expect(restrictionMatches(dal,['baljväxter'])).toEqual(['baljväxter'])
  expect(restrictionMatches(apricot,['svaveldioxid'])).toEqual(['svaveldioxid'])
  const preferences=[{...emptyPreferences,allergies:['mjölk']}]
  const history=new Set(planningCatalog.map(entry=>entry.dishGroup))
  const allowed=eligibleRecipes(planningCatalog,defaults,preferences)[0].dishGroup!
  const blocked=planningCatalog.find(entry=>restrictionMatches(entry,['mjölk']).length)!.dishGroup
  const slots=[{day:0,slot:0}]
  expect(planRecipes({settings:defaults,preferences,history,slots,favorites:new Set([allowed,blocked])})[0].recipe.dishGroup).toBe(allowed)
  expect(()=>planRecipes({settings:defaults,preferences,history,slots,favorites:new Set([blocked])})).toThrow(RecipeSelectionError)
})
