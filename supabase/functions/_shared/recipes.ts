import { priceRecipe, type PriceBook } from './pricing.ts'
import { canonical, categories, groups, units, type Ingredient, type Preferences, type Recipe, type Settings } from './domain.ts'

const ingredient = (name: string, amount: number, unit: string, group: number): Ingredient => ({name, amount, unit, group:groups[group]})
const pantry = {
  chicken: ingredient('kycklingfilé',500,'g',1), mince:ingredient('nötfärs',400,'g',1), pork:ingredient('fläskytterfilé',500,'g',1),
  egg:ingredient('ägg',6,'st',2), pasta:ingredient('pasta',350,'g',4), rice:ingredient('ris',3,'dl',4), potato:ingredient('potatis',800,'g',0),
  tomato:ingredient('krossade tomater',400,'g',4), onion:ingredient('gul lök',1,'st',0), garlic:ingredient('vitlök',2,'st',0),
  cream:ingredient('matlagningsgrädde',2,'dl',2), carrot:ingredient('morot',300,'g',0), pepper:ingredient('paprika',2,'st',0),
  greens:ingredient('broccoli',300,'g',0), cheese:ingredient('riven ost',120,'g',2), lemon:ingredient('citron',1,'st',0),
  bread:ingredient('tortillabröd',8,'st',3), spinach:ingredient('spenat',100,'g',0), mushroom:ingredient('champinjoner',300,'g',0),
  halloumi:ingredient('halloumi',400,'g',2), cabbage:ingredient('vitkål',300,'g',0), yoghurt:ingredient('naturell yoghurt',2,'dl',2),
  couscous:ingredient('couscous',3,'dl',4), sausages:ingredient('falukorv',500,'g',1), salmon:ingredient('laxfilé',500,'g',1),
  peas:ingredient('gröna ärtor',200,'g',5), cucumber:ingredient('gurka',1,'st',0), milk:ingredient('mjölk',5,'dl',2), flour:ingredient('vetemjöl',3,'dl',4),
  curry:ingredient('curry',2,'tsk',6), paprika:ingredient('paprikapulver',2,'tsk',6), oregano:ingredient('oregano',2,'tsk',6),
  oil:ingredient('rapsolja',1,'msk',4), salt:ingredient('salt',0.5,'tsk',6),
}
type PantryKey = keyof typeof pantry
type Entry = [string, string, number, number, number, PantryKey[], string[]]
const entries: Entry[] = [
  ['Krämig citronkyckling','Saftig kyckling och broccoli i en len citronsås, serverad med ris.',25,26,0,['chicken','lemon','cream','greens','rice'],['Koka riset enligt paketet. Dela broccolin i små buketter och strimla kycklingen.','Bryn kycklingen i oljan. Häll i grädde, citronsaft och salt. Låt sjuda tills kycklingen når 72 °C.','Koka broccolin i såsen de sista fyra minuterna och servera med riset.']],
  ['Tomatpasta med ugnsrostad paprika','Mjuk, rostad paprika gör tomatsåsen fyllig och söt.',30,17,1,['pasta','pepper','tomato','garlic','oregano','cheese'],['Dela paprikan och rosta den med oljan på 225 °C i 18 minuter. Koka pastan.','Hacka vitlöken och sjud den med tomat, oregano och salt i 10 minuter.','Skär paprikan i strimlor. Blanda med sås och pasta och toppa med ost.']],
  ['Tacopanna med nötfärs','En enkel tacofärs med frasiga grönsaker och sval yoghurt.',25,29,3,['mince','bread','cabbage','yoghurt','paprika','onion'],['Hacka löken och stek i oljan med färsen tills färsen är genomstekt. Krydda med paprika och salt.','Strimla kålen tunt och värm tortillabröden.','Fyll bröden med färs, kål och yoghurt.']],
  ['Kycklingwrap med krispig kål','Paprikakryddad kyckling och krispig kålsallad i mjukt bröd.',25,25,0,['chicken','bread','cabbage','yoghurt','paprika','lemon'],['Strimla kycklingen och stek i oljan med paprikapulver och salt till 72 °C.','Strimla kålen och blanda yoghurt med pressad citron.','Värm bröden och fyll med kål, kyckling och citronsås.']],
  ['Svamppasta med spenat','Stekta champinjoner och spenat i en krämig pastasås.',25,19,1,['pasta','mushroom','spinach','garlic','cream'],['Koka pastan. Skiva svampen och hacka vitlöken.','Stek svampen i olja tills den tagit färg. Tillsätt vitlök, grädde och salt och sjud i fem minuter.','Vänd ned spenat och pasta och värm i två minuter.']],
  ['Korvstroganoff med ris','En mild och krämig vardagsklassiker med paprika.',25,19,2,['sausages','rice','onion','tomato','cream','paprika'],['Koka riset enligt paketet. Strimla korven och hacka löken.','Bryn korv och lök i olja. Häll på tomater och grädde.','Krydda med paprika och salt, sjud i åtta minuter och servera med ris.']],
  ['Morotsbiffar med klyftpotatis','Gyllene morotsbiffar med kall citronsås och ugnspotatis.',40,16,1,['carrot','potato','egg','flour','yoghurt','lemon'],['Klyfta potatisen och rosta med hälften av oljan och salt på 225 °C i cirka 30 minuter.','Riv morötterna och blanda med ägg och mjöl. Klicka ut i panna och stek i resterande olja tills smeten stelnat och fått färg.','Rör ned citronsaft i yoghurten och servera med potatis och biffar.']],
  ['Kycklingcurry med morot','En mild currypanna med morot, grädde och ris.',30,24,0,['chicken','carrot','cream','rice','curry','onion'],['Koka riset. Hacka lök, skiva morot och dela kycklingen i bitar.','Fräs lök och curry i olja. Bryn kycklingen och tillsätt grädden och moroten.','Sjud tills moroten är mjuk och kycklingen når 72 °C. Smaka av med salt.']],
  ['Halloumi med citroncouscous','Frasig halloumi, färsk gurka och citronig couscous.',20,28,1,['halloumi','couscous','lemon','cucumber','yoghurt'],['Tillaga couscous enligt paketet och fluffa upp den med pressad citron.','Tärna gurkan. Skiva halloumin och stek den gyllene i olja.','Blanda couscous och gurka och servera med halloumi och yoghurt. Smaka av med salt.']],
  ['Pannbiff med lök och potatis','Saftiga pannbiffar med mjuk lök och kokt potatis.',35,27,3,['mince','egg','onion','potato','cream'],['Koka potatisen i saltat vatten. Skiva löken och stek mjuk i hälften av oljan.','Vispa ägget och blanda med nötfärs och salt. Forma åtta biffar och stek genomstekta i återstående olja.','Häll grädden över löken och låt sjuda i fem minuter. Servera biffarna med sås och potatis.']],
  ['Fläskfilépanna med champinjoner','Möra skivor fläsk och svamp i snabb gräddsås.',30,27,2,['pork','mushroom','cream','potato','onion'],['Koka potatisen. Skiva kött, svamp och lök.','Stek köttet i olja och lägg åt sidan. Stek svamp och lök i samma panna.','Tillsätt grädde, salt och kött. Sjud tills köttet når 70 °C och servera med potatis.']],
  ['Ägg- och potatispanna','Stekt potatis med paprika, lök och ägg.',30,15,1,['egg','potato','onion','pepper'],['Tärna potatisen smått och förkoka i saltat vatten i åtta minuter.','Hacka lök och paprika. Stek med avrunnen potatis i olja tills allt fått färg.','Knäck äggen i pannan och tillaga med lock tills vitan och gulan stelnat.']],
  ['Ostgratinerad broccolipasta','Broccoli och ostsås under en gyllene gratängyta.',35,20,1,['pasta','greens','cheese','cream','garlic'],['Sätt ugnen på 225 °C. Koka pastan två minuter kortare än anvisningen och lägg i broccolin de sista två minuterna.','Blanda grädde, pressad vitlök, salt och hälften av osten. Vänd ihop med avrunnen pasta och broccoli.','Häll i form, toppa med resten av osten och gratinera i 15 minuter.']],
  ['Citronlax med krispig broccoli','Ugnsbakad lax med lättrostad broccoli och potatis.',35,31,4,['salmon','greens','lemon','potato','yoghurt'],['Sätt ugnen på 225 °C. Klyfta potatisen och rosta i olja med salt i 20 minuter.','Lägg lax och broccoli på plåten. Pressa över citron och baka i cirka 12 minuter, tills laxen är genomlagad.','Servera med yoghurt smaksatt med lite citron.']],
  ['Köttfärssås med rivna morötter','Mjuk tomatsås med rivna morötter och oregano.',30,25,3,['mince','pasta','tomato','carrot','onion','oregano'],['Koka pastan. Hacka löken och riv moroten.','Stek lök och färs i olja tills färsen är genomstekt. Tillsätt morot, tomat, oregano och salt.','Låt såsen puttra i 15 minuter och servera med pastan.']],
  ['Halloumiwrap med morot','Gyllene halloumi och riven morot i varm tortilla.',20,26,1,['halloumi','bread','carrot','cabbage','yoghurt','lemon'],['Riv morötterna och strimla kålen. Blanda dem med citronsaft och salt.','Skiva halloumin och stek gyllene i olja.','Värm bröden och fyll med yoghurt, kålsallad och halloumi.']],
  ['Kycklingplåt med rostad potatis','Allt på en plåt med oregano och citron.',40,24,0,['chicken','potato','carrot','oregano','lemon'],['Sätt ugnen på 225 °C. Skär potatis och morötter i små klyftor, vänd med olja och salt och rosta i 15 minuter.','Dela kycklingen i jämnstora bitar och vänd med oregano och citron. Lägg på plåten.','Rosta cirka 18 minuter till, tills potatisen är mjuk och kycklingen når 72 °C.']],
  ['Äggstekt ris med ärtor','Lättstekt ris med morötter, ägg och gröna ärtor.',25,15,1,['rice','egg','peas','carrot','garlic'],['Koka riset. Tärna morot och hacka vitlök.','Stek morot och vitlök i olja. Tillsätt ärtor och nykokt ris.','Vispa äggen med salt. Häll i pannan och rör tills äggen stelnat helt.']],
  ['Paprikakorv med potatismos','Milt paprikastekt falukorv och ett klassiskt potatismos.',30,19,2,['sausages','potato','milk','pepper','paprika'],['Skala och koka potatisen mjuk i saltat vatten. Häll av och mosa med mjölken.','Skiva korv och paprika. Stek korven i olja tills den fått färg.','Lägg i paprikan och krydda med paprikapulver. Stek ytterligare fem minuter och servera.']],
  ['Tomatgryta med ägg','Ägg som får stelna i en kryddig tomat- och paprikasås.',25,15,1,['egg','pepper','tomato','onion','paprika','bread'],['Hacka lök och paprika och fräs i olja i fem minuter.','Tillsätt tomater, paprikapulver och salt. Sjud i åtta minuter.','Gör gropar i såsen, knäck i äggen och lägg på lock. Sjud tills äggen stelnat och servera med bröd.']],
  ['Couscouspanna med kyckling','Paprikakyckling med couscous och citron.',25,24,0,['chicken','couscous','pepper','lemon','paprika'],['Tillaga couscous enligt paketet. Strimla kyckling och paprika.','Stek kycklingen i olja med paprikapulver och salt tills den når 72 °C. Stek paprikan med kycklingen de sista fyra minuterna.','Vänd ned couscous och pressad citron, värm samman i en minut.']],
  ['Köttfärsgratäng med pasta','Tomatig färs och pasta under ett täcke av smält ost.',35,26,3,['mince','pasta','tomato','cheese','onion'],['Sätt ugnen på 225 °C. Koka pastan två minuter kortare än anvisningen.','Hacka lök och stek i olja med färsen tills färsen är genomstekt. Tillsätt tomat och salt, sjud i fem minuter.','Blanda sås och pasta i en form, strö över ost och gratinera i 12 minuter.']],
  ['Fläskpanna med paprika och ris','Strimlat fläsk och paprika med mild gräddsås.',25,26,2,['pork','pepper','rice','cream','paprika'],['Koka riset och strimla kött och paprika.','Bryn köttet i olja. Tillsätt paprika och stek i tre minuter.','Tillsätt grädde, paprikapulver och salt. Sjud tills köttet når 70 °C och servera med riset.']],
  ['Spenatomelett med ugnspotatis','Fluffig omelett med spenat och ost, med rostad potatis.',35,17,1,['egg','spinach','cheese','potato','milk'],['Klyfta potatisen och rosta med hälften av oljan och salt på 225 °C i 25 minuter.','Vispa äggen med mjölken och lite salt. Fräs spenaten i resten av oljan.','Häll över äggsmeten och strö på ost. Tillaga på låg värme under lock tills omeletten stelnat.']],
  ['Krämig kycklingpasta med svamp','Kyckling, svamp och pasta i en len gräddsås.',30,27,0,['chicken','pasta','mushroom','cream','garlic'],['Koka pastan. Skiva svamp och finhacka vitlök.','Strimla kycklingen och bryn i olja. Tillsätt svamp och vitlök och stek i fem minuter.','Häll i grädde och salt. Sjud tills kycklingen når 72 °C och vänd ned pastan.']],
  ['Kålpanna med nötfärs','Fräst vitkål och nötfärs med morot och ris.',25,24,3,['mince','cabbage','carrot','rice','onion','paprika'],['Koka riset. Strimla kål, riv morot och hacka lök.','Stek löken och färsen i olja tills färsen är genomstekt. Tillsätt kål och morot.','Stek i sex minuter till. Smaka av med paprikapulver och salt och servera med ris.']],
  ['Rostade morötter med halloumi','Söta ugnsmorötter, salt halloumi och sval yoghurtsås.',30,25,1,['halloumi','carrot','potato','yoghurt','oregano'],['Skär potatis och morötter i små klyftor. Vänd i hälften av oljan, oregano och salt.','Rosta på 225 °C i 25 minuter. Skiva och stek halloumin gyllene i återstående olja.','Servera halloumin med de rostade grönsakerna och yoghurten.']],
  ['Tortillapizza med svamp','Frasig tunn pizza med tomat, svamp och ost.',20,18,1,['bread','tomato','mushroom','cheese','oregano'],['Sätt ugnen på 225 °C. Koka ihop tomat, oregano och salt i fem minuter.','Skiva svampen tunt och stek den snabbt i olja. Fördela sås, svamp och ost på bröden.','Grädda på plåt i omgångar i cirka sju minuter, tills osten smält.']],
  ['Laxpasta med spenat','Len laxsås med spenat och citron till pasta.',25,32,4,['salmon','pasta','cream','spinach','lemon'],['Koka pastan. Tärna laxen och bryn lätt i olja.','Häll i grädde, citronsaft och salt och låt sjuda tills laxen är genomlagad.','Vänd ned spenaten och pastan och värm i en minut.']],
  ['Morotssoppa med frasigt bröd','Len morots- och potatissoppa med curry.',35,13,1,['carrot','potato','onion','cream','curry','bread'],['Skala och tärna morot och potatis. Hacka lök och fräs den med curry i oljan.','Tillsätt rotfrukterna och vatten. Salta och koka tills allt är mjukt, cirka 20 minuter.','Mixa soppan slät, rör i grädden och värm upp. Rosta tortillabröden i torr panna och servera till.']],
  ['Ost- och grönsaksquesadilla','Smält ost, paprika och spenat mellan frasiga tortillabröd.',20,18,1,['bread','cheese','pepper','spinach','yoghurt'],['Strimla paprikan och fräs i olja tillsammans med salt och spenat.','Fördela grönsaker och ost på fyra tortillor och täck med resterande bröd.','Stek i torr panna på båda sidor tills osten smält. Skär i bitar och servera med yoghurt.']],
  ['Fläsk med krispig kålsallad','Stekt fläsk med krispig kål och citronyoghurt.',30,25,2,['pork','cabbage','carrot','potato','yoghurt','lemon'],['Koka potatisen i saltat vatten. Strimla kål och riv morot.','Blanda grönsakerna med yoghurt och pressad citron.','Skiva köttet och stek i olja till 70 °C. Servera med kålsallad och potatis.']],
]
export const reserve: Recipe[] = entries.map(([name,description,minutes,price,category,keys,steps])=>({
  name,description,minutes,portions:4,price,ingredients:[...keys.map(key=>key==='egg' && name.startsWith('Pannbiff') ? {...pantry[key],amount:1} : key==='milk' ? {...pantry[key],amount:name.startsWith('Paprikakorv') ? 2 : 0.5} : pantry[key]),pantry.oil,pantry.salt,...(name.startsWith('Morotssoppa') ? [ingredient('vatten',1,'l',7)] : [])],
  steps,lunchbox:!name.includes('Tortillapizza'),category:categories[category],tags:[categories[category],'Vardagsmiddag'],
}))

const matches: Record<string,RegExp> = {
  fisk:/fisk|lax|torsk|sej|kolja|ansjovis|tonfisk|sill|sard|worcester|caesardressing|makrill|rödspätta|strömming|röding|gös|pangasius|abborre|hälleflundra/,
  skaldjur:/skaldjur|räk|krabba|kräfta|mussl|hummer|ostron|bläckfisk|surimi|scampi|pilgrimsmussl/,
  bönor:/bön|kikärt|soja|tofu|tempeh|edamame|hummus/,
  mjölk:/mjölk|(?<![\p{L}])ost|grädd|yoghurt|yogurt|smör|vassle|kvarg|kefir|kasein|crème|creme|halloumi|feta|mozzarella|ricotta|parmesan|paneer/u,
  laktos:/mjölk|(?<![\p{L}])ost|grädd|yoghurt|yogurt|smör|vassle|kvarg|kefir|kasein|crème|creme|halloumi|feta|mozzarella|ricotta|parmesan|paneer/u,
  gluten:/gluten|vete|råg|korn|havre|pasta|couscous|bröd|ströbröd|nudlar|seitan|bulgur|farro|spelt|durum|tortilla|dinkel|sojasås/,
  ägg:/(?<![\p{L}])ägg|majonnäs|aioli|pasta|maräng/u,
  nötter:/nötter|jordnöt|mandel|pistasch|pistage|cashew|pecan|pekan|valnöt|hasselnöt|macadamia|pinjenöt|pesto/,
  jordnötter:/jordnöt|satay/,
  soja:/soja|tofu|tempeh|edamame|miso|tamari|shoyu/,
  sesam:/sesam|tahini/,
  senap:/senap|dijon/,
  selleri:/selleri|buljong|fond/,
  lupin:/lupin/,
}
const restrictionAliases: Record<string,string> = {
  mjölkprotein:'mjölk', komjölk:'mjölk', laktosintolerans:'laktos', glutenintolerans:'gluten',
  celiaki:'gluten', nötallergi:'nötter', trädnötter:'nötter', jordnöt:'jordnötter', sojaallergi:'soja',
}
export type RestrictionRecipe = Pick<Recipe,'name'|'description'|'category'|'ingredients'|'tags'|'steps'>

export function recipeRestrictionText(recipe:RestrictionRecipe) {
  return canonical([recipe.name,recipe.description,recipe.category,...recipe.ingredients.map(i=>i.name),...recipe.tags,...recipe.steps].join(' '))
}

export function recipeTextRestrictionKeys(text:string) {
  return Object.entries(matches).filter(([,rule])=>rule.test(text)).map(([key])=>key)
}

export function fits(recipe: Recipe, settings: Settings, preferences: Preferences[], history: string[]) {
  const name = canonical(recipe.name)
  const text = recipeRestrictionText(recipe)
  const excluded = [...settings.exclude,...preferences.flatMap(p=>[...p.avoid,...p.allergies])]
  return recipe.minutes<=settings.minutes
    && !history.map(canonical).includes(name)
    && !excluded.map(canonical).filter(Boolean).some(value => {
      const term=value.replace(/^(?:allergi mot |intolerans mot )/,'')
      const rule = matches[restrictionAliases[term] ?? term]
      if (rule) return rule.test(text)
      if (!term) return false
      return text.split(/[^\p{L}\p{M}]+/u).some(word=>word.startsWith(term)) || (term.includes(' ') && text.includes(term))
    })
}
const hasKeys = (value: object, keys: string[]) => Object.keys(value).length === keys.length && keys.every(k=>Object.hasOwn(value,k))
const record = (value: unknown): value is Record<string,unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const string = (s: unknown,max: number) => typeof s === 'string' && s.trim().length>0 && s.length<=max && !/[<>]/.test(s)
const number = (n: unknown,min: number,max: number) => typeof n === 'number' && Number.isFinite(n) && n>=min && n<=max
export function validateRecipes(value: unknown, settings: Settings, prefs: Preferences[], history: string[]): Recipe[] {
  if (!Array.isArray(value) || value.length!==settings.days.length*settings.options) throw new Error('Fel antal recept.')
  const names = new Set<string>()
  for (const recipe of value) {
    if (!record(recipe) || !hasKeys(recipe,['name','description','minutes','portions','price','ingredients','steps','lunchbox','category','tags'])
      || !string(recipe.name,90) || !string(recipe.description,240) || !Number.isInteger(recipe.minutes) || !number(recipe.minutes,5,settings.minutes)
      || recipe.portions!==settings.dinner+settings.boxes || !number(recipe.price,1,300) || typeof recipe.lunchbox!=='boolean'
      || !categories.includes(String(recipe.category)) || !Array.isArray(recipe.tags) || recipe.tags.length>8 || !recipe.tags.every(v=>string(v,35))
      || !Array.isArray(recipe.steps) || recipe.steps.length<2 || recipe.steps.length>12 || !recipe.steps.every(v=>string(v,450))
      || !Array.isArray(recipe.ingredients) || recipe.ingredients.length<3 || recipe.ingredients.length>25
      || !recipe.ingredients.every(i=>record(i) && hasKeys(i,['name','amount','unit','group']) && string(i.name,70) && number(i.amount,0.01,10000) && units.includes(String(i.unit)) && groups.includes(String(i.group)))
      || !fits(recipe as unknown as Recipe,settings,prefs,history) || names.has(canonical(String(recipe.name)))) throw new Error('Recepten uppfyller inte familjens inställningar.')
    names.add(canonical(String(recipe.name)))
  }
  return value
}
export function fallback(settings: Settings, prefs: Preferences[], history: string[], start: string, prices: PriceBook = {}, randomize = false) {
  const offset = Math.floor(Date.parse(start)/604800000)
  const rotated = reserve.map((_,i)=>reserve[(i+offset%reserve.length+reserve.length)%reserve.length])
  if(randomize) {
    for(let i=rotated.length-1;i>0;i--) {
      const other=Math.floor(Math.random()*(i+1))
      const candidate=rotated[i]
      rotated[i]=rotated[other]
      rotated[other]=candidate
    }
  }
  const favorites = prefs.flatMap(p=>p.favorites.map(canonical))
  const rated = (recipe:Recipe) => Number(favorites.includes(canonical(recipe.name)))*2 + Number(!settings.budget || priceRecipe(recipe,prices).price<=35)
  const candidates = rotated.filter(r=>fits(r,settings,prefs,history)).sort((a,b)=>rated(b)-rated(a))
  const picked: Recipe[] = []
  for (let i=0;i<settings.days.length*settings.options;i++) {
    const index = candidates.findIndex(r=>!picked.slice(i-i%settings.options,i).some(p=>p.category===r.category))
    const [item] = candidates.splice(Math.max(0,index),1)
    if (!item) throw new Error('Det finns för få reservrecept som passar familjens inställningar.')
    const portions = settings.dinner + settings.boxes
    picked.push({...item,portions,ingredients:item.ingredients.map(v=>({...v,amount:Math.round(v.amount*portions/4*100)/100}))})
  }
  return validateRecipes(picked,settings,prefs,history).map(recipe=>priceRecipe(recipe,prices))
}
