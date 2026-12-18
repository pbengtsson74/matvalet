import type { RecipePricing } from './pricing.ts'
export const days = ['Måndag', 'Tisdag', 'Onsdag', 'Torsdag', 'Fredag', 'Lördag', 'Söndag']
export const groups = ['Frukt och grönt', 'Kött och chark', 'Mejeri och ägg', 'Bröd', 'Skafferi', 'Frysvaror', 'Kryddor och smaksättning', 'Övrigt']
export const units = ['g', 'kg', 'ml', 'cl', 'dl', 'l', 'tsk', 'msk', 'st']
export const categories = ['Kyckling', 'Vegetariskt', 'Fläsk', 'Nöt', 'Fisk', 'Skaldjur']
export interface Ingredient { name: string; amount: number; unit: string; group: string }
export interface Recipe { external?: { slug:string; expiresAt:string; source:{name:string;url:string}; attribution:string; allergens:string[]; seasonings?:string[] }; externalUnavailable?: boolean; dishGroup?: string; catalogId?: string; catalogVersion?: number; name: string; description: string; minutes: number; portions: number; price: number; pricing?: RecipePricing; ingredients: Ingredient[]; steps: string[]; lunchbox: boolean|null; category: string; tags: string[] }
export interface Settings { maxPerPortion?: number; days: number[]; options: number; dinner: number; boxes: number; minutes: number; budget: boolean; exclude: string[]; avoidWeeks: number; release: number; ai: boolean }
export interface Preferences { avoid: string[]; allergies: string[]; favorites: string[] }
export const defaults: Settings = { days: [0,1,2,3], options: 3, dinner: 2, boxes: 2, minutes: 40, budget: true, exclude: ['fisk','skaldjur','bönor'], avoidWeeks: 3, release: 4, ai: true }
export const emptyPreferences: Preferences = { avoid: [], allergies: [], favorites: [] }
export interface Proposal { id: string; day: number; slot: number; recipe: Recipe }
export interface Meal { customName?: string; day: number; proposal: string; portions: number; reason: string; decider?: string }
export interface Item extends Ingredient { purchasedAmount?: number; purchasedUnit?: string; carriedPurchased?: boolean; key: string; checked?: boolean; home?: boolean; deleted?: boolean; changed?: boolean; manual?: boolean }
export const canonical = (value: string) => value.normalize('NFKC').toLocaleLowerCase('sv-SE').trim().replace(/\s+/g,' ')
const aliases: Record<string,string> = { kycklingfiléer:'kycklingfilé', kycklingfile:'kycklingfilé', potatisar:'potatis', morötter:'morot', vitlöksklyfta:'vitlök', vitlöksklyftor:'vitlök', ägg:'ägg', citroner:'citron', 'gula lökar':'gul lök', 'röda lökar':'rödlök' }
const conversions: Record<string,[string,number]> = { g:['g',1], kg:['g',1000], ml:['ml',1], cl:['ml',10], dl:['ml',100], l:['ml',1000], liter:['ml',1000], tsk:['ml',5], msk:['ml',15], st:['st',1], styck:['st',1] }
export const rounded = (n: number) => Math.round(n * 10000) / 10000
export function scale(recipe: Recipe, portions: number) {
  return recipe.ingredients.map(i => ({...i,amount:rounded(i.amount * portions / recipe.portions)}))
}
export function groceries(meals: Meal[], proposals: Proposal[], previous: Item[] = [], preservePurchases = false): Item[] {
  const sums = new Map<string,Item>()
  for (const meal of meals) {
    if(meal.customName) continue
    const proposal = proposals.find(p => p.id === meal.proposal)
    if (!proposal) continue
    for (const i of scale(proposal.recipe, meal.portions)) {
      const name = aliases[canonical(i.name)] ?? canonical(i.name)
      const [unit,factor] = conversions[canonical(i.unit)] ?? [canonical(i.unit),1]
      const key = name + ':' + unit
      const item = sums.get(key) ?? { ...i, amount: 0, name, key, unit }
      item.amount = rounded(item.amount + i.amount * factor)
      sums.set(key,item)
    }
  }
  const comparable=(amount:number,unit:string)=>amount*(conversions[unit]?.[1]??1)
  return [...sums.values()].map<Item>(item => {
    const old = previous.find(i => i.key === item.key)
    if (item.amount >= 1000 && ['g','ml'].includes(item.unit)) {
      item = {...item, amount: rounded(item.amount / 1000), unit: item.unit === 'g' ? 'kg' : 'l'}
    }
    const same = old?.amount === item.amount && old?.unit === item.unit
    const purchasedAmount=old?.purchasedAmount??old?.amount
    const purchasedUnit=old?.purchasedUnit??old?.unit
    const needed=comparable(item.amount,item.unit)
    const covered=!!old?.checked&&(preservePurchases||old.carriedPurchased||old.purchasedAmount!==undefined)
      &&purchasedAmount!==undefined&&purchasedUnit!==undefined&&comparable(purchasedAmount,purchasedUnit)>=needed
    return {...item,checked:covered||same&&old?.checked,
      ...(covered?{purchasedAmount,purchasedUnit}:{}),
      home:(same||preservePurchases&&old&&comparable(old.amount,old.unit)>=needed)&&old?.home,
      deleted:same&&old?.deleted,changed:old?!same||old.changed:false}
  }).concat(previous.flatMap(i=>{
    if(i.manual) return [i]
    if(!sums.has(i.key)&&i.checked&&!i.deleted&&(preservePurchases||i.carriedPurchased)) {
      return [{...i,amount:i.purchasedAmount??i.amount,unit:i.purchasedUnit??i.unit,carriedPurchased:true,changed:false}]
    }
    return []
  }))
}
export function weekAt(now = new Date(), release = 4) {
  const parts = new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Stockholm',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now)
  const part = (key: string) => Number(parts.find(p => p.type === key)?.value)
  const date = new Date(Date.UTC(part('year'), part('month') - 1, part('day')))
  const day = (date.getUTCDay()+6)%7
  date.setUTCDate(date.getUTCDate()-day+(day>=release?7:0))
  return date.toISOString().slice(0,10)
}
export function dateAt(start: string, day: number) {
  const d = new Date(start+'T12:00:00Z')
  d.setUTCDate(d.getUTCDate()+day)
  return d
}
export function mondayOf(date: string) {
  const d=dateAt(date,0)
  return dateAt(date,-((d.getUTCDay()+6)%7)).toISOString().slice(0,10)
}
export function isoWeek(start: string) {
  const d = dateAt(start, 3)
  const year = d.getUTCFullYear()
  return { year, week: Math.floor((+d - Date.UTC(year,0,1))/604800000)+1 }
}
export function decide(proposals: Proposal[], votes: Record<string,Record<number,string>>, members: string[], next: number) {
  const meals: Meal[] = []
  for (const day of [...new Set(proposals.map(p => p.day))].sort((a,b)=>a-b)) {
    const options = proposals.filter(p=>p.day===day).sort((a,b)=>a.slot-b.slot)
    const count = (id: string) => Object.values(votes).filter(v=>v[day]===id).length
    const highest = Math.max(...options.map(p=>count(p.id)))
    const tied = options.filter(p=>count(p.id)===highest)
    let winner = tied[0]
    let decider: string | undefined
    if (highest && tied.length>1) {
      for (let offset=0;offset<members.length;offset++) {
        const index = (next+offset)%members.length
        const preferred = tied.find(p=>p.id===votes[members[index]]?.[day])
        if (preferred) { winner=preferred; decider=members[index]; next=(index+1)%members.length; break }
      }
    }
    meals.push({day,proposal:winner.id,portions:winner.recipe.portions,reason:highest ? decider ? 'Utslagsröst' : 'Flest röster' : 'Automatiskt vald',decider})
  }
  return {meals,next}
}
