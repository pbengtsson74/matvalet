import { categories, dateAt, type Recipe } from '../domain.ts'

export const frequencies = {
  often:'Ofta', sometimes:'Ibland', weekly:'Max 1 gång per vecka',
  fortnightly:'Max 1 gång per 14 dagar', monthly:'Max 1 gång per månad', never:'Aldrig',
} as const
export const categoryLabels:Record<string,string> = {Nöt:'Nötkött',Fläsk:'Fläskkött'}
type Frequency=keyof typeof frequencies
export type MealPreferences=Record<string,Frequency>
const windows:Partial<Record<Frequency,number>>={weekly:7,fortnightly:14,monthly:30}
export const defaultMealPreferences:MealPreferences=Object.fromEntries(categories.map(category=>[category,'sometimes']))
export const ownerMealPreferences:MealPreferences={
  Kyckling:'often',Nöt:'often',Fläsk:'often',Vegetariskt:'fortnightly',Fisk:'never',Skaldjur:'never',
}
export function validMealPreferences(value:unknown):value is MealPreferences {
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==categories.length) return false
  return categories.every(category=>{
    const frequency=(value as Record<string,unknown>)[category]
    return typeof frequency==='string'&&Object.hasOwn(frequencies,frequency)
  })
}

export type DatedMeal = {date:string;category:Recipe['category']}
type Offer={day:number;recipe:Pick<Recipe,'category'>}
export type MealPlanLimits = {start:string;preferences:MealPreferences;finalized:DatedMeal[]}

export const mealDate=(start:string,day:number)=>dateAt(start,day).toISOString().slice(0,10)
export const datedOffers=(start:string,offers:Offer[])=>offers.map(offer=>({date:mealDate(start,offer.day),category:offer.recipe.category}))

export function allowsMeal(preferences:MealPreferences,meal:DatedMeal,others:DatedMeal[],shareDate=false) {
  const frequency=preferences[meal.category]
  if(frequency==='never') return false
  const days=windows[frequency]
  if(!days) return true
  const date=Date.parse(meal.date)
  return !others.some(other=>other.category===meal.category&&(!shareDate||other.date!==meal.date)
    &&Math.abs(date-Date.parse(other.date))<days*86400000)
}

export function acceptsOffers(limits:MealPlanLimits,offers:Offer[]) {
  const dates=datedOffers(limits.start,offers)
  return dates.every(meal=>allowsMeal(limits.preferences,meal,limits.finalized)&&allowsMeal(limits.preferences,meal,dates,true))
}

export function assertMeals(limits:MealPlanLimits,offers:Offer[]) {
  const dates=datedOffers(limits.start,offers)
  if(dates.some((meal,index)=>!allowsMeal(limits.preferences,meal,[...limits.finalized,...dates.filter((_,i)=>i!==index)]))) {
    throw new Error('Middagen skulle överskrida hushållets matpreferenser. Kontrollera matsedlarna för närliggande veckor eller välj en annan rätt.')
  }
}

export function availableOffers<T extends Offer>(limits:MealPlanLimits,offers:T[]) {
  const available:T[]=[]
  const reserved:DatedMeal[]=[]
  for(const offer of offers){
    const meal={date:mealDate(limits.start,offer.day),category:offer.recipe.category}
    if(!allowsMeal(limits.preferences,meal,limits.finalized)||!allowsMeal(limits.preferences,meal,reserved,true)) continue
    reserved.push(meal)
    available.push(offer)
  }
  return available
}
