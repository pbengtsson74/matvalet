import { canonical } from './domain.ts'
import { normalizeQuantity, priceInputs, type PriceBook, type PricePoint } from './pricing.ts'

interface Product {
  name?:string; available?:boolean; amount?:number; unit?:string; gtin?:string; chain?:string; product_id?:string
  confirmed_at?:string
  prices?:{regular?:number;offer?:unknown;comparison?:{price:number;unit:string}}
}
const matchers:Record<string,RegExp> = {
  'nötfärs':/nötfärs|nötköttsfärs/u, 'blandfärs':/blandfärs|nöt.?\s*(och|&|\/)\s*fläskfärs/u,
  'fläskfilé':/fläskfil[eé]/u, 'kycklingfilé':/kyckling(?:bröst)?fil[eé]/u,
  'gul lök':/gul[a]? lök/u, morot:/morot|morötter/u, potatis:/potatis/u,
  'crème fraîche':/cr[eè]me fra[iî]che/u,
  ost:/(?:^|[^\p{L}])(?:hårdost|hushållsost|prästost|herrgårdsost|herrgård|grevé|gouda|edam|cheddar)(?:[^\p{L}]|$)/u,
  ris:/(?:^|[^\p{L}])(?:ris|basmatiris|jasminris|matris|råris|långkornigt ris)(?:[^\p{L}]|$)/u,
  pasta:/(?:^|[^\p{L}])(?:pasta|spaghetti|makaroner|penne|fusilli|farfalle)(?:[^\p{L}]|$)/u,
  ägg:/(?:^|[^\p{L}])(?:ägg|frukostägg|lantägg|hönsägg)(?:[^\p{L}]|$)/u,
}
const rejectByName:Record<string,RegExp> = {
  'nötfärs':/blandfärs|fläsk|veg[oae]/, potatis:/mos|chips|pommes|gratäng|sötpotatis|potatismjöl|klyftpotatis/,
  morot:/juice|kaka|puré/, mjölk:/pulver|choklad|havremjölk|kokosmjölk|kondenserad|ersättning|ersättare|dryck/,
  vispgrädde:/spray|vegetabilisk|vegansk|havre/, 'crème fraîche':/paprika|chili|vitlök|smaksatt/,
  ost:/riven|mjukost|ostsås|vegansk|växtbaserad/, ris:/risgrynsgröt|risdryck|riskaka|risnudlar/,
  pasta:/sås|sallad|pesto|fylld/, ägg:/pulver|vita|gula|godis|choklad/,
}
const searchTerms:Record<string,string> = {ost:'hushållsost'}
const maxAge=30*86400000

export function typicalPrice(rows:Product[], key:string, unit:PricePoint['unit'], reference:number, now=new Date()): {sek:number;samples:number;confirmed?:string}|null {
  if(!Array.isArray(rows)) return null
  const seen=new Set<string>()
  const values:{price:number;confirmed?:string}[]=[]
  for(const row of rows) {
    if(!row?.available||row.prices?.offer||typeof row.name!=='string') continue
    const name=canonical(row.name)
    const matches=matchers[key]?.test(name)??name.includes(key)
    if(!matches||rejectByName[key]?.test(name)||/färdigrätt|färdiglagad|marinerad|kryddad|blandning|snacks/.test(name)) continue
    const confirmedAt=Date.parse(row.confirmed_at??'')
    if(Number.isFinite(confirmedAt)&&(confirmedAt>now.getTime()+86400000||now.getTime()-confirmedAt>maxAge)) continue
    const pack=normalizeQuantity(row.amount??0,typeof row.unit==='string'?row.unit:'')
    const comparison=row.prices?.comparison
    const comparable=typeof comparison?.unit==='string'?normalizeQuantity(1,comparison.unit.replace(/^\s*(?:kr|sek)\s*\/\s*/i,'')):null
    const price=pack?.[1]===unit&&typeof row.prices?.regular==='number'
      ? row.prices.regular/pack[0]
      : comparable?.[1]===unit&&typeof comparison?.price==='number'?comparison.price/comparable[0]:NaN
    if(!Number.isFinite(price)||price<reference*0.25||price>reference*4) continue
    const id=row.gtin||[row.chain??'',row.product_id||name].join(':')
    if(seen.has(id)) continue
    seen.add(id)
    values.push({price,confirmed:Number.isFinite(confirmedAt)?new Date(confirmedAt).toISOString():undefined})
  }
  if(values.length<2) return null
  values.sort((a,b)=>a.price-b.price)
  const mid=Math.floor(values.length/2)
  const median=values.length%2?values[mid].price:(values[mid-1].price+values[mid].price)/2
  const confirmed=values.every(sample=>sample.confirmed)?values.map(sample=>sample.confirmed!).sort()[0]:undefined
  return {sek:Math.round(median*100)/100,samples:values.length,...(confirmed?{confirmed}:{})}
}

export async function collectPrices(key:string, previous:PriceBook, send=fetch, now=new Date()):Promise<PriceBook> {
  const deadline=AbortSignal.timeout(10500)
  let limited=false
  let requests=0
  async function get<T>(path:string, query:Record<string,string>): Promise<T|null> {
    if(deadline.aborted||limited||requests>=45) return null
    requests++
    try {
      const response=await send('https://primat.nu/api/v3/'+path+'?'+new URLSearchParams(query),{
        headers:{'X-API-Key':key},signal:deadline,
      })
      if(response.status===429||response.status===401||response.status===403) limited=true
      return response.ok ? await response.json() as T : null
    } catch {return null}
  }
  const area=await get<{stores?:{key:string;tier:string;km?:number;city?:string}[]}>('stores/resolve',{place:'Örnsköldsvik'})
  const stores=(Array.isArray(area?.stores)?area.stores:[]).filter(s=>s?.tier==='full'&&(canonical(s.city??'')==='örnsköldsvik'||(s.km??Infinity)<=25))
    .sort((a,b)=>Number(canonical(b.city??'')==='örnsköldsvik')-Number(canonical(a.city??'')==='örnsköldsvik')||(a.km??Infinity)-(b.km??Infinity))
    .slice(0,5).map(s=>s.key).join(',')
  const result={...previous}
  // The first sixteen inputs have priority even when every search needs a national fallback.
  for(let offset=0;offset<priceInputs.length&&!limited&&!deadline.aborted;offset+=4) {
    await Promise.all(priceInputs.slice(offset,offset+4).map(async([name,[unit,reference]])=>{
      const params={q:searchTerms[name]??name,limit:'12'}
      const local=stores?await get<{data?:Product[]}>('products',{...params,stores}):null
      const nearby=typicalPrice(local?.data??[],name,unit,reference,now)
      const national=nearby?null:await get<{data?:Product[]}>('products',params)
      const value=nearby??typicalPrice(national?.data??[],name,unit,reference,now)
      if(value) result[name]={...value,unit,fetched:now.toISOString(),area:nearby?'local':'national'}
    }))
  }
  return result
}
