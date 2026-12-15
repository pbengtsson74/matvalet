import { expect,test,type Page } from '@playwright/test'
import { reserve } from '../supabase/functions/_shared/recipes.ts'
import { nextPlanningWeek } from '../supabase/functions/_shared/schedule.ts'

const preview=process.env.MATVALET_PREVIEW_URL??'http://127.0.0.1:4174/matvalet/preview/'
const internal=reserve.find(recipe=>recipe.name==='Korvstroganoff med ris')!
const external={
  ...internal, name:'Kockens korv med ris',dishGroup:'korvstroganoff',
  external:{slug:'syntetisk',expiresAt:'2099-01-01',source:{name:'Extern källa',url:'https://example.test/recept'},attribution:'ReceptAPI',allergens:[]},
}
async function seedPhotoWeek(page:Page){
  const start=nextPlanningWeek()
  await page.addInitScript(({start,internal,external})=>{
    if(localStorage.getItem('bengtssons-preview-example-v1')) return
    const settings={days:[0],options:2,dinner:2,boxes:2,minutes:40,budget:true,exclude:[],avoidWeeks:3,release:4,ai:false}
    localStorage.setItem('bengtssons-preview-example-v1',JSON.stringify({
      settings,preferences:{avoid:[],allergies:[],favorites:[]},name:'Du',next:0,ratings:{},pauses:[],
      weeks:{[start]:{settings,ballots:{},done:[],status:'open',error:null,meals:[],items:[],
        proposals:[{id:'internal',day:0,slot:0,recipe:internal},{id:'external',day:0,slot:1,recipe:external}]}}
    }))
  },{start,internal,external})
  await page.goto(new URL('#vote',preview).href)
}

test('extern och intern rätt delar lokal bild i omröstning och recept',async({page})=>{
  const outside:string[]=[]
  page.on('request',req=>{if(req.resourceType()==='image'&&/^https?:/.test(req.url())&&new URL(req.url()).origin!==new URL(preview).origin)outside.push(req.url())})
  await seedPhotoWeek(page)
  const choices=page.locator('.voting-recipes article')
  await expect(choices).toHaveCount(2)
  for(const entry of await choices.all()){
    await expect(entry.locator('img')).toHaveAttribute('src','./food/sausage.webp')
    await entry.getByRole('button',{name:/Visa recept för/}).click()
    const dialog=page.getByRole('dialog')
    await expect(dialog.locator('img')).toHaveAttribute('src','./food/sausage.webp')
    await dialog.getByRole('button',{name:'Stäng',exact:true}).click()
  }
  await page.evaluate(start=>{
    const key='bengtssons-preview-example-v1'
    const state=JSON.parse(localStorage.getItem(key)!)
    const week=state.weeks[start]
    week.status='ready'
    week.meals=[{day:0,proposal:'external',portions:4,reason:'Enigt'}]
    localStorage.setItem(key,JSON.stringify(state))
  },nextPlanningWeek())
  await page.reload()
  const menu=page.locator('.meal-card')
  await expect(menu.locator('img')).toHaveAttribute('src','./food/sausage.webp')
  await menu.getByRole('button',{name:/Visa recept/}).click()
  await expect(page.getByRole('dialog').locator('img')).toHaveAttribute('src','./food/sausage.webp')
  expect(outside).toEqual([])
})

test.describe('bildfel före cache',()=>{
  test.use({serviceWorkers:'block'})
  for(const status of [404,200]) test(`bildfel ${status} ersätts med neutral illustration`,async({page})=>{
    await page.route('**/food/sausage.webp',route=>route.fulfill({status,contentType:'image/webp',body:'ogiltig bild'}))
    await seedPhotoWeek(page)
    const photo=page.locator('.voting-recipes .food-photo').first()
    await expect(photo.locator('img')).toHaveAttribute('src',/^data:image\/svg\+xml,/)
    await expect.poll(()=>photo.locator('img').evaluate((img:HTMLImageElement)=>img.naturalWidth)).toBe(800)
    await expect(photo.getByText('Illustration',{exact:true})).toBeVisible()
  })
})

test('service worker förladdar neutral bild, cachar visade motiv och ger neutral bild offline',async({page,context})=>{
  await seedPhotoWeek(page)
  await page.evaluate(async()=>{
    await navigator.serviceWorker.ready
    if(!navigator.serviceWorker.controller) await new Promise<void>(resolve=>{
      navigator.serviceWorker.addEventListener('controllerchange',()=>resolve(),{once:true})
    })
  })
  // Reload after activation so image requests are controlled by the worker.
  await page.reload()
  const photo=page.locator('.voting-recipes img').first()
  await expect.poll(()=>photo.evaluate((img:HTMLImageElement)=>img.naturalWidth)).toBe(344)
  const cachedFoods=()=>page.evaluate(async()=>(await Promise.all((await caches.keys()).map(async key=>
    (await (await caches.open(key)).keys()).map(({url})=>new URL(url).pathname)))).flat())
  await expect.poll(cachedFoods).toEqual(expect.arrayContaining([
    new URL('./food/sausage.webp',preview).pathname,
    new URL('./food/neutral.svg',preview).pathname,
  ]))
  expect((await cachedFoods()).some(key=>key.endsWith('/food/casserole.webp'))).toBe(false)
  await context.setOffline(true)
  const widths=await page.evaluate(async()=>Promise.all(['sausage.webp','casserole.webp'].map(async file=>{
    const image=new Image()
    image.src='./food/'+file
    await image.decode()
    return image.naturalWidth
  })))
  expect(widths).toEqual([344,800])
})
