import { expect, it } from 'vitest'
import { normalizeQuantity, priceIsStale, priceRecipe, recipeCost, type PriceBook } from '../supabase/functions/_shared/pricing.ts'
import { collectPrices, typicalPrice } from '../supabase/functions/_shared/primat.ts'
import { reserve } from '../supabase/functions/_shared/recipes.ts'

it('normaliserar förpackningar och bortser från kampanjer, dubletter och extremvärden',()=>{
  expect(normalizeQuantity(500,'g')).toEqual([0.5,'kg'])
  expect(normalizeQuantity(2,'dl')).toEqual([0.2,'l'])
  expect(normalizeQuantity(3,'st')).toEqual([3,'st'])
  const row=(id:string,regular:number,offer:unknown=null)=>({name:'Nötfärs',available:true,gtin:id,amount:500,unit:'g',prices:{regular,offer}})
  expect(typicalPrice([row('a',50),row('a',72),row('b',60),row('c',9000),row('d',10,{price:10})],'nötfärs','kg',139))
    .toEqual({sek:110,samples:2})
})
it('beräknar om total och portioner och visar prisets äldsta underlag',()=>{
  const fetched='2026-12-01T10:00:00Z'
  const book:PriceBook={'kycklingfilé':{unit:'kg',sek:100,samples:3,area:'local',fetched}}
  const recipe=priceRecipe(reserve[0],book)
  expect(recipe.pricing).toMatchObject({updated:fetched,fallback:true})
  expect(recipeCost(recipe,2)).toBeCloseTo(recipeCost(recipe,4)/2)
  expect(recipe.price).toBeCloseTo(recipeCost(recipe,4)/4)
  expect(priceIsStale(fetched,Date.parse('2026-12-11T00:00:00Z'))).toBe(true)
})
it('behåller fungerande priser vid avbrott och slutar vid 429',async()=>{
  const old:PriceBook={ris:{unit:'kg',sek:40,fetched:'2026-12-01',samples:3,area:'national'}}
  let calls=0
  const result=await collectPrices('fixture',old,async()=>{
    calls++
    return new Response('',{status:429})
  })
  expect(result).toEqual(old)
  expect(calls).toBe(1)
  expect(await collectPrices('fixture',old,async()=>{throw new Error('offline')})).toEqual(old)
})

it('prioriterar lokala provpriser, faller tillbaka nationellt och håller anropstaket',async()=>{
  const requests:URL[]=[]
  const result=await collectPrices('fixture',{},async input=>{
    const url=new URL(String(input))
    requests.push(url)
    if(url.pathname.endsWith('/resolve')) return Response.json({stores:[
      {key:'ica:local',tier:'full',city:'Örnsköldsvik'},
      {key:'coop:offer',tier:'offers_only',city:'Örnsköldsvik'},
      {key:'willys:far',tier:'full',city:'Annan ort',km:50},
    ]})
    const name=url.searchParams.get('q')
    const local=url.searchParams.has('stores')
    const packages=(regular:number)=>[1,2].map(n=>({name,available:true,gtin:String(n),amount:500,unit:'g',prices:{regular}}))
    return Response.json({data:name==='nötfärs'&&local?packages(60):name==='potatis'&&!local?packages(10):[]})
  })
  expect(result['nötfärs']).toMatchObject({area:'local',sek:120,unit:'kg'})
  expect(result.potatis).toMatchObject({area:'national',sek:20,unit:'kg'})
  expect(requests.filter(url=>url.searchParams.has('stores')).every(url=>url.searchParams.get('stores')==='ica:local')).toBe(true)
  expect(requests.some(url=>url.searchParams.get('q')==='nötfärs'&&!url.searchParams.has('stores'))).toBe(false)
  expect(requests).toHaveLength(45)
})

it('avslutar vid 401 och inte använder produkter utan läsbar vikt eller jämförpris',async()=>{
  let calls=0
  expect(await collectPrices('fixture',{},async()=>{
    calls++
    return new Response(null,{status:401})
  })).toEqual({})
  expect(calls).toBe(1)
  expect(typicalPrice([1,2].map(n=>({name:'Potatis',available:true,gtin:String(n),amount:0,unit:'g',prices:{regular:19}})),'potatis','kg',18)).toBeNull()
})

it('skiljer fläskfilé från ytterfilé, använder enhetspris och sorterar bort bekräftat äldre prov',()=>{
  const row=(id:string,name:string,date:string,price:number)=>({name,available:true,gtin:id,
    confirmed_at:date,prices:{comparison:{unit:'kr/kg',price}}})
  expect(typicalPrice([
    row('a','Fläskfilé','2026-12-10',120),row('b','Fläskfilé','2026-12-05',160),
    row('c','Fläskytterfilé','2026-12-11',100),row('d','Fläskfilé','2026-10-01',90),
  ],'fläskfilé','kg',155,new Date('2026-12-12')))
    .toEqual({sek:140,samples:2,confirmed:'2026-12-05T00:00:00.000Z'})
})
