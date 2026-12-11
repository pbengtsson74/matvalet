import { describe, expect, it } from 'vitest'
import { decide, defaults, groceries, groups, isoWeek, scale, weekAt, type Proposal } from '../supabase/functions/_shared/domain.ts'
import { fallback, reserve, validateRecipes } from '../supabase/functions/_shared/recipes.ts'

describe('veckoplanering',()=>{
  it('byter vecka på fredagen enligt Stockholm och hanterar ISO-årsskifte',()=>{
    expect(weekAt(new Date('2026-12-31T22:59:59Z'))).toBe('2026-12-28')
    expect(weekAt(new Date('2026-12-31T23:00:00Z'))).toBe('2027-01-04')
    expect(isoWeek('2026-12-28')).toEqual({year:2026,week:53})
    expect(isoWeek('2024-12-30')).toEqual({year:2025,week:1})
    expect(weekAt(new Date('2026-06-11T22:00:00Z'))).toBe('2026-06-15')
  })
  it('växlar utslagsrösten bara vid faktiska likaresultat och fortsätter nästa vecka',()=>{
    const options: Proposal[] = Array.from({length:6},(_,i)=>({id:String(i),day:Math.floor(i/2),slot:i%2,recipe:reserve[i]}))
    const result=decide(options,{a:{0:'0',1:'2',2:'4'},b:{0:'1',1:'2',2:'5'}},['a','b'],0)
    expect(result.meals.map(m=>m.proposal)).toEqual(['0','2','5'])
    expect(result.meals.map(m=>m.decider)).toEqual(['a',undefined,'b'])
    expect(decide(options.slice(0,2),{a:{0:'0'},b:{0:'1'}},['a','b'],result.next).meals[0].decider).toBe('a')
    expect(decide(options,{},['a','b'],0).meals.every(m=>m.reason==='Automatiskt vald')).toBe(true)
  })
  it('skalar portioner, summerar kompatibla enheter och bevarar avbockning och manuella varor',()=>{
    const base=reserve[0]
    const options:Proposal[]=[
      {id:'a',day:0,slot:0,recipe:{...base,ingredients:[{name:'Kycklingfiléer',amount:400,unit:'g',group:groups[1]},{name:'olja',amount:2,unit:'msk',group:groups[4]},{name:'gul lök',amount:1,unit:'st',group:groups[0]}]}},
      {id:'b',day:1,slot:0,recipe:{...base,ingredients:[{name:'kycklingfilé',amount:.6,unit:'kg',group:groups[1]},{name:'olja',amount:1,unit:'cl',group:groups[4]},{name:'rödlök',amount:1,unit:'st',group:groups[0]}]}},
    ]
    const meals=decide(options,{},['a','b'],0).meals
    expect(scale(options[0].recipe,2)[0].amount).toBe(200)
    const list=groceries(meals,options)
    expect(list.map(i=>[i.name,i.amount,i.unit])).toEqual([['kycklingfilé',1,'kg'],['olja',40,'ml'],['gul lök',1,'st'],['rödlök',1,'st']])
    const previous=list.map(i=>({...i,checked:true})).concat([{...list[0],name:'Glass',key:'manual:1',manual:true,checked:true} as typeof list[0]&{checked:boolean}])
    const updated=groceries([{...meals[0],portions:8},meals[1]],options,previous)
    expect(updated[0]).toMatchObject({amount:1.4,checked:false,changed:true})
    expect(updated.find(i=>i.name==='rödlök')?.checked).toBe(true)
    expect(updated.find(i=>i.name==='Glass')?.checked).toBe(true)
  })
})
describe('generering',()=>{
  it('väljer kompletta unika reservrecept enligt inställningarna',()=>{
    expect(reserve.length).toBeGreaterThanOrEqual(30)
    const meals=fallback(defaults,[{avoid:[],allergies:['fisk'],favorites:['Pannbiff med lök och potatis']}],['Krämig citronkyckling'],'2026-12-14')
    expect(meals).toHaveLength(12)
    expect(meals[0].name).toBe('Pannbiff med lök och potatis')
    expect(new Set(meals.map(r=>r.name)).size).toBe(12)
    expect(meals.every(r=>!['Fisk','Skaldjur'].includes(r.category)&&r.minutes<=40&&r.portions===4)).toBe(true)
  })
  it('avvisar AI-svar med fel antal, saknad data, otillåten enhet, tid eller allergen',()=>{
    const recipes=fallback(defaults,[],[],'2026-12-14')
    expect(()=>validateRecipes(recipes.slice(1),defaults,[],[])).toThrow()
    expect(()=>validateRecipes([{...recipes[0],minutes:41},...recipes.slice(1)],defaults,[],[])).toThrow()
    expect(()=>validateRecipes([{...recipes[0],steps:[]},...recipes.slice(1)],defaults,[],[])).toThrow()
    const mutated=[{...recipes[0],ingredients:[...recipes[0].ingredients,{name:'lax',amount:2,unit:'g',group:groups[1]}]},...recipes.slice(1)]
    expect(()=>validateRecipes(mutated,defaults,[],[])).toThrow()
    mutated[0].ingredients[0]={name:'kyckling',amount:0,unit:'näve',group:groups[1]}
    expect(()=>validateRecipes(mutated,defaults,[],[])).toThrow()
  })
})

it('skickar ett schema och validerar det mockade Workers AI-svaret',async()=>{
  const {generateWithAI}=await import('../supabase/functions/_shared/ai.ts')
  const settings={...defaults,days:[0],options:2}
  const fixtures=fallback(settings,[],[],'2026-12-14')
  const c={lease:'test',start:'2026-12-14',settings,prefs:[{avoid:['alice@example.test'],allergies:[],favorites:[]}],history:[],signals:[],useAI:true}
  const result=await generateWithAI(c,{account:'test',token:'test'},async(_url,options)=>{
    expect(options?.body).toContain('"json_schema"')
    expect(options?.body).not.toContain('alice@example.test')
    const recipes=fixtures.map(recipe=>Object.fromEntries(Object.entries(recipe).filter(([key])=>key!=='pricing'&&key!=='price')))
    return Response.json({success:true,result:{response:{recipes}}})
  })
  expect(result).toEqual(fixtures)
  await expect(generateWithAI(c,{account:'test',token:'test'},async()=>new Response('',{status:429}))).rejects.toThrow()
})

it('utesluter mjölkprotein och ägg utan att behandla rostad eller lägg som allergener',async()=>{
  const {fits}=await import('../supabase/functions/_shared/recipes.ts')
  const profile={avoid:[],allergies:['ägg','mjölkprotein'],favorites:[]}
  expect(fits(reserve[0],defaults,[profile],[])).toBe(false)
  const roast=reserve.find(r=>r.name==='Kycklingplåt med rostad potatis')!
  expect(fits(roast,defaults,[profile],[])).toBe(true)
})
