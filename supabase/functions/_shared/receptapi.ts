import { allergenReview, classifyRestrictions } from './catalog/catalog.ts'
import { dishGroupOf, planningCatalog } from './catalog/planner.ts'
import { canonical, rounded, units, type Ingredient, type Recipe } from './domain.ts'
import { hasInternalPrice, priceRecipe } from './pricing.ts'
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
export function normalizeReceptApi(value:unknown, slug:string, expiresAt:string):Recipe|undefined {
  const r=object(value), source=object(r.source)
  if(!slugPattern.test(slug)||r.slug!==slug||r.category!=='huvudratt'||r.text_status!=='rewritten'
    ||!text(r.title,160)||!text(r.description,1500)||!whole(r.total_minutes,240)||!whole(r.servings,30)
    ||!text(source.name,120)||!https(source.url)||typeof source.url!=='string'
    ||!Array.isArray(r.ingredients)||r.ingredients.length<2||r.ingredients.length>40
    ||!Array.isArray(r.steps)||r.steps.length<2||r.steps.length>40
    ||!Array.isArray(r.tags)||r.tags.length>40||!r.tags.every(tag=>text(tag,100))) return
  const dishGroup=dishGroupOf({name:r.title})
  const category=planningCatalog.find(entry=>entry.dishGroup===dishGroup)?.recipe.category
  const reported=allergenKeys(r.allergens)
  if(!dishGroup||!category||!reported) return
  const ingredients:Ingredient[]=[]
  for(const item of r.ingredients){
    const row=object(item), ingredient=object(row.ingredient)
    const keys=allergenKeys(ingredient.allergens)
    if(!keys||!text(ingredient.name_sv,120)||typeof ingredient.category!=='string'
      ||!Object.hasOwn(foodGroups,ingredient.category)||typeof row.unit!=='string'
      ||typeof row.amount!=='number'||!Number.isFinite(row.amount)||row.amount<=0) return
    const unit=({liter:'l',styck:'st',stycken:'st'} as Record<string,string>)[canonical(row.unit)]??canonical(row.unit)
    const amount=rounded(row.amount*4/r.servings)
    if(!units.includes(unit)||amount<=0||amount>10000) return
    ingredients.push({name:ingredient.name_sv,amount,unit,group:foodGroups[ingredient.category]})
    reported.push(...keys)
  }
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
  if(category==='Vegetariskt'?animalGroups.size>0||reported.some(key=>key==='fisk'||key==='skaldjur'):
    animalGroups.size!==1||!animalGroups.has(category)) return
  const steps=r.steps.map(step=>object(step).text)
  if(!steps.every(step=>text(step,1600))) return
  const recipe=priceRecipe({
    name:r.title,description:r.description,minutes:r.total_minutes,portions:4,price:0,ingredients,steps,
    category,tags:r.tags,lunchbox:null,dishGroup,
    external:{slug,expiresAt,source:{name:source.name,url:source.url},attribution:receptApiAttribution,allergens:[]},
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
    async recipes(days:number, random=Math.random,onGone:(slug:string)=>Promise<void>=async()=>{},cache?:RecipeCache) {
      const term=searches[Math.floor(random()*searches.length)]
      const cached=await cache?.read(term)
      if(cached?.length) return cached
      const slugs = new Set<string>()
      // The first page of a broad search can contain no catalogued titles.
      // One focused search gives those weeks a second chance within the quota.
      const focused = ['korvstroganoff','citronkyckling']
      const terms = [term, focused[Math.floor(random()*focused.length)]]
      for(const query of terms) {
        const list=await get('recipes?'+new URLSearchParams({category:'huvudratt',q:query,limit:'35'}),'plan')
        if(!Array.isArray(list.data)) throw new ReceptApiError(502)
        for(const row of list.data){
          const {slug,title}=object(row)
          if(typeof slug==='string'&&slugPattern.test(slug)&&typeof title==='string'&&dishGroupOf({name:title})) slugs.add(slug)
        }
        if(slugs.size) break
      }
      const expiresAt=new Date(Date.now()+days*86400000).toISOString()
      const recipes:Recipe[]=[]
      for(const slug of [...slugs].slice(0,6)){
        try {
          const detail=await get('recipes/'+slug,'plan')
          const recipe=normalizeReceptApi(detail.data,slug,expiresAt)
          if(recipe) recipes.push(recipe)
        } catch(error) {
          if(error instanceof ReceptApiError&&error.status===410) {await onGone(slug);continue}
          if(error instanceof ReceptApiError&&error.status===401) throw error
          break
        }
      }
      if(recipes.length) await cache?.write(term,recipes)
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
