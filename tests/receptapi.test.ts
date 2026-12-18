import { expect,it,vi } from 'vitest'
import { normalizeReceptApi,receptApiClient,receptApiRetention } from '../supabase/functions/_shared/receptapi.ts'
import { receptApiAttribution } from '../supabase/functions/_shared/receptapi-source.ts'
import { dishGroupOf, planRecipes } from '../supabase/functions/_shared/catalog/planner.ts'
import { defaults } from '../supabase/functions/_shared/domain.ts'

const slug='kycklingplat-med-rostad-potatis'
const record={
  slug,title:'Kycklingplåt med rostad potatis',description:'En kycklingplåt.',servings:2,total_minutes:35,
  category:'huvudratt',text_status:'rewritten',source:{name:'Exempelkälla',url:'https://example.test/kyckling'},
  tags:['vardag'],allergens:[],image:{thumb_url:'https://example.test/signed?key=hidden'},
  ingredients:[
    {amount:300,unit:'g',ingredient:{name_sv:'Kycklingfilé',category:'kott_chark',allergens:[]}},
    {amount:400,unit:'g',ingredient:{name_sv:'Potatis',category:'frukt_gront',allergens:[]}},
  ],steps:[{text:'Dela potatisen.'},{text:'Tillaga potatis och kyckling i ugnen.'}],
}
const expires=()=>new Date(Date.now()+86400000).toISOString()
const envelope=(data:unknown,total=1)=>Response.json({data,meta:{total,attribution:receptApiAttribution}})
const candidate=()=>normalizeReceptApi(record,slug,expires())!

it('normaliserar fyra portioner och kräver granskade mängder, allergenfält, rättgrupp och giltig källa',()=>{
  expect(candidate()).toMatchObject({name:record.title,portions:4,dishGroup:'kyckling-med-rostade-rotfrukter',lunchbox:null,
    ingredients:[{amount:600,group:'Kött och chark'},{amount:800,group:'Frukt och grönt'}],
    external:{attribution:receptApiAttribution,source:record.source}})
  expect(candidate().price).toBeGreaterThan(0)
  expect(JSON.stringify(candidate())).not.toContain('key=hidden')
  for(const patch of [{total_minutes:null},{category:'efterratt'},{servings:0},{steps:[]},{allergens:null},
    {title:'Okänd rätt'},{source:{name:'Källa',url:'javascript:alert(1)'}},
    {ingredients:[{...record.ingredients[0],amount:null},record.ingredients[1]]}]){
    expect(normalizeReceptApi({...record,...patch},slug,expires())).toBeUndefined()
  }
  expect(receptApiRetention(undefined)).toBe(21)
  expect(receptApiRetention('30')).toBe(30)
  expect(receptApiRetention('31')).toBe(0)
})

it('prioriterar externa recept inom kvalitetsfiltren och respekterar historik, allergener och reserv',()=>{
  const apiRecipe=normalizeReceptApi({...record,allergens:['soja']},slug,expires())!
  const args={settings:defaults,preferences:[],history:new Set<string>(),favorites:new Set<string>(),
    slots:[{day:0,slot:0},{day:0,slot:1}],random:()=>0,external:[candidate()]}
  const plan=planRecipes(args)
  expect(plan.map(p=>Boolean(p.recipe.external))).toEqual([true,false])
  expect(new Set(plan.map(p=>p.recipe.dishGroup)).size).toBe(2)
  expect(planRecipes({...args,settings:{...defaults,minutes:30}}).every(p=>!p.recipe.external)).toBe(true)
  expect(planRecipes({...args,history:new Set(['kyckling-med-rostade-rotfrukter'])}).some(p=>p.recipe.dishGroup==='kyckling-med-rostade-rotfrukter')).toBe(false)
  expect(planRecipes({...args,external:[apiRecipe]}).every(p=>!p.recipe.external)).toBe(true)
  expect(planRecipes({...args,preferences:[{avoid:[],allergies:['kyckling'],favorites:[]}]}).every(p=>!p.recipe.external)).toBe(true)
})

it('debiterar varje anrop, använder officiella vägar och skickar endast fasta söktermer',async()=>{
  const reserve=vi.fn(async()=>true)
  const send=vi.fn<typeof fetch>(async(url,options)=>{
    expect(options).toMatchObject({headers:{'x-api-key':'synthetic-key',Accept:'application/json'},cache:'no-store',redirect:'error'})
    expect(options?.body).toBeUndefined()
    const parsed=new URL(String(url))
    expect(parsed.origin).toBe('https://receptapi.se')
    if(parsed.pathname.endsWith('/removed')) return envelope([{slug}])
    if(parsed.pathname.endsWith('/recipes')) {
      expect([...parsed.searchParams]).toEqual([['category','huvudratt'],['q','korvstroganoff'],['limit','35']])
      return envelope([record,record])
    }
    expect(parsed.pathname).toBe('/api/v1/recipes/'+slug)
    return envelope(record)
  })
  const client=receptApiClient('synthetic-key',reserve,send)
  expect(await client.recipes(1,()=>0)).toHaveLength(1)
  expect(await client.removed('2026-12-01T00:00:00Z')).toEqual([slug])
  expect(reserve.mock.calls).toEqual([['plan'],['plan'],['maintenance']])
  expect(await client.recipes(1,()=>0,undefined,{read:async()=>[candidate()],write:async()=>{}})).toHaveLength(1)
  expect(reserve).toHaveBeenCalledTimes(3)
})

it('avbryter vid kvot, timeout eller tjänstefel och rapporterar 410 för rensning',async()=>{
  const never=vi.fn<typeof fetch>()
  await expect(receptApiClient('mock',async()=>false,never).recipes(1)).rejects.toMatchObject({status:429})
  expect(never).not.toHaveBeenCalled()
  for(const status of [429,503]){
    const fetchError=vi.fn<typeof fetch>(async()=>new Response(null,{status}))
    await expect(receptApiClient('mock',async()=>true,fetchError).recipes(1)).rejects.toMatchObject({status})
    expect(fetchError).toHaveBeenCalledTimes(1)
  }
  const timedOut=vi.fn<typeof fetch>(async()=>{throw new DOMException('Deadline','TimeoutError')})
  await expect(receptApiClient('mock',async()=>true,timedOut).recipes(1)).rejects.toMatchObject({name:'TimeoutError'})
  const gone=vi.fn(async()=>{})
  const withdraw=vi.fn<typeof fetch>().mockResolvedValueOnce(envelope([record])).mockResolvedValueOnce(new Response(null,{status:410})).mockResolvedValueOnce(envelope([]))
  expect(await receptApiClient('mock',async()=>true,withdraw).recipes(1,()=>0,gone)).toEqual([])
  expect(gone).toHaveBeenCalledWith(slug)
})

it('provar en andra begränsad sökning när första sidan saknar rättgrupp och prioriterar det godkända receptet',async()=>{
  const send=vi.fn<typeof fetch>()
    .mockResolvedValueOnce(envelope([{slug:'okand-ratt',title:'Okänd rätt'}]))
    .mockResolvedValueOnce(envelope([record]))
    .mockResolvedValueOnce(envelope(record))
  const reserve=vi.fn(async()=>true)
  const external=await receptApiClient('mock',reserve,send).recipes(21,()=>0)
  expect(send.mock.calls.map(([url])=>new URL(String(url)).searchParams.get('q')))
    .toEqual(['korvstroganoff','pasta',null])
  expect(reserve).toHaveBeenCalledTimes(3)
  const planned=planRecipes({
    settings:defaults,preferences:[],history:new Set(),favorites:new Set(),external,
    slots:[{day:0,slot:0},{day:0,slot:1}],random:()=>0,
  })
  expect(planned.map(({recipe})=>recipe.external?.slug??null)).toEqual([slug,null])
})

it('avslutar efter två listanrop om båda saknar kända rättgrupper',async()=>{
  const send=vi.fn<typeof fetch>().mockImplementation(async()=>envelope([]))
  expect(await receptApiClient('mock',async()=>true,send).recipes(21,()=>0)).toEqual([])
  expect(send).toHaveBeenCalledTimes(2)
})

it('normaliserar tydliga enheter, antal och förpackningsvikt utan att tilldela kryddor en mängd',()=>{
  const ingredient=(name_sv:string,category='frukt_gront')=>({name_sv,category,allergens:[]})
  const ingredients=[
    {...record.ingredients[0],amount:'0,3',unit:'kilogram'},
    {amount:2,unit:null,raw_text:'2 stora potatisar',ingredient:ingredient('Potatis')},
    {amount:1,unit:'burk',raw_text:'1 burk majskorn (à 340 g)',ingredient:ingredient('Majskorn','skafferi')},
    {amount:null,unit:null,raw_text:'salt',ingredient:ingredient('Salt','skafferi')},
    {amount:1,unit:'nypa',raw_text:'1 nypa svartpeppar',ingredient:ingredient('Svartpeppar','krydda')},
  ]
  const normalized=normalizeReceptApi({...record,ingredients},slug,expires())!
  expect(normalized.ingredients.map(({amount,unit})=>[amount,unit])).toEqual([[0.6,'kg'],[4,'st'],[680,'g']])
  expect(normalized.external?.seasonings).toEqual(['salt','svartpeppar'])
  expect(normalized.external?.allergens).toEqual(expect.arrayContaining(['salt','svartpeppar']))
  for(const unsafe of [
    {...ingredients[1],raw_text:'2 paket potatis'},
    {...ingredients[1],amount:null,raw_text:'potatis efter smak'},
    {...ingredients[2],raw_text:'1 burk majskorn'},
    {...ingredients[3],raw_text:'salt och sellerisalt'},
    {...ingredients[3],ingredient:{...ingredients[3].ingredient,allergens:null}},
    {...ingredients[0],amount:1,unit:'port'},
  ]) {
    expect(normalizeReceptApi({...record,ingredients:[...ingredients.slice(0,3),unsafe]},slug,expires())).toBeUndefined()
  }
  expect(planRecipes({settings:{...defaults,exclude:['svartpeppar']},preferences:[],history:new Set(),favorites:new Set(),
    external:[normalized],slots:[{day:0,slot:0}],random:()=>0}).some(p=>p.recipe.external)).toBe(false)
})

it('filtrerar känd kategori, listtid, hushållets uteslutningar och historik innan detaljhämtning',async()=>{
  const send=vi.fn<typeof fetch>(async url=>{
    const address=new URL(String(url))
    if(address.pathname.endsWith('/recipes')) return envelope([
      {slug:'laxpasta-med-spenat-och-citron',title:'Laxpasta med spenat och citron',total_minutes:30},
      {slug:'morfars-pannkakor',title:'Morfars pannkakor',total_minutes:45},
      {slug:'raggmunk-med-flask',title:'Raggmunk med fläsk',total_minutes:30},
      {slug:'citronkyckling',title:'Citronkyckling',total_minutes:35},
      {...record,total_minutes:35},
    ])
    expect(address.pathname).toBe('/api/v1/recipes/'+slug)
    return envelope(record)
  })
  const prefs=[{avoid:['raggmunk'],allergies:[],favorites:[]}]
  const history=new Set(['citronkyckling'])
  // Use the canonical group when the known title is resolved by the catalog.
  const resolved=dishGroupOf({name:'Citronkyckling'})
  if(resolved) history.add(resolved)
  const settings={...defaults,options:2}
  const client=receptApiClient('mock',async()=>true,send)
  const plan={start:'2026-12-28',settings,preferences:prefs,history}
  const batch=await client.recipes(21,()=>0,undefined,undefined,plan)
  expect(batch.map(recipe=>recipe.external?.slug)).toEqual([slug])
  const calls=send.mock.calls.map(([url])=>new URL(String(url)))
  expect(calls.filter(url=>!url.pathname.endsWith('/recipes'))).toHaveLength(1)
  expect(calls.filter(url=>url.pathname.endsWith('/recipes')).map(url=>url.searchParams.get('q')))
    .not.toContain('laxpasta med spenat')
  const result=planRecipes({...plan,external:batch,favorites:new Set(),slots:[{day:0,slot:0},{day:0,slot:1}],random:()=>0})
  expect(result.map(item=>Boolean(item.recipe.external))).toEqual([true,false])
  send.mockClear()
  await client.recipes(21,()=>0,undefined,undefined,{...plan,start:'2027-01-04'})
  expect(new URL(String(send.mock.calls[0][0])).searchParams.get('q')).not.toBe(calls[0].searchParams.get('q'))
})

it('avvisar ett normaliserat recept med dold soja även när listtiteln var godkänd',async()=>{
  const send=vi.fn<typeof fetch>(async url=>new URL(String(url)).pathname.endsWith('/recipes')
    ?envelope([record]):envelope({...record,allergens:['soja']}))
  const client=receptApiClient('mock',async()=>true,send)
  expect(await client.recipes(21,()=>0,undefined,undefined,{
    start:'2027-01-04',settings:defaults,preferences:[],history:new Set(),
  })).toEqual([])
  expect(send.mock.calls.filter(([url])=>String(url).endsWith('/'+slug))).toHaveLength(1)
})

it('behåller redan godkända kandidater om den andra sökningen tillfälligt nekas',async()=>{
  const send=vi.fn<typeof fetch>()
    .mockResolvedValueOnce(envelope([record]))
    .mockResolvedValueOnce(envelope(record))
    .mockResolvedValueOnce(new Response(null,{status:429}))
  const recipes=await receptApiClient('mock',async()=>true,send).recipes(21,()=>0,undefined,undefined,{
    start:'2027-01-04',settings:defaults,preferences:[],history:new Set(),
  })
  expect(recipes.map(recipe=>recipe.external?.slug)).toEqual([slug])
  expect(send).toHaveBeenCalledTimes(3)
})

it('klassificerar en okänd provrätt enbart med granskade entydiga ingredienser och bevarar identiteten vid namnbyte',()=>{
  const variant={...record,title:'Söndagsplåten enligt Anna'}
  expect(normalizeReceptApi(variant,slug,expires())).toBeUndefined()
  const accepted=normalizeReceptApi(variant,slug,expires(),true)!
  expect(accepted.category).toBe('Kyckling')
  expect(accepted.dishGroup).toMatch(/^ext-/)
  const renamed={...variant,slug:'annan-url',title:'Vår familjs kycklingplåt',ingredients:[...variant.ingredients].reverse()}
  expect(normalizeReceptApi(renamed,renamed.slug,expires(),true)?.dishGroup).toBe(accepted.dishGroup)
  expect(normalizeReceptApi({...variant,allergens:['fisk']},slug,expires(),true)).toBeUndefined()
  expect(normalizeReceptApi({...variant,ingredients:[...variant.ingredients,{
    amount:100,unit:'g',ingredient:{name_sv:'Nötfärs',category:'kott',allergens:[]},
  }]},slug,expires(),true)).toBeUndefined()
  expect(normalizeReceptApi({...variant,ingredients:[variant.ingredients[1],{
    amount:100,unit:'g',ingredient:{name_sv:'Tomat',category:'frukt',allergens:[]},
  }]},slug,expires(),true)).toBeUndefined()
  const plan=planRecipes({settings:defaults,preferences:[],history:new Set([accepted.dishGroup!]),favorites:new Set(),
    slots:[{day:0,slot:0}],external:[accepted],random:()=>0})
  expect(plan.some(({recipe})=>recipe.external)).toBe(false)
})
