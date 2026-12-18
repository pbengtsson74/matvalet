import { priceRecipe } from '../pricing.ts'
import { acceptsOffers, allowsMeal, datedOffers, mealDate, type MealPlanLimits } from './meal-preferences.ts'
import { canonical, scale, type Preferences, type Proposal, type Recipe, type Settings } from '../domain.ts'
import { reserve } from '../recipes.ts'
import { expandedRecipes } from './expanded-recipes.ts'
import { approvedRecipes, catalog, classifyRestrictions, pilotRecipe, restrictionMatches, strictTerm, type CatalogEntry } from './catalog.ts'

const reviewedAdditions = {
  'Ostgratinerad broccolipasta':'broccolipasta-gratang',
  'Köttfärssås med rivna morötter':'kottfarssas-morot',
  'Halloumiwrap med morot':'halloumiwrap',
  'Paprikakorv med potatismos':'paprikakorv-mos',
  'Tomatgryta med ägg':'tomatgryta-agg',
  'Couscouspanna med kyckling':'kyckling-couscous',
  'Köttfärsgratäng med pasta':'kottfarsgratang',
  'Spenatomelett med ugnspotatis':'spenatomelett',
  'Krämig kycklingpasta med svamp':'kycklingpasta-svamp',
  'Kålpanna med nötfärs':'kalpanna-notfars',
  'Pannbiff med lök och potatis':'pannbiff-lok',
  'Morotsbiffar med klyftpotatis':'morotsbiffar-klyftpotatis',
  'Fläskpanna med paprika och ris':'flaskpanna-paprika-ris',
  'Rostade morötter med halloumi':'rostad-morot-halloumi',
  'Laxpasta med spenat':'laxpasta-spenat',
} as Record<string,string>

export const planningEntries = [...catalog,...expandedRecipes,...reserve.flatMap((recipe):CatalogEntry[] => {
  const dishGroup=reviewedAdditions[recipe.name]
  return dishGroup ? [{
    id:dishGroup,dishGroup,recipe,version:1,source:'matvalet',sourceRevision:'74db14182a1bd12c3079055b8af0e8f6367e0a3a',
    reviewedAt:'2026-12-12',status:'approved',image:'local-category',
    note:'Skrivbordsgranskat för förhandsvisningen. Ej provlagat.',
  }] : []
})]
export const planningCatalog = approvedRecipes(planningEntries)

const names = new Map<string,Set<string>>()
for(const entry of [...catalog,...planningCatalog]) {
  const key=canonical(entry.recipe.name)
  const groups=names.get(key)??new Set<string>()
  groups.add(entry.dishGroup)
  names.set(key,groups)
}
for(const [alias,reference] of [['Korv Stroganoff med ris','Korvstroganoff med ris'],['Korvstroganoff','Korvstroganoff med ris'],['Citronkyckling','Krämig citronkyckling']]) {
  const groups=names.get(canonical(reference))
  if(groups) names.set(canonical(alias),groups)
}

export function dishGroupOf(recipe:Pick<Recipe,'name'|'dishGroup'>) {
  if(recipe.dishGroup) return recipe.dishGroup
  const groups=names.get(canonical(recipe.name))
  return groups?.size===1?[...groups][0]:undefined
}

export function finalizedGroups(recipes:Pick<Recipe,'name'|'dishGroup'>[]) {
  const groups=new Set<string>()
  const unmatched=new Set<string>()
  for(const recipe of recipes) {
    const group=dishGroupOf(recipe)
    if(group) groups.add(group)
    else unmatched.add(recipe.name)
  }
  return {groups,unmatched:[...unmatched].sort((a,b)=>a.localeCompare(b,'sv'))}
}

function ingredientCompatible(entries:CatalogEntry[],settings:Settings,preferences:Preferences[]) {
  const limits=[...settings.exclude,...preferences.flatMap(p=>[...p.avoid,...p.allergies])]
    .map(limit=>canonical(limit).replace(/^(?:allergi mot |intolerans mot )/,''))
  const portions=Math.max(1,settings.dinner+settings.boxes)
  return approvedRecipes(entries).filter(entry=>!restrictionMatches(entry,limits).length).map(entry=>({
    ...pilotRecipe(entry,portions),dishGroup:entry.dishGroup,catalogId:entry.id,catalogVersion:entry.version,
  }))
}

const withinTime=(recipe:Recipe,settings:Settings)=>recipe.minutes<=settings.minutes
const withinPrice=(recipe:Recipe,settings:Settings)=>settings.maxPerPortion==null||recipe.price<=settings.maxPerPortion

export function eligibleRecipes(entries:CatalogEntry[],settings:Settings,preferences:Preferences[]) {
  return ingredientCompatible(entries,settings,preferences).filter(r=>withinTime(r,settings)&&withinPrice(r,settings))
}

export type ShortageCause = {kind:'price';limit:number}|{kind:'time';limit:number}|{kind:'history'|'catalog'|'frequency'}
export interface SelectionShortage {
  cause:ShortageCause
  available:number
  required:number
  compatible:number
}

export class RecipeSelectionError extends Error {
  constructor(readonly shortage:SelectionShortage) {
    super(`Det behövs ${shortage.required} olika rättgrupper, men bara ${shortage.available} kan väljas. ${shortage.compatible} klarar ingrediens-, tids- och prisfiltren före historikspärren och veckans redan använda rätter. Befintlig planering behålls.`)
    this.name='RecipeSelectionError'
  }
}

export function externalRecipeBlocked(recipe:Recipe,currentRestrictions:string[]) {
    if(!recipe.external||!(Date.parse(recipe.external.expiresAt)>Date.now())) return true
    const {text}=classifyRestrictions({...recipe,ingredients:recipe.ingredients??[]})
    const words=text.split(/[^\p{L}\p{M}]+/u)
    return currentRestrictions.map(strictTerm).some(term=>term&&(recipe.external?.allergens.includes(term)
      ||words.some(word=>word.startsWith(term))||(term.includes(' ')&&text.includes(term))))
  }

type Slot = Pick<Proposal,'day'|'slot'>
export function planRecipes({
  entries=planningCatalog,external=[],settings,preferences,history,favorites,slots,kept=[],replaced=[],limits,random=Math.random,
}:{
  entries?:CatalogEntry[];external?:Recipe[];settings:Settings;preferences:Preferences[];history:Set<string>;favorites:Set<string>;slots:Slot[]
  kept?:Proposal[];replaced?:Proposal[];limits?:MealPlanLimits;random?:()=>number
}) {
  const currentRestrictions=[...settings.exclude,...preferences.flatMap(p=>[...p.avoid,...p.allergies])]
  const externalBlocked=(recipe:Recipe)=>externalRecipeBlocked(recipe,currentRestrictions)
  if(kept.some(({recipe})=>{
    if(recipe.externalUnavailable||recipe.external) return externalBlocked(recipe)
    const entry=entries.find(candidate=>candidate.id===recipe.catalogId&&candidate.version===recipe.catalogVersion)
    return entry?restrictionMatches(entry,currentRestrictions).length>0
      :!!recipe.catalogId&&currentRestrictions.some(limit=>canonical(limit).length>0)
  })) throw new Error('Befintliga förslag omfattas av aktuella uteslutningar. Generera om hela veckan.')
  const keptGroups=kept.map(p=>dishGroupOf(p.recipe))
  if(keptGroups.some(group=>group===undefined)||new Set(keptGroups).size!==keptGroups.length) {
    throw new Error('Befintliga förslag saknar unika, granskade rättgrupper. Försök med Slumpa alla när veckan är öppen för ändring.')
  }
  const used=new Set([...kept,...replaced].flatMap(p=>{
    const group=dishGroupOf(p.recipe)
    return group?[group]:[]
  }))
  const portions=Math.max(1,settings.dinner+settings.boxes)
  const compatible=[...external.filter((r):r is Recipe&{dishGroup:string}=>!!r.dishGroup&&!externalBlocked(r))
    .map(r=>({...priceRecipe({...r,portions,ingredients:scale(r,portions)}),dishGroup:r.dishGroup})),
    ...ingredientCompatible(entries,settings,preferences)]
  const eligible=compatible.filter(r=>withinTime(r,settings)&&withinPrice(r,settings))
  const availableInWeek=(r:typeof eligible[number])=>!used.has(r.dishGroup)&&(!history.has(r.dishGroup)||favorites.has(r.dishGroup))
  const allowed=eligible.filter(availableInWeek)
  const groupCount=(recipes:typeof eligible)=>new Set(recipes.map(r=>r.dishGroup)).size
  const count=groupCount(allowed)
  if(count<slots.length) {
    const priceImpact=groupCount(compatible.filter(r=>availableInWeek(r)&&withinTime(r,settings)))-count
    const timeImpact=groupCount(compatible.filter(r=>availableInWeek(r)&&withinPrice(r,settings)))-count
    const historyImpact=groupCount(eligible.filter(r=>!used.has(r.dishGroup)))-count
    const cause:ShortageCause=priceImpact>0&&priceImpact>=timeImpact&&settings.maxPerPortion!=null
      ?{kind:'price',limit:settings.maxPerPortion}
      :timeImpact>0?{kind:'time',limit:settings.minutes}
        :{kind:historyImpact>0?'history':'catalog'}
    throw new RecipeSelectionError({cause,available:count,required:slots.length,compatible:groupCount(eligible)})
  }
  const frequencyError=(available:number)=>new RecipeSelectionError({
    cause:{kind:'frequency'},available,required:slots.length,compatible:groupCount(eligible),
  })
  if(limits&&!acceptsOffers(limits,kept)) throw frequencyError(0)
  const placed:{day:number;slot:number;recipe:typeof eligible[number]}[]=[]
  const failed=new Set<string>()
  let mostPlaced=0
  function place(index:number):boolean {
    if(index===slots.length) return true
    mostPlaced=Math.max(mostPlaced,index)
    const slot=slots[index]
    const picked=[...kept,...placed]
    const date=limits&&mealDate(limits.start,slot.day)
    const previous=limits?datedOffers(limits.start,picked):[]
    const candidates=allowed.filter(recipe=>{
      if(used.has(recipe.dishGroup)) return false
      if(!limits||!date) return true
      const meal={date,category:recipe.category}
      return allowsMeal(limits.preferences,meal,limits.finalized)&&allowsMeal(limits.preferences,meal,previous,true)
    })
    if(!candidates.length) return false
    const score=(r:typeof candidates[number])=>{
      const main=canonical(r.ingredients[0]?.name??r.category)
      return random()*6 + (limits?.preferences[r.category]==='often'?2:0) + (favorites.has(r.dishGroup)?0.8:0) + (settings.budget&&r.price<=35?0.6:0)
        - picked.reduce((sum,p)=>sum+(p.recipe.category===r.category?0.35:0)
          +(p.day===slot.day&&p.recipe.category===r.category?2:0)
          +(canonical(p.recipe.ingredients[0]?.name??p.recipe.category)===main?0.7:0),0)
    }
    const bestInCategory=new Map<string,{recipe:typeof candidates[number];score:number}>()
    const priority = (a:{recipe:typeof candidates[number];score:number},b:{recipe:typeof candidates[number];score:number})=>
      Number(Boolean(b.recipe.external))-Number(Boolean(a.recipe.external)) || b.score-a.score
    for(const recipe of candidates){
      const option={recipe,score:score(recipe)}
      const best=bestInCategory.get(recipe.category)
      if(!best||priority(option,best)<0) bestInCategory.set(recipe.category,option)
    }
    const stateKey=JSON.stringify([index,previous.map(meal=>[meal.date,meal.category]).sort()])
    if(failed.has(stateKey)) return false
    for(const {recipe} of [...bestInCategory.values()].sort(priority)){
      used.add(recipe.dishGroup)
      placed.push({...slot,recipe})
      if(place(index+1)) return true
      placed.pop()
      used.delete(recipe.dishGroup)
    }
    failed.add(stateKey)
    return false
  }
  if(!place(0)) throw frequencyError(mostPlaced)
  return placed
}
