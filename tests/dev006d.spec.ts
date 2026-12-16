import {test,expect} from '@playwright/test'
import {matchFoodImage} from '../src/food'
import {planningCatalog,eligibleRecipes} from '../supabase/functions/_shared/catalog/planner.ts'
import {defaultMealPreferences} from '../supabase/functions/_shared/catalog/meal-preferences.ts'
import {defaults} from '../supabase/functions/_shared/domain.ts'
import {nextPlanningWeek} from '../supabase/functions/_shared/schedule.ts'

const key='bengtssons-preview-example-v1'
const start=nextPlanningWeek()
const preview=process.env.MATVALET_PREVIEW_URL??'http://127.0.0.1:4174/matvalet/preview/'
const settings={...defaults,days:[0,1],options:2,exclude:[]}
const recipes=eligibleRecipes(planningCatalog,settings,[])
const neutral=recipes.filter(r=>matchFoodImage(r).level==='neutral')
const fish=recipes.find(r=>r.category==='Fisk')!
type StoredProposals={recipe:typeof fish}[]

for(const filtered of [false,true]) test(`DEV-006D: ${filtered?'spärrat sparat':'saknat sparat'} förslag`,async({page})=>{
  const proposals=[{id:'monday',day:0,slot:0,recipe:neutral[0]},
    {id:'tuesday',day:1,slot:0,recipe:neutral[1]},{id:'tuesday2',day:1,slot:1,recipe:neutral[2]}]
  if(filtered) proposals.push({id:'fish',day:0,slot:1,recipe:fish})
  await page.addInitScript(({key,start,settings,proposals,filtered,mealPreferences})=>{
    if(localStorage.getItem(key)) return
    localStorage.setItem(key,JSON.stringify({settings,mealPreferences,preferences:{avoid:[],allergies:filtered?['fisk']:[],favorites:[]},
      name:'Du',next:0,ratings:{},pauses:[],weeks:{[start]:{settings,ballots:{you:filtered?{0:'fish'}:{}},
        done:filtered?['you']:[],status:'open',error:null,meals:[],items:[],proposals}}}))
  },{key,start,settings,proposals,filtered,mealPreferences:defaultMealPreferences})
  await page.goto(new URL('#vote',preview).href)
  const cards=page.locator('.voting-recipes article')
  await expect(cards).toHaveCount(1)
  await expect(cards.first().getByRole('heading')).toHaveText(neutral[0].name)
  if(filtered) {
    await expect(page.getByText('En eller flera dagar har bara ett tillåtet förslag.',{exact:false})).toBeVisible()
    await expect(page.getByRole('button',{name:'Komplettera matförslag'})).toHaveCount(0)
    await expect(page.getByText('0 av 2 dagar valda')).toBeVisible()
  } else {
    await page.getByRole('button',{name:'Komplettera matförslag'}).click()
    await expect(cards).toHaveCount(2)
    const groups=await page.evaluate(({key,start})=>JSON.parse(localStorage.getItem(key)!).weeks[start].proposals.map(
      (p:{recipe:{dishGroup:string}})=>p.recipe.dishGroup),{key,start})
    expect(new Set(groups).size).toBe(4)
    await expect(cards.first().getByRole('heading')).toHaveText(neutral[0].name)
  }
  await page.getByRole('button',{name:'Tisdag',exact:true}).click()
  await expect(cards.getByRole('heading')).toHaveText([neutral[1].name,neutral[2].name])
  for(const image of await cards.locator('img').all()) await expect(image).toHaveAttribute('src','./food/neutral.svg')
  await page.getByRole('button',{name:'Måndag',exact:true}).click()
  await expect(cards.first().getByRole('heading')).toHaveText(neutral[0].name)
})

test('DEV-006D: färsk preview i Chromebook visar två rättgrupper per dag',async({page})=>{
  await page.setViewportSize({width:1366,height:768})
  await page.addInitScript(()=>{
    let seed=71
    Math.random=()=>((seed=(seed*1664525+1013904223)>>>0)/2**32)
  })
  await page.goto(new URL('#vote',preview).href)
  const names=[]
  for(const day of ['Måndag','Tisdag','Onsdag','Torsdag']){
    await page.getByRole('button',{name:day,exact:true}).click()
    const headings=page.locator('.voting-recipes h3')
    await expect(headings).toHaveCount(2)
    names.push(...await headings.allTextContents())
  }
  expect(new Set(names).size).toBe(8)
  const weeks=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)!).weeks as Record<string,{proposals:StoredProposals}>,key)
  const coverage=Object.values(weeks).flatMap(week=>week.proposals).map(p=>matchFoodImage(p.recipe).level)
  console.log('DEV-006D previewprov:',JSON.stringify(['exact','related','category','neutral'].map(level=>coverage.filter(value=>value===level).length)))
  expect(coverage).toHaveLength(24)
})
