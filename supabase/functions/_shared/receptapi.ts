import { allergenReview, classifyRestrictions, strictTerm } from './catalog/catalog.ts'
import { dishGroupOf, externalRecipeBlocked, planningCatalog } from './catalog/planner.ts'
import { canonical, rounded, scale, units, type Ingredient, type Preferences, type Proposal, type Recipe, type Settings } from './domain.ts'
import { allowsMeal, datedOffers, mealDate, type MealPlanLimits } from './catalog/meal-preferences.ts'
import { hasInternalPrice, priceKey, priceRecipe } from './pricing.ts'
import { receptApiAttribution, receptApiHome } from './receptapi-source.ts'

const endpoint = receptApiHome+'api/v1/'
const slugPattern = /^[a-z0-9][a-z0-9-]{0,159}$/
const foodGroups: Record<string,string> = {
  gronsak:'Frukt och grönt', gronsaker:'Frukt och grönt', frukt:'Frukt och grönt',
  frukt_gront:'Frukt och grönt', kott_chark:'Kött och chark',
  'frukt-gront':'Frukt och grönt', 'frukt-och-gront':'Frukt och grönt', kott:'Kött och chark',
  flask:'Kött och chark', fagel:'Kött och chark', chark:'Kött och chark',
  mejeri:'Mejeri och ägg', agg:'Mejeri och ägg', brod:'Bröd', skafferi:'Skafferi',
  frys:'Frysvaror', krydda:'Kryddor och smaksättning', kryddor:'Kryddor och smaksättning',
  ovrigt:'Övrigt', fisk:'Övrigt', skaldjur:'Övrigt', fett:'Skafferi', dryck:'Skafferi',
}
const allergens: Record<string,string[]> = {
  gluten:['gluten'], agg:['ägg'], mjolk:['mjölk','laktos'], notter:['nötter'],
  jordnotter:['jordnötter','nötter','baljväxter'], soja:['soja','bönor','baljväxter'],
  fisk:['fisk'], kraftdjur:['kräftdjur','skaldjur'], blotdjur:['blötdjur','skaldjur'],
  selleri:['selleri'], senap:['senap'], sesam:['sesam'], svaveldioxid:['sulfiter'], lupin:['lupin','baljväxter'],
}
const searches=['pasta','kyckling','potatis','gryta','lax','ris','lins','färs','soppa','gratäng']
const focusedSearches=['korvstroganoff','pannkakor','laxpasta med spenat','raggmunk']
const reviewedTitles: Record<string, [string,string]> = {
  'morfars-pannkakor':['Morfars pannkakor','Tunna pannkakor'],
  'laxpasta-med-spenat-och-citron':['Laxpasta med spenat och citron','Laxpasta med spenat'],
  'raggmunk-med-flask':['Raggmunk med fläsk','Raggmunk med bacon och äpple'],
}
function externalDishGroup(slug:string,title:string) {
  const reviewed=Object.hasOwn(reviewedTitles,slug)?reviewedTitles[slug]:undefined
  return dishGroupOf({name:reviewed&&canonical(reviewed[0])===canonical(title)?reviewed[1]:title})
}
const exactUnits: Record<string,[string,number]> = {
  gram:['g',1], kilogram:['kg',1], hekto:['g',100], hg:['g',100],
  milliliter:['ml',1], centiliter:['cl',1], deciliter:['dl',1], liter:['l',1],
  tesked:['tsk',1], teskedar:['tsk',1], matsked:['msk',1], matskedar:['msk',1],
  kryddmått:['ml',1], krm:['ml',1], styck:['st',1], stycken:['st',1],
}
const countNames: Record<string,string[]> = {
  citron:['citron','citroner'], tomat:['tomat','tomater'], ägg:['ägg'],
  rödlök:['rödlök','rödlökar'], morot:['morot','morötter'], potatis:['potatis','potatisar'],
  lök:['gul lök','gula lökar'], purjolök:['purjolök','purjolökar'], gurka:['gurka','gurkor'],
}
const amountlessSeasonings: Record<string,string[]> = {
  salt:['salt'], peppar:['peppar','svartpeppar','vitpeppar'], svartpeppar:['svartpeppar'],
  vitpeppar:['vitpeppar'], 'salt och peppar':['salt','peppar','svartpeppar','vitpeppar'],
  oregano:['oregano'], timjan:['timjan'], dill:['dill'], persilja:['persilja'],
}
const everydaySearches = [
  {q:'pannkakor',category:'Vegetariskt'}, {q:'omelett',category:'Vegetariskt'},
  {q:'raggmunk',category:'Fläsk'}, {q:'korvstroganoff',category:'Fläsk'},
  {q:'pannbiff',category:'Nöt'}, {q:'köttfärssås',category:'Nöt'},
  {q:'citronkyckling',category:'Kyckling'}, {q:'kycklinggryta',category:'Kyckling'},
  {q:'laxpasta med spenat',category:'Fisk'}, {q:'räkpasta',category:'Skaldjur'},
]
const categoriesByGroup = new Map(planningCatalog.map(({dishGroup,recipe})=>[dishGroup,recipe.category]))

export type ReceptApiPlan = {
  start:string
  settings:Settings
  preferences:Preferences[]
  history:Set<string>
  kept?:Proposal[]
  limits?:MealPlanLimits
  allowUncatalogued?:boolean
  onEligibleListings?:(count:number)=>void
}
function planSearch(plan:ReceptApiPlan) {
  const {start,settings,preferences,history,kept=[],limits} = plan
  const restrictions=[...settings.exclude,...preferences.flatMap(p=>[...p.avoid,...p.allergies])]
  const terms=restrictions.map(strictTerm).filter(Boolean)
  const blockedGroups=new Set([...history,...kept.map(p=>dishGroupOf(p.recipe))])
  const existing=limits?datedOffers(limits.start,kept):[]
  const canOffer=(category:string)=>!terms.includes(canonical(category))&&settings.days.some(day=>{
    if(!limits) return true
    const meal={category,date:mealDate(limits.start,day)}
    return allowsMeal(limits.preferences,meal,limits.finalized)&&allowsMeal(limits.preferences,meal,existing,true)
  })
  const pools=everydaySearches.filter(search=>canOffer(search.category))
  // Rotate across calendar weeks without transmitting any household data.
  const week=Math.floor(Date.parse(start)/604800000)
  const ordered=pools.length?[...pools.slice(week%pools.length),...pools.slice(0,week%pools.length)]:[]
  const often=(category:string)=>Number(limits?.preferences[category]==='often')
  ordered.sort((a,b)=>often(b.category)-often(a.category))
  const first=ordered[0]
  const alternate=ordered.find(search=>search.category!==first?.category)??ordered[1]
  const queries=[first,alternate].flatMap(search=>search?[search.q]:[])
  return {
    queries,
    acceptListing:(group:string|undefined,title:string,minutes:unknown)=>{
      const category=group?categoriesByGroup.get(group):undefined
      const name=canonical(title)
      const words=name.split(/[^\p{L}\p{M}]+/u)
      return (group?!!category&&!blockedGroups.has(group)&&canOffer(category):!!plan.allowUncatalogued)
        &&!(typeof minutes==='number'&&minutes>settings.minutes)
        &&!terms.some(term=>words.some(word=>word.startsWith(term))||(term.includes(' ')&&name.includes(term)))
    },
    acceptRecipe:(recipe:Recipe)=>{
      if(!recipe.dishGroup||blockedGroups.has(recipe.dishGroup)||!canOffer(recipe.category)
        ||recipe.minutes>settings.minutes||externalRecipeBlocked(recipe,restrictions)) return false
      if(settings.maxPerPortion==null) return true
      const portions=Math.max(1,settings.dinner+settings.boxes)
      return priceRecipe({...recipe,portions,ingredients:scale(recipe,portions)}).price<=settings.maxPerPortion
    },
  }
}

type Json = Record<string,unknown>
const object=(value:unknown):Json => value!==null&&typeof value==='object'&&!Array.isArray(value)?value as Json:{}
const text=(value:unknown,max:number):value is string =>
  typeof value==='string'&&value.length<=max&&value.trim().length>0
const whole=(value:unknown,max:number):value is number =>
  typeof value==='number'&&Number.isInteger(value)&&value>=1&&value<=max
function https(value:unknown) {
  if(!text(value,2048)) return false
  try {const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password}
  catch {return false}
}
function allergenKeys(value:unknown) {
  if(!Array.isArray(value)||value.some(key=>typeof key!=='string'||!Object.hasOwn(allergens,key))) return
  return value.flatMap(key=>allergens[key])
}
function formatAmount(value:unknown) {
  if(typeof value==='number') return value
  if(typeof value==='string'&&/^\d+(?:[.,]\d+)?$/.test(value.trim())) return Number(value.trim().replace(',','.'))
  return NaN
}
function normalizeMeasure(row:Json,name:string) {
  let amount=formatAmount(row.amount)
  if(!Number.isFinite(amount)||amount<=0) return
  const raw=typeof row.raw_text==='string'?canonical(row.raw_text):''
  let unit=typeof row.unit==='string'?canonical(row.unit).replace(/\.$/,''):''
  if(!unit&&row.unit==null&&Object.hasOwn(countNames,name)) {
    const counted=raw.match(/^(\d+(?:[.,]\d+)?|\d+ \d+\/\d+|\d+\/\d+) (?:stora? )?(.+)$/)
    if(counted&&countNames[name].includes(counted[2])) {
      const match=counted[1].match(/^(?:(\d+) )?(\d+)\/(\d+)$/)
      const stated=match?Number(match[1]??0)+Number(match[2])/Number(match[3]):formatAmount(counted[1])
      if(stated===amount) unit='st'
    }
  }
  if(name==='vitlök'&&/^(?:klyfta|klyftor)$/.test(unit)) unit='st'
  // Convert a package only when the source explicitly states weight per package.
  if((unit==='burk'||unit==='förpackning')&&Number.isInteger(amount)) {
    const pack=raw.match(/^(\d+) (?:burk(?:ar)?|förpackning(?:ar)?) [^(]+ \(à (\d+(?:[.,]\d+)?) (g|kg)\)$/)
    if(pack&&Number(pack[1])===amount) return {amount:amount*formatAmount(pack[2]),unit:pack[3]}
  }
  const normalized=Object.hasOwn(exactUnits,unit)?exactUnits[unit]:[unit,1] as const
  amount*=normalized[1]
  return units.includes(normalized[0])?{amount,unit:normalized[0]}:undefined
}

// A conservative identity for the staging experiment. Identical reviewed
// ingredient sets collide even if the supplier renames or republishes a dish.
function ingredientIdentity(category:string,ingredients:Ingredient[]) {
  return JSON.stringify([category,[...new Set(ingredients.map(i=>priceKey(i.name)))].sort()])
}
const internalIdentities=new Map<string,Set<string>>()
const vegetarianIngredients=new Set<string>()
for(const {dishGroup,recipe} of planningCatalog){
  const signature=ingredientIdentity(recipe.category,recipe.ingredients)
  const groups=internalIdentities.get(signature)??new Set<string>()
  groups.add(dishGroup)
  internalIdentities.set(signature,groups)
  if(recipe.category==='Vegetariskt') for(const ingredient of recipe.ingredients) vegetarianIngredients.add(priceKey(ingredient.name))
}
function newDishGroup(category:string,ingredients:Ingredient[]) {
  const identity=ingredientIdentity(category,ingredients)
  const existing=internalIdentities.get(identity)
  if(existing) return existing.size===1?[...existing][0]:undefined
  // Fixed, opaque key. It contains neither an external ID nor recipe content.
  let hash=0xcbf29ce484222325n
  for(const byte of new TextEncoder().encode(identity)){
    hash=BigInt.asUintN(64,(hash^BigInt(byte))*0x100000001b3n)
  }
  return 'ext-'+hash.toString(16).padStart(16,'0')
}

export function normalizeReceptApi(value:unknown, slug:string, expiresAt:string,allowUncatalogued=false):Recipe|undefined {
  const r=object(value), source=object(r.source)
  if(!slugPattern.test(slug)||r.slug!==slug||r.category!=='huvudratt'||r.text_status!=='rewritten'
    ||!text(r.title,160)||!text(r.description,1500)||!whole(r.total_minutes,240)||!whole(r.servings,30)
    ||!text(source.name,120)||!https(source.url)||typeof source.url!=='string'
    ||!Array.isArray(r.ingredients)||r.ingredients.length<2||r.ingredients.length>40
    ||!Array.isArray(r.steps)||r.steps.length<2||r.steps.length>40
    ||!Array.isArray(r.tags)||r.tags.length>40||!r.tags.every(tag=>text(tag,100))) return
  const knownGroup=externalDishGroup(slug,r.title)
  const knownCategory=knownGroup?categoriesByGroup.get(knownGroup):undefined
  const reported=allergenKeys(r.allergens)
  if((!knownCategory&&!allowUncatalogued)||!reported) return
  const ingredients:Ingredient[]=[]
  const seasonings=new Set<string>()
  for(const item of r.ingredients){
    const row=object(item), ingredient=object(row.ingredient)
    const keys=allergenKeys(ingredient.allergens)
    if(!keys||!text(ingredient.name_sv,120)||typeof ingredient.category!=='string'
      ||!Object.hasOwn(foodGroups,ingredient.category)) return
    const name=canonical(ingredient.name_sv)
    const raw=typeof row.raw_text==='string'?canonical(row.raw_text):''
    const imprecise=row.amount==null&&row.unit==null
      ||row.unit==='nypa'&&Number.isInteger(row.amount)&&Number(row.amount)>0
    if(imprecise&&Object.hasOwn(amountlessSeasonings,name)) {
      // Only accept the reviewed seasoning on its own, with an optional taste note.
      const phrase=raw.replace(/^\d+ nyp(?:a|or) /,'').replace(/ efter smak$/,'')
      const seasoning=phrase==='salt och svartpeppar'&&name==='salt och peppar'?'salt och svartpeppar':name
      if(phrase===seasoning) {
        seasonings.add(seasoning)
        reported.push(...keys,...amountlessSeasonings[name])
        continue
      }
    }
    const measure=normalizeMeasure(row,name)
    if(!measure) return
    const amount=rounded(measure.amount*4/r.servings)
    if(amount<=0||amount>10000) return
    const ingredientName=name==='lök'&&measure.unit==='st'&&row.unit==null?'gul lök':
      name==='majskorn'?'majs':name==='champinjon'?'champinjoner':
      name==='lingon'&&/^[\d.,/ ]+ dl rårörda lingon$/.test(raw)?'rårörda lingon':ingredient.name_sv
    ingredients.push({name:ingredientName,amount,unit:measure.unit,group:foodGroups[ingredient.category]})
    reported.push(...keys)
  }
  if(ingredients.length<2) return
  if(allergenReview(ingredients).unknown.length||ingredients.some(i=>!hasInternalPrice(i))) return
  const animalGroups=new Set(ingredients.flatMap(i=>{
    const name=canonical(i.name)
    if(/kyckling|kalkon/.test(name)) return ['Kyckling']
    if(/nötfärs|nötkött|lövbiff|ryggbiff|oxfilé/.test(name)) return ['Nöt']
    if(/fläsk|falukorv|bacon|skinka|kassler/.test(name)) return ['Fläsk']
    if(/lax|torsk|sej|tonfisk|makrill/.test(name)) return ['Fisk']
    if(/räk|mussl|kräft|krabb|hummer/.test(name)) return ['Skaldjur']
    return []
  }))
  const explicitVegetarian=r.tags.some(tag=>['vegetariskt','vegetarisk','veganskt','vegansk'].includes(canonical(tag)))
    && ingredients.every(ingredient=>vegetarianIngredients.has(priceKey(ingredient.name)))
  // Unknown dishes must have a single recognized animal category or positive
  // vegetarian evidence. A contradictory ingredient/allergen blocks approval.
  const category=knownCategory??(animalGroups.size===1?[...animalGroups][0]:
    animalGroups.size===0&&explicitVegetarian?'Vegetariskt':undefined)
  const dishGroup=knownGroup??(category?newDishGroup(category,ingredients):undefined)
  if(!category||!dishGroup||(!knownGroup&&reported.some(key=>
    key==='fisk'&&category!=='Fisk'||key==='skaldjur'&&category!=='Skaldjur'))) return
  if(category==='Vegetariskt'?animalGroups.size>0||reported.some(key=>key==='fisk'||key==='skaldjur'):
    animalGroups.size!==1||!animalGroups.has(category)) return
  const steps=r.steps.map(step=>object(step).text)
  if(!steps.every(step=>text(step,1600))) return
  const recipe=priceRecipe({
    name:r.title,description:r.description,minutes:r.total_minutes,portions:4,price:0,ingredients,steps,
    category,tags:r.tags,lunchbox:null,dishGroup,
    external:{slug,expiresAt,source:{name:source.name,url:source.url},attribution:receptApiAttribution,allergens:[],...(seasonings.size?{seasonings:[...seasonings]}:{})},
  })
  recipe.external!.allergens=[...new Set([...reported,...classifyRestrictions(recipe).keys])].sort()
  return recipe
}

export function receptApiRetention(value:string|undefined) {
  const days=value===undefined?21:Number(value)
  return Number.isInteger(days)&&days>=1&&days<=30?days:0
}

export class ReceptApiError extends Error {
  constructor(readonly status:number) {super('ReceptAPI kunde inte användas.')}
}
type Pool = 'plan'|'maintenance'
type RecipeCache = {read:(term:string)=>Promise<Recipe[]|null>; write:(term:string,recipes:Recipe[])=>Promise<void>}
export function receptApiCacheHours(value:string|undefined) {
  const hours=value===undefined?0:Number(value)
  return Number.isInteger(hours)&&hours>=0&&hours<=72?hours:0
}
export function receptApiClient(key:string,reserve:(pool:Pool)=>Promise<boolean>,send=fetch) {
  async function get(path:string,pool:Pool) {
    if(!key||!await reserve(pool)) throw new ReceptApiError(429)
    const result=await send(endpoint+path,{headers:{'x-api-key':key,Accept:'application/json'},cache:'no-store',
      redirect:'error',signal:AbortSignal.timeout(10000)})
    if(!result.ok) throw new ReceptApiError(result.status)
    const body=object(await result.json())
    if(object(body.meta).attribution!==receptApiAttribution) throw new ReceptApiError(502)
    return body
  }
  return {
    async recipes(days:number, random=Math.random,onGone:(slug:string)=>Promise<void>=async()=>{},cache?:RecipeCache,plan?:ReceptApiPlan) {
      const search=plan?planSearch(plan):undefined
      const term=focusedSearches[Math.floor(random()*focusedSearches.length)]
      // A filtered result cannot be shared with another household's criteria.
      const cached=search?undefined:await cache?.read(term)
      if(cached?.length) return cached
      const queries=search?.queries??[term,searches[Math.floor(random()*searches.length)]]
      const tried=new Set<string>()
      const recipes:Recipe[]=[]
      const groups=new Set<string>()
      const expiresAt=new Date(Date.now()+days*86400000).toISOString()
      // Two list pages and six distinct details at most.
      search: for(const query of queries) {
        let list:Json
        try {
          list=await get('recipes?'+new URLSearchParams({category:'huvudratt',q:query,limit:'35'}),'plan')
        } catch(error) {
          if(!recipes.length||error instanceof ReceptApiError&&error.status===401) throw error
          break
        }
        if(!Array.isArray(list.data)) throw new ReceptApiError(502)
        const candidates=list.data.flatMap((row:unknown)=>{
          const {slug,title,total_minutes}=object(row)
          if(typeof slug!=='string'||!slugPattern.test(slug)||typeof title!=='string') return []
          const group=externalDishGroup(slug,title)
          return (group||plan?.allowUncatalogued)&&(!search||search.acceptListing(group,title,total_minutes))?[{slug,group}]:[]
        })
        plan?.onEligibleListings?.(candidates.length)
        const offset=search?Math.floor(random()*candidates.length):0
        let pageDetails=0
        for(const {slug,group} of [...candidates.slice(offset),...candidates.slice(0,offset)]){
          if(tried.has(slug)||(group&&groups.has(group))) continue
          tried.add(slug)
          pageDetails++
          try {
            const detail=await get('recipes/'+slug,'plan')
            const recipe=normalizeReceptApi(detail.data,slug,expiresAt,plan?.allowUncatalogued)
            if(recipe?.dishGroup&&(!group||recipe.dishGroup===group)&&!groups.has(recipe.dishGroup)
              &&(!search||search.acceptRecipe(recipe))){
              recipes.push(recipe)
              groups.add(recipe.dishGroup)
            }
          } catch(error) {
            if(error instanceof ReceptApiError&&error.status===410) await onGone(slug)
            else if(error instanceof ReceptApiError&&error.status===401) throw error
            else break search
          }
          if(tried.size===6) break search
          if(plan?.allowUncatalogued&&pageDetails===2) break
        }
        if(!search&&recipes.length) break
      }
      if(!search&&recipes.length) await cache?.write(term,recipes)
      return recipes
    },
    async removed(since:string) {
      const slugs=new Set<string>()
      for(let offset=0;offset<10000;offset+=1000){
        const result=await get('recipes/removed?'+new URLSearchParams({since,limit:'1000',offset:String(offset)}),'maintenance')
        if(!Array.isArray(result.data)) throw new ReceptApiError(502)
        const total=object(result.meta).total
        if(typeof total!=='number'||!Number.isSafeInteger(total)||total<0||result.data.length!==Math.min(1000,Math.max(0,total-offset))) throw new ReceptApiError(502)
        for(const row of result.data){
          const {slug}=object(row)
          if(typeof slug!=='string'||!slugPattern.test(slug)) throw new ReceptApiError(502)
          slugs.add(slug)
        }
        if(offset+result.data.length>=total) return [...slugs]
      }
      throw new ReceptApiError(502)
    },
  }
}
