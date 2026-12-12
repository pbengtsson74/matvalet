import { canonical, type Preferences, type Proposal, type Recipe, type Settings } from '../../supabase/functions/_shared/domain.ts'
import { fits, reserve } from '../../supabase/functions/_shared/recipes.ts'
import { approvedRecipes, catalog, pilotRecipe, restrictionMatches, type CatalogEntry } from './catalog'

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

export const planningEntries = [...catalog,...reserve.flatMap((recipe):CatalogEntry[] => {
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

export function finalizedGroups(recipes:Recipe[]) {
  const groups=new Set<string>()
  const unmatched=new Set<string>()
  for(const recipe of recipes) {
    const group=dishGroupOf(recipe)
    if(group) groups.add(group)
    else unmatched.add(recipe.name)
  }
  return {groups,unmatched:[...unmatched].sort((a,b)=>a.localeCompare(b,'sv'))}
}

export function eligibleRecipes(entries:CatalogEntry[],settings:Settings,preferences:Preferences[]) {
  const limits=[...settings.exclude,...preferences.flatMap(p=>[...p.avoid,...p.allergies])]
    .map(limit=>canonical(limit).replace(/^(?:allergi mot |intolerans mot )/,''))
  const portions=Math.max(1,settings.dinner+settings.boxes)
  return approvedRecipes(entries).filter(entry=>!restrictionMatches(entry,limits).length).map(entry=>({
    ...pilotRecipe(entry,portions),dishGroup:entry.dishGroup,catalogId:entry.id,catalogVersion:entry.version,
  })).filter(recipe=>fits(recipe,settings,preferences,[])&&(settings.maxPerPortion==null||recipe.price<=settings.maxPerPortion))
}

type Slot = Pick<Proposal,'day'|'slot'>
export function planRecipes({
  entries=planningCatalog,settings,preferences,history,favorites,slots,kept=[],replaced=[],random=Math.random,
}:{
  entries?:CatalogEntry[];settings:Settings;preferences:Preferences[];history:Set<string>;favorites:Set<string>;slots:Slot[]
  kept?:Proposal[];replaced?:Proposal[];random?:()=>number
}) {
  const keptGroups=kept.map(p=>dishGroupOf(p.recipe))
  if(keptGroups.some(group=>group===undefined)||new Set(keptGroups).size!==keptGroups.length) {
    throw new Error('Befintliga förslag saknar unika, granskade rättgrupper. Försök med Slumpa alla när veckan är öppen för ändring.')
  }
  const used=new Set([...kept,...replaced].flatMap(p=>{
    const group=dishGroupOf(p.recipe)
    return group?[group]:[]
  }))
  const eligible=eligibleRecipes(entries,settings,preferences)
  const allowed=eligible.filter(r=>!used.has(r.dishGroup)&&(!history.has(r.dishGroup)||favorites.has(r.dishGroup)))
  const count=new Set(allowed.map(r=>r.dishGroup)).size
  if(count<slots.length) {
    const filtered=new Set(eligible.map(r=>r.dishGroup)).size
    throw new Error(`Det behövs ${slots.length} olika rättgrupper, men bara ${count} kan väljas. ${filtered} klarar ingrediens-, tids- och prisfiltren före historikspärren och veckans redan använda rätter. Befintlig planering behålls.`)
  }
  const picked:{day:number;slot:number;recipe:Recipe}[]=[...kept]
  return slots.map(slot=>{
    const candidates=allowed.filter(r=>!used.has(r.dishGroup))
    const score=(r:typeof candidates[number])=>{
      const main=canonical(r.ingredients[0]?.name??r.category)
      return random()*6 + (favorites.has(r.dishGroup)?0.8:0) + (settings.budget&&r.price<=35?0.6:0)
        - picked.reduce((sum,p)=>sum+(p.recipe.category===r.category?0.35:0)
          +(p.day===slot.day&&p.recipe.category===r.category?2:0)
          +(canonical(p.recipe.ingredients[0]?.name??p.recipe.category)===main?0.7:0),0)
    }
    const recipe=candidates.map(recipe=>({recipe,score:score(recipe)})).reduce((best,item)=>item.score>best.score?item:best).recipe
    used.add(recipe.dishGroup)
    const result={...slot,recipe}
    picked.push(result)
    return result
  })
}
