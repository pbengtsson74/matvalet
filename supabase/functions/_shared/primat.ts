import { canonical } from './domain.ts'
import { normalizeQuantity, priceInputs, type PriceBook, type PricePoint } from './pricing.ts'

interface Product {
  name?:string; available?:boolean; amount?:number; unit?:string; gtin?:string; chain?:string; product_id?:string
  prices?:{regular?:number;offer?:unknown;comparison?:{price:number;unit:string}}
}
const alternateQueries:Record<string,string>={vitlök:'vitlök', oregano:'oregano', 'riven ost':'riven ost', 'laxfilé':'laxfilé'}

export function typicalPrice(rows:Product[], key:string, unit:PricePoint['unit'], reference:number): {sek:number;samples:number}|null {
  if(!Array.isArray(rows)) return null
  const seen=new Set<string>()
  const values:number[]=[]
  for(const row of rows) {
    if(!row?.available||row.prices?.offer||typeof row.name!=='string') continue
    const name=canonical(row.name)
    if(!name.includes(key)||/färdigrätt|färdiglagad|marinerad|kryddad|blandning|snacks/.test(name)) continue
    const packageAmount=normalizeQuantity(row.amount??0,row.unit??'')
    const comparison=row.prices?.comparison
    const price=packageAmount?.[1]===unit&&typeof row.prices?.regular==='number'
      ? row.prices.regular/packageAmount[0] : comparison?.unit===unit?comparison.price:NaN
    if(!Number.isFinite(price)||price<reference*0.25||price>reference*4) continue
    const id=row.gtin||[row.chain??'',row.product_id||name].join(':')
    if(seen.has(id)) continue
    seen.add(id)
    values.push(price)
  }
  if(values.length<2) return null
  values.sort((a,b)=>a-b)
  const mid=Math.floor(values.length/2)
  const median=values.length%2?values[mid]:(values[mid-1]+values[mid])/2
  return {sek:Math.round(median*100)/100,samples:values.length}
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
    .slice(0,5).map(s=>s.key).join(',')
  const result={...previous}
  for(let offset=0;offset<priceInputs.length&&!limited&&!deadline.aborted;offset+=5) {
    await Promise.all(priceInputs.slice(offset,offset+5).map(async([name,[unit,reference]])=>{
      const params={q:alternateQueries[name]??name,limit:'12'}
      const local=stores?await get<{data?:Product[]}>('products',{...params,stores}):null
      const nearby=typicalPrice(local?.data??[],name,unit,reference)
      const national=nearby?null:await get<{data?:Product[]}>('products',params)
      const value=nearby??typicalPrice(national?.data??[],name,unit,reference)
      if(value) result[name]={...value,unit,fetched:now.toISOString(),area:nearby?'local':'national'}
    }))
  }
  return result
}
