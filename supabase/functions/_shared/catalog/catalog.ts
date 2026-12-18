import { canonical, categories, groups, scale, units, type Ingredient, type Recipe } from '../domain.ts'
import { hasInternalPrice, normalizeQuantity, priceAliases, priceKey, recipePricing } from '../pricing.ts'
import { recipeRestrictionText, recipeTextRestrictionKeys, type RestrictionRecipe } from '../recipes.ts'
import own from './own-recipes.json' with { type: 'json' }

const ownLicense = 'Matvalets egen reservsamling. Godkänd för Matvalets interna pilot.'
const bookLicense = 'CC BY-SA 4.0'
const article = 'https://sv.wikibooks.org/wiki/Kokboken/Pannkaka'
const bookRevision = 'https://sv.wikibooks.org/w/index.php?title=Kokboken%2FPannkaka&oldid=21243'

export const sources = {
  matvalet: {name:'Matvalets reservsamling', license:ownLicense, url:'', licenseUrl:'', credit:'Matvalets befintliga receptsamling'},
  eget: {name:'Matvalets egna vardagsrecept',license:'Matvalets originalrecept för katalogen och förhandsvisningen.',url:'',licenseUrl:'',credit:'Matvalet'},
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
  'rökt lax':{contains:['fisk']},'laxfilé':{contains:['fisk']},'vetemjöl':{contains:['gluten']},'couscous':{contains:['gluten']},
  pasta:{contains:['gluten'],check:['ägg']},
  tortillabröd:{contains:['gluten'],check:['soja','mjölk','sesam']},
  falukorv:{check:['mjölk','soja','senap','gluten']},
  'selleri':{contains:['selleri']},'rotselleri':{contains:['selleri']},'tahini':{contains:['sesam']},'sesamfrön':{contains:['sesam']},
  'jordnötssmör':{contains:['jordnötter']},'jordnötter':{contains:['jordnötter']},
  'sojasås':{contains:['soja','gluten']},'tofu':{contains:['soja']},
  'senap':{contains:['senap'],check:['sulfiter']},'dijonsenap':{contains:['senap'],check:['sulfiter']},
  'gnocchi':{contains:['gluten'],check:['ägg','mjölk']},'risoni':{contains:['gluten'],check:['ägg']},
  'lasagneplattor':{contains:['gluten'],check:['ägg']},'pizzadeg':{contains:['gluten'],check:['mjölk','soja']},
  'surdegsbröd':{contains:['gluten'],check:['sesam']},'pitabröd':{contains:['gluten'],check:['sesam','mjölk']},
  'hamburgerbröd':{contains:['gluten'],check:['ägg','mjölk','sesam','soja']},
  'ströbröd':{contains:['gluten'],check:['mjölk','ägg']},'panko':{contains:['gluten'],check:['mjölk','ägg','soja']},
  'bulgur':{contains:['gluten']},'havregryn':{contains:['gluten']},'matvete':{contains:['gluten']},'risnudlar':{check:['gluten']},
  'fetaost':{contains:['mjölk']},'mozzarella':{contains:['mjölk']},'crème fraîche':{contains:['mjölk']},
  'parmesan':{contains:['mjölk'],check:['ägg']},
  'stekfläsk':{check:['soja','mjölk']},'rårörda lingon':{},'bacon':{check:['soja','mjölk']},'skinka':{check:['soja','mjölk','senap']},
  'chorizo':{check:['gluten','mjölk','soja','senap','selleri','sulfiter']},
  'röd currypasta':{check:['kräftdjur','skaldjur','fisk','soja','gluten','selleri','senap','jordnötter']},
  'torskfilé':{contains:['fisk']},'sejfilé':{contains:['fisk']},'sardiner':{contains:['fisk']},'makrill':{contains:['fisk']},
  'räkor':{contains:['kräftdjur','skaldjur'],check:['sulfiter']},
  'torkade aprikoser':{check:['sulfiter']},'russin':{check:['sulfiter']},'vinäger':{check:['sulfiter']},'oliver':{check:['sulfiter']},
  'apelsin':{},'basilika':{},'hirs':{},'mango':{},'pepparrot':{},'päron':{},'rosmarin':{},'rödkål':{},
  'sparris':{},'korngryn':{contains:['gluten']},'surkål':{check:['sulfiter']},'torkade plommon':{check:['sulfiter']},
  'ananas':{},'aubergine':{},'blandfärs':{},'blomkål':{},'butternutpumpa':{},'chiliflakes':{},'dill':{},
  'fläskfilé':{},'fläskfärs':{},'fläskkarré':{},'fläskkotlett':{},'gröna linser':{},'grönkål':{},'gurkmeja':{},
  'honung':{},'ingefära':{},'kanel':{},'kidneybönor':{},'kikärter':{},'kokosmjölk':{},'koriander':{},'kycklingfärs':{},
  'kycklinglårfilé':{},'kålrot':{},'lime':{},'lövbiff':{},'majs':{},'majsmjöl':{},'palsternacka':{},'persilja':{},
  'polenta':{},'purjolök':{},'quinoa':{},'risottoris':{},'röda linser':{},'rödbeta':{},'rödlök':{},'sallad':{},
  'salvia':{},'solrosfrön':{},'spiskummin':{},'svarta bönor':{},'svartpeppar':{},'sötpotatis':{},'timjan':{},
  'tomat':{},'vita bönor':{},'zucchini':{},'äpple':{},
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
  if(entry.image!=='none'&&(entry.image!=='local-category'||entry.source==='wikibooks')) errors.push('Bilden saknar godkänd rättighetskälla.')
  if(!text(recipe.name)||!text(recipe.description)||!text(entry.note)||!categories.includes(recipe.category)) errors.push('Namn, beskrivning, kategori eller granskningsanteckning saknas.')
  if(!Number.isInteger(recipe.portions)||recipe.portions<1||recipe.portions>30) errors.push('Ogiltigt portionsantal.')
  if(!Number.isInteger(recipe.minutes)||recipe.minutes<1||recipe.minutes>240) errors.push('Ogiltig tillagningstid.')
  if(recipe.steps.length<2||recipe.steps.some(step=>!text(step))) errors.push('Tillagningssteg saknas eller är ogiltiga.')
  if(!recipe.ingredients.length||recipe.ingredients.some(i=>!text(i.name)||!groups.includes(i.group)||!units.includes(canonical(i.unit))||!normalizeQuantity(i.amount,i.unit)||i.amount>10000)) errors.push('Ogiltig ingrediens, mängd eller enhet.')
  if(recipe.ingredients.some(ingredient=>!hasInternalPrice(ingredient))) errors.push('Minst en ingrediens saknar internt pris i angiven enhet.')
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

// A bean exclusion preserves the conservative treatment of soy, chickpeas and
// their derivatives at finalization. Peas, lentils and peanuts are legumes too.
export const restrictionPolicyVersion=1
export const strictAliases:Record<string,string> = {
  ...priceAliases,
  laktos:'mjölk',mjölkprotein:'mjölk',mjölkprodukter:'mjölk',komjölk:'mjölk',laktosintolerans:'mjölk',
  celiaki:'gluten',glutenintolerans:'gluten',sojaallergi:'soja',jordnötsallergi:'jordnötter',jordnöt:'jordnötter',
  skaldjursallergi:'skaldjur',svaveldioxid:'sulfiter',sulfit:'sulfiter',nötallergi:'nötter',trädnötter:'nötter',
}

export function classifyRestrictions(recipe:RestrictionRecipe) {
  const review=allergenReview(recipe.ingredients)
  const text=recipeRestrictionText(recipe)
  const keys=new Set([...recipe.ingredients.map(i=>priceKey(i.name)),...review.contains,...review.verify,...recipeTextRestrictionKeys(text)])
  if([...keys].some(key=>/bönor|kikärter|soja|tofu/.test(key))) keys.add('bönor')
  if([...keys].some(key=>/bönor|kikärter|linser|ärtor|jordnöt|soja|tofu/.test(key))) keys.add('baljväxter')
  if(keys.has('jordnötter')) keys.add('nötter')
  if(recipe.category==='Fisk') keys.add('fisk')
  if(recipe.category==='Skaldjur') keys.add('skaldjur')
  return {keys:[...keys].sort(),text,reviewed:recipe.ingredients.length>0&&review.unknown.length===0}
}

export function strictTerm(value:string) {
  const term=canonical(value).replace(/^(?:allergi mot |intolerans mot )/,'')
  return Object.hasOwn(strictAliases,term)?strictAliases[term]:term.replace(/allergi$/,'')
}

export function restrictionMatches(entry:CatalogEntry, exclusions:string[]) {
  const {keys,text,reviewed}=classifyRestrictions(entry.recipe)
  const words=text.split(/[^\p{L}\p{M}]+/u)
  return exclusions.map(canonical).filter(Boolean).filter(value=>{
    const term=strictTerm(value)
    return term&&(!reviewed||keys.includes(term)||words.some(word=>word.startsWith(term))||(term.includes(' ')&&text.includes(term)))
  })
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
