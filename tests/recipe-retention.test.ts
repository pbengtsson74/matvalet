import {expect,test} from 'vitest'
import type {Snapshot} from '../src/api'
import {nextRecipeExpiry,retainSnapshot,shoppingUsesExternalRecipes} from '../src/recipe-retention'
import {defaults,emptyPreferences,groceries,type Proposal} from '../supabase/functions/_shared/domain.ts'
import {listsokList,storeList} from '../src/store-export'
import {reserve} from '../supabase/functions/_shared/recipes.ts'

test('utgången och redan redigerad snapshot återskapar bara giltiga mängder och bevarar historik',()=>{
  const base=reserve[0]
  const ingredient=(name:string,amount:number)=>({name,amount,unit:'g',group:'Frukt och grönt'})
  const internal:Proposal={id:'internal',day:0,slot:0,recipe:{...base,ingredients:[ingredient('potatis',200)]}}
  const expiry=Date.parse('2026-12-30T00:00:00Z')
  const external:Proposal={id:'external',day:1,slot:0,recipe:{
    ...base,name:'Extern middag',description:'Dold beskrivning',ingredients:[ingredient('potatisar',300),ingredient('rotselleri',20)],
    external:{slug:'syntetisk',expiresAt:new Date(expiry).toISOString(),source:{name:'Källa',url:'https://example.test'},attribution:'ReceptAPI',allergens:['vitpeppar'],seasonings:['vitpeppar']},
  }}
  const meals=[internal,external].map(p=>({proposal:p.id,day:p.day,portions:base.portions,reason:'Enigt'}))
  const manual={key:'manual:1',name:'Äpplen',amount:2,unit:'st',group:'Frukt och grönt',manual:true}
  const proposals=[internal,external]
  const state:Snapshot={
    proposals,items:groceries(meals,proposals,[manual]),meals,votes:{1:'external'},members:[{id:'me',done:true,name:'Du'}],
    me:'me',meName:'Du',admin:true,family:'Test',settings:defaults,preferences:emptyPreferences,
    start:'2026-12-28',currentStart:'2026-12-28',weekId:'test',status:'ready',source:'catalog',
    error:null,attempts:0,results:[],history:[],ratings:{},
  }
  expect(nextRecipeExpiry(state)).toBe(expiry)
  expect(retainSnapshot(state,expiry-1)).toBe(state)
  expect(shoppingUsesExternalRecipes(state)).toBe(true)
  expect(storeList(state.items,false)).toContain('Potatis 500 g')
  const expired=retainSnapshot(state,expiry)
  expect(expired.proposals[0]).toBe(internal)
  expect(expired.proposals[1].recipe).toMatchObject({name:'Extern middag',externalUnavailable:true,ingredients:[],steps:[]})
  expect(JSON.stringify(expired)).not.toMatch(/syntetisk|Dold beskrivning|rotselleri|vitpeppar/)
  expect(expired.items).toContainEqual(manual)
  expect(storeList(expired.items,false)).toContain('Potatis 200 g')
  expect(listsokList(expired.items,false)).toBe('Potatis\nÄpplen')
  expect(shoppingUsesExternalRecipes(expired)).toBe(false)
  expect(expired.meals).toBe(meals)
  expect(expired.votes).toEqual({})
  const serverSummary={...state,proposals:expired.proposals}
  expect(retainSnapshot(serverSummary,expiry-1).items).toEqual(expired.items)
  const changedMenu={...serverSummary,meals:[meals[0],{...meals[1],customName:'Egen middag'}]}
  expect(retainSnapshot(changedMenu,expiry).items).toEqual(expired.items)
  const withStatus={...serverSummary,items:[...expired.items.map(item=>item.manual?item:{...item,checked:true}),...state.items.filter(item=>item.name==='rotselleri')]}
  const cleanWithStatus=retainSnapshot(withStatus,expiry).items
  expect(cleanWithStatus.find(item=>item.name==='potatis')?.checked).toBe(true)
  expect(cleanWithStatus.some(item=>item.name==='rotselleri')).toBe(false)
})
