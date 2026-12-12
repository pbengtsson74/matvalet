import { canonical, categories, groups, scale, units, type Ingredient, type Recipe } from '../../supabase/functions/_shared/domain.ts'
import { normalizeQuantity, priceKey, recipePricing } from '../../supabase/functions/_shared/pricing.ts'
import own from './own-recipes.json'

const ownLicense = 'Matvalets egen reservsamling. Godkänd för Matvalets interna pilot.'
const bookLicense = 'CC BY-SA 4.0'
const article = 'https://sv.wikibooks.org/wiki/Kokboken/Pannkaka'
const bookRevision = 'https://sv.wikibooks.org/w/index.php?title=Kokboken%2FPannkaka&oldid=21243'

export const sources = {
  matvalet: {name:'Matvalets reservsamling', license:ownLicense, url:'', licenseUrl:'', credit:'Matvalets befintliga receptsamling'},
  wikibooks: {
    name:'Wikibooks Kokboken', license:bookLicense, url:article,
    licenseUrl:'https://creativecommons.org/licenses/by-sa/4.0/',
    credit:'Kokboken/Pannkaka, Wikibooks medverkande, revision 21243.',
  },
}

export type ReviewState = 'approved'|'pending'|'rejected'|'withdrawn'
export interface CatalogEntry {
  id:string
  dishGroup:string
  version:number
  source:keyof typeof sources
  sourceRevision:string
  reviewedAt:string
  status:ReviewState
  image:'local-category'|'none'
  note:string
  recipe:Omit<Recipe,'price'|'pricing'>
}

export const catalog: CatalogEntry[] = [
  ...own.map((entry):CatalogEntry=>({
    ...entry,source:'matvalet',sourceRevision:'2bb2764',reviewedAt:'2026-12-12',status:'approved',image:'local-category',
  })),
  {
    id:'wikibooks-5887',dishGroup:'tunna-pannkakor',version:1,source:'wikibooks',sourceRevision:bookRevision,
    reviewedAt:'2026-12-12',status:'approved',image:'none',
    note:'Bearbetad från revision 21243. Mängder har strukturerats, 50 g smör fördelas mellan smet och stekning, och 35 minuter är Matvalets uppskattning. Serveringsförslag och källans bilder ingår inte.',
    recipe:{
      name:'Tunna pannkakor',description:'Pannkakor på mjölk, vetemjöl och ägg.',portions:4,minutes:35,category:'Vegetariskt',
      tags:['Pannkakor'],lunchbox:true,
      ingredients:[
        {name:'mjölk',amount:8,unit:'dl',group:'Mejeri och ägg'},
        {name:'vetemjöl',amount:4,unit:'dl',group:'Skafferi'},
        {name:'ägg',amount:4,unit:'st',group:'Mejeri och ägg'},
        {name:'salt',amount:1,unit:'tsk',group:'Kryddor och smaksättning'},
        {name:'smör',amount:50,unit:'g',group:'Mejeri och ägg'},
      ],
      steps:[
        'Smält smöret och spara lite till stekpannan. Vispa ihop mjölk, vetemjöl, ägg, salt och resten av smöret.',
        'Hetta upp stekpannan med lite av det sparade smöret. Häll i ungefär en deciliter smet och fördela den i pannan.',
        'Vänd när smeten har stelnat och stek den andra sidan. Upprepa tills smeten är slut.',
      ],
    },
  },
]

interface IngredientReview { contains?:string[]; check?:string[] }
const reviewedIngredients: Record<string,IngredientReview> = {
  'kycklingfilé':{},'fläskytterfilé':{},'nötfärs':{},'ris':{},'potatis':{},'krossade tomater':{},'gul lök':{},'vitlök':{},
  'citron':{},'broccoli':{},'paprika':{},'paprikapulver':{},'oregano':{},'rapsolja':{},'salt':{},'vatten':{},
  'vitkål':{},'morot':{},'spenat':{},'champinjoner':{},'gurka':{},'gröna ärtor':{},
  'matlagningsgrädde':{contains:['mjölk']},'riven ost':{contains:['mjölk']},
  'naturell yoghurt':{contains:['mjölk']},'halloumi':{contains:['mjölk']},
  'mjölk':{contains:['mjölk']},'smör':{contains:['mjölk']},'ägg':{contains:['ägg']},
  'laxfilé':{contains:['fisk']},'vetemjöl':{contains:['gluten']},'couscous':{contains:['gluten']},
  pasta:{contains:['gluten'],check:['ägg']},
  tortillabröd:{contains:['gluten'],check:['soja','mjölk','sesam']},
  falukorv:{check:['mjölk','soja','senap','gluten']},
  curry:{check:['senap','selleri','gluten']},
}

export function allergenReview(ingredients:Ingredient[]) {
  const checks=ingredients.map(i=>reviewedIngredients[priceKey(i.name)])
  const distinct=(values:string[])=>[...new Set(values)].sort((a,b)=>a.localeCompare(b,'sv'))
  return {
    contains:distinct(checks.flatMap(check=>check?.contains??[])),
    verify:distinct(checks.flatMap(check=>check?.check??[])),
    unknown:ingredients.filter((_,index)=>!checks[index]).map(ingredient=>ingredient.name),
  }
}

export function validateEntry(entry:CatalogEntry):string[] {
  const errors:string[]=[]
  const recipe=entry.recipe
  const text=(value:string)=>typeof value==='string'&&value.trim().length>0&&!/[<>]/.test(value)
  if(!/^[a-z0-9-]+$/.test(entry.id)||!/^[a-z0-9-]+$/.test(entry.dishGroup)) errors.push('Recept-ID eller rättgrupp saknas.')
  if(!Number.isInteger(entry.version)||entry.version<1) errors.push('Ogiltig version.')
  if(!Object.hasOwn(sources,entry.source)||!text(entry.sourceRevision)||!/^\d{4}-\d{2}-\d{2}$/.test(entry.reviewedAt)) errors.push('Källa, revision eller granskningsdatum saknas.')
  if(entry.source==='wikibooks'&&(entry.sourceRevision!==bookRevision||entry.id!=='wikibooks-5887')) errors.push('Wikibooks-revisionen saknar licenskontroll.')
  if(!['approved','pending','rejected','withdrawn'].includes(entry.status)) errors.push('Ogiltig granskningsstatus.')
  if(entry.image!=='none'&&(entry.image!=='local-category'||entry.source!=='matvalet')) errors.push('Bilden saknar godkänd rättighetskälla.')
  if(!text(recipe.name)||!text(recipe.description)||!text(entry.note)||!categories.includes(recipe.category)) errors.push('Namn, beskrivning, kategori eller granskningsanteckning saknas.')
  if(!Number.isInteger(recipe.portions)||recipe.portions<1||recipe.portions>30) errors.push('Ogiltigt portionsantal.')
  if(!Number.isInteger(recipe.minutes)||recipe.minutes<1||recipe.minutes>240) errors.push('Ogiltig tillagningstid.')
  if(recipe.steps.length<2||recipe.steps.some(step=>!text(step))) errors.push('Tillagningssteg saknas eller är ogiltiga.')
  if(!recipe.ingredients.length||recipe.ingredients.some(i=>!text(i.name)||!groups.includes(i.group)||!units.includes(canonical(i.unit))||!normalizeQuantity(i.amount,i.unit)||i.amount>10000)) errors.push('Ogiltig ingrediens, mängd eller enhet.')
  if(allergenReview(recipe.ingredients).unknown.length) errors.push('Minst en ingrediens saknar allergengranskning.')
  return errors
}

export function reviewTransition(state:ReviewState,next:ReviewState) {
  return (state==='pending'&&(next==='approved'||next==='rejected'))||(state==='approved'&&next==='withdrawn')
}

export function approvedRecipes(entries:CatalogEntry[]) {
  const latest=new Map<string,CatalogEntry>()
  for(const entry of entries){
    if(entry.status==='pending'||entry.status==='rejected') continue
    const previous=latest.get(entry.id)
    if(!previous||entry.version>previous.version) latest.set(entry.id,entry)
  }
  return [...latest.values()].filter(entry=>entry.status==='approved'&&!validateEntry(entry).length)
}

export function restrictionMatches(entry:CatalogEntry, exclusions:string[]) {
  const review=allergenReview(entry.recipe.ingredients)
  const names=[...entry.recipe.ingredients.map(i=>priceKey(i.name)),...review.contains,...review.verify]
  const aliases:Record<string,string>={laktos:'mjölk',mjölkprotein:'mjölk',komjölk:'mjölk',laktosintolerans:'mjölk',celiaki:'gluten',glutenintolerans:'gluten',sojaallergi:'soja'}
  return exclusions.map(value=>canonical(value)).filter(Boolean).filter(value=>names.includes(aliases[value]??priceKey(value)))
}

export function pilotRecipe(entry:CatalogEntry, portions:number) {
  const recipe={...entry.recipe,price:0}
  const ingredients=scale(recipe,portions)
  const pricing=recipePricing(ingredients)
  return {...recipe,portions,ingredients,pricing,price:pricing.total/portions}
}

export function ingredientLabel(i:Ingredient) {
  return i.name==='vitlök'&&i.unit==='st'?'vitlöksklyfta':i.name
}
