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
