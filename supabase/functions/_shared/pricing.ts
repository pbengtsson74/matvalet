import { canonical, type Ingredient, type Meal, type Proposal, type Recipe } from './domain.ts'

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
// Internal estimates for the catalog. Keep external price collection on the existing input list.
const catalogBase: Record<string,[Unit,number]> = {
  'apelsin':['st',7],'basilika':['kg',425],'hirs':['kg',65],'mango':['kg',58],'pepparrot':['kg',169],
  'päron':['kg',37],'rosmarin':['kg',480],'rödkål':['kg',25],'sparris':['kg',115],'korngryn':['kg',39],
  'surkål':['kg',60],'torkade plommon':['kg',115],'ananas':['kg',54],'aubergine':['kg',44],'bacon':['kg',121],'blomkål':['kg',42],'bulgur':['kg',38],
  'butternutpumpa':['kg',32],'chiliflakes':['kg',680],'chorizo':['kg',115],'dijonsenap':['kg',100],
  'dill':['kg',310],'fetaost':['kg',126],'fläskfärs':['kg',96],'fläskkarré':['kg',110],'fläskkotlett':['kg',105],
  'gnocchi':['kg',59],'gröna linser':['kg',62],'grönkål':['kg',68],'gurkmeja':['kg',570],
  'hamburgerbröd':['st',5.5],'havregryn':['kg',24],'honung':['kg',110],'ingefära':['kg',103],
  'jordnötssmör':['kg',107],'jordnötter':['kg',86],'kanel':['kg',560],'kidneybönor':['kg',52],'kikärter':['kg',53],
  'kokosmjölk':['l',46],'koriander':['kg',415],'kycklingfärs':['kg',110],'kycklinglårfilé':['kg',128],
  'kålrot':['kg',24],'lasagneplattor':['kg',49],'lime':['st',6],'lövbiff':['kg',220],'majs':['kg',48],
  'majsmjöl':['kg',53],'makrill':['kg',99],'matvete':['kg',63],'mozzarella':['kg',116],'oliver':['kg',141],
  'palsternacka':['kg',34],'panko':['kg',105],'parmesan':['kg',235],'persilja':['kg',350],'pitabröd':['st',5],
  'pizzadeg':['kg',67],'polenta':['kg',66],'purjolök':['kg',49],'quinoa':['kg',87],'risnudlar':['kg',77],
  'risoni':['kg',63],'risottoris':['kg',66],'rotselleri':['kg',38],'russin':['kg',98],'räkor':['kg',180],
  'röd currypasta':['kg',185],'stekfläsk':['kg',130],'rårörda lingon':['l',130],'rökt lax':['kg',360],'röda linser':['kg',47],'rödbeta':['kg',24],'rödlök':['kg',29],'sallad':['kg',89],
  'salvia':['kg',435],'sardiner':['kg',142],'sejfilé':['kg',92],'selleri':['kg',48],'senap':['kg',74],
  'sesamfrön':['kg',123],'skinka':['kg',112],'smör':['kg',111],'sojasås':['l',83],'solrosfrön':['kg',65],
  'spiskummin':['kg',630],'ströbröd':['kg',47],'surdegsbröd':['kg',75],'svarta bönor':['kg',56],
  'svartpeppar':['kg',650],'sötpotatis':['kg',39],'tahini':['kg',144],'timjan':['kg',740],'tofu':['kg',98],
  'tomat':['kg',47],'torkade aprikoser':['kg',140],'torskfilé':['kg',165],'vinäger':['l',57],
  'vita bönor':['kg',52],'zucchini':['kg',42],'äpple':['kg',31],
}
export const priceAliases: Record<string,string> = {
  kycklingfile:'kycklingfilé', kycklingfiléer:'kycklingfilé', kyckling:'kycklingfilé',
  fläskfile:'fläskfilé', 'creme fraiche':'crème fraîche', potatisar:'potatis', tomatkross:'krossade tomater', lökar:'gul lök',
  vitlöksklyfta:'vitlök', vitlöksklyftor:'vitlök', morötter:'morot', citroner:'citron',
  grädde:'matlagningsgrädde', yoghurt:'naturell yoghurt', solrosolja:'rapsolja',
}
const massByLitre: Record<string,number> = {'crème fraîche':1,ris:0.83,vetemjöl:0.60,couscous:0.80,curry:0.43,paprikapulver:0.52,oregano:0.16,salt:1.2,smör:0.91}
const massByPiece: Record<string,number> = {'gul lök':0.12,morot:0.09,potatis:0.10,broccoli:0.25,tomat:0.12,rödlök:0.10}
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
  return priceAliases[key]??key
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

export function hasInternalPrice(ingredient:Ingredient) {
  const name=priceKey(ingredient.name)
  const quantity=normalizeQuantity(ingredient.amount,ingredient.unit)
  const baseline=base[name]??catalogBase[name]
  return !!quantity&&!!baseline&&toUnit(...quantity,baseline[0],name)!==null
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
  const baseline=base[name]??catalogBase[name]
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

export function mealEstimate(meals:Meal[],proposals:Proposal[]) {
  let total=0
  let known=0
  for(const meal of meals) {
    if(meal.customName) continue
    const recipe=proposals.find(p=>p.id===meal.proposal)?.recipe
    if(!recipe||recipe.externalUnavailable) continue
    total+=recipeCost(recipe,meal.portions)
    known++
  }
  return {total,known,count:meals.length}
}
