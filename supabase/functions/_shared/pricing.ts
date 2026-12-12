import { canonical, type Ingredient, type Recipe } from './domain.ts'

type Unit = 'kg'|'l'|'st'
export interface PricePoint { unit: Unit; sek: number; fetched: string; samples: number; area: 'local'|'national'; confirmed?: string }
export type PriceBook = Record<string,PricePoint>
export interface RecipePricing { total: number; updated: string|null; fallback: boolean; confirmed?: string|null; unknownConfirmation?: boolean; areas?: PricePoint['area'][] }
const base: Record<string,[Unit,number]> = {
  'kycklingfilé':['kg',119], 'nötfärs':['kg',139], 'fläskytterfilé':['kg',103], 'ägg':['st',3.3],
  'blandfärs':['kg',115], 'fläskfilé':['kg',155], 'vispgrädde':['l',90], 'crème fraîche':['kg',88], 'ost':['kg',105],
  'pasta':['kg',33], 'ris':['kg',45], 'potatis':['kg',18], 'krossade tomater':['kg',32],
  'gul lök':['kg',19], 'vitlök':['st',0.9], 'matlagningsgrädde':['l',65], 'morot':['kg',20],
  'paprika':['st',13], 'broccoli':['kg',56], 'riven ost':['kg',119], 'citron':['st',7],
  'tortillabröd':['st',3.5], 'spenat':['kg',112], 'champinjoner':['kg',72], 'halloumi':['kg',155],
  'vitkål':['kg',19], 'naturell yoghurt':['l',32], 'couscous':['kg',48], 'falukorv':['kg',67],
  'laxfilé':['kg',195], 'gröna ärtor':['kg',39], 'gurka':['st',16], 'mjölk':['l',16],
  'vetemjöl':['kg',21], 'curry':['kg',540], 'paprikapulver':['kg',530], 'oregano':['kg',730],
  'rapsolja':['l',45], 'salt':['kg',17], 'vatten':['l',0],
}
const aliases: Record<string,string> = {
  kycklingfile:'kycklingfilé', kycklingfiléer:'kycklingfilé', kyckling:'kycklingfilé',
  fläskfile:'fläskfilé', 'creme fraiche':'crème fraîche', potatisar:'potatis', tomatkross:'krossade tomater', lökar:'gul lök',
  vitlöksklyfta:'vitlök', vitlöksklyftor:'vitlök', morötter:'morot', citroner:'citron',
  grädde:'matlagningsgrädde', yoghurt:'naturell yoghurt', solrosolja:'rapsolja',
}
const massByLitre: Record<string,number> = {'crème fraîche':1,ris:0.83,vetemjöl:0.60,couscous:0.80,curry:0.43,paprikapulver:0.52,oregano:0.16,salt:1.2}
const massByPiece: Record<string,number> = {'gul lök':0.12,morot:0.09,potatis:0.10,broccoli:0.25}
const groups: Record<string,[number,number,number]> = {
  'Frukt och grönt':[39,25,8], 'Kött och chark':[130,110,24], 'Mejeri och ägg':[82,32,5],
  Bröd:[70,65,4], Skafferi:[55,48,7], Frysvaror:[70,70,12], 'Kryddor och smaksättning':[420,100,6],
}
export function normalizeQuantity(amount:number, unit:string): [number,Unit]|null {
  const conversion:Record<string,[number,Unit]>={
    g:[0.001,'kg'], kg:[1,'kg'], ml:[0.001,'l'], cl:[0.01,'l'], dl:[0.1,'l'], liter:[1,'l'], l:[1,'l'],
    tsk:[0.005,'l'], msk:[0.015,'l'], st:[1,'st'], styck:[1,'st'], stycken:[1,'st'], styckvis:[1,'st'],
  }
  const normalized=conversion[canonical(unit)]
  if(!normalized||!Number.isFinite(amount)||amount<=0) return null
  return [amount*normalized[0],normalized[1]]
}

export function priceKey(name:string) {
  const key=canonical(name)
  return aliases[key]??key
}

const common = [
  'nötfärs','blandfärs','kycklingfilé','fläskfilé','falukorv','potatis','ris','pasta',
  'gul lök','morot','vispgrädde','crème fraîche','mjölk','ost','ägg','krossade tomater',
]
export const priceInputs=[
  ...common.map(name=>[name,base[name]] as const),
  ...Object.entries(base).filter(([name])=>name!=='vatten'&&!common.includes(name)),
]

function toUnit(quantity:number, unit:Unit, target:Unit, name:string): number|null {
  if(unit===target) return quantity
  if(unit==='l'&&target==='kg'&&massByLitre[name]) return quantity*massByLitre[name]
  if(unit==='st'&&target==='kg'&&massByPiece[name]) return quantity*massByPiece[name]
  return null
}

function ingredientCost(ingredient:Ingredient, book:PriceBook): {sek:number;point?:PricePoint;fallback:boolean} {
  const name=priceKey(ingredient.name)
  const normalized=normalizeQuantity(ingredient.amount,ingredient.unit)
  if(!normalized) return {sek:0,fallback:true}
  const [quantity, unit]=normalized
  if(name==='vatten') return {sek:0,fallback:false}
  const point=book[name]
  if(point) {
    const amount=toUnit(quantity,unit,point.unit,name)
    if(amount!==null) return {sek:amount*point.sek,point,fallback:false}
  }
  const baseline=base[name]
  if(baseline) {
    const amount=toUnit(quantity,unit,baseline[0],name)
    if(amount!==null) return {sek:amount*baseline[1],fallback:true}
  }
  const generic=groups[ingredient.group]??[65,55,7]
  return {sek:quantity*generic[unit==='kg'?0:unit==='l'?1:2],fallback:true}
}
export function recipePricing(ingredients:Ingredient[], book:PriceBook={}): RecipePricing {
  const rows=ingredients.map(i=>ingredientCost(i,book))
  const points=rows.flatMap(row=>row.point?[row.point]:[])
  const dates=points.map(point=>point.fetched).sort()
  const confirmed=points.flatMap(point=>point.confirmed?[point.confirmed]:[]).sort()
  return {total:Math.round(rows.reduce((sum,row)=>sum+row.sek,0)*100)/100,
    updated:dates[0]??null,fallback:rows.some(row=>row.fallback),
    confirmed:confirmed[0]??null,unknownConfirmation:points.some(point=>!point.confirmed),
    areas:[...new Set(points.map(point=>point.area))],
  }
}

export function priceRecipe(recipe:Recipe, book:PriceBook={}): Recipe {
  const pricing=recipePricing(recipe.ingredients,book)
  return {...recipe,pricing,price:pricing.total/recipe.portions}
}

export function recipeCost(recipe:Recipe, portions:number) {
  return recipe.pricing ? recipe.pricing.total*portions/recipe.portions : recipe.price*portions
}

export function priceIsStale(date:string, now=Date.now()) {
  return now-Date.parse(date)>8*86400000
}
