import { expect,test,type Page } from '@playwright/test'
import { reserve } from '../supabase/functions/_shared/recipes.ts'
import { scale } from '../supabase/functions/_shared/domain.ts'
import { nextPlanningWeek } from '../supabase/functions/_shared/schedule.ts'

const preview=process.env.MATVALET_PREVIEW_URL??'http://127.0.0.1:4174/matvalet/preview/'
const internal=reserve.find(recipe=>recipe.name==='Korvstroganoff med ris')!
const external={
  ...internal, name:'Kockens korv med ris',dishGroup:'korvstroganoff',
  external:{slug:'syntetisk',expiresAt:'2099-01-01',source:{name:'Extern källa',url:'https://example.test/recept'},attribution:'ReceptAPI',allergens:['vitpeppar'],seasonings:['vitpeppar']},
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

for(const theme of ['light','dark'] as const) test(`extern och intern rätt delar lokal bild i omröstning och recept: ${theme}`,async({page})=>{
  await page.emulateMedia({colorScheme:theme})
  await page.setViewportSize(theme==='light'?{width:390,height:844}:{width:1366,height:768})
  const outside:string[]=[]
  page.on('request',req=>{if(req.resourceType()==='image'&&/^https?:/.test(req.url())&&new URL(req.url()).origin!==new URL(preview).origin)outside.push(req.url())})
  await seedPhotoWeek(page)
  await expect(page.locator('meta[name=theme-color]').first()).toHaveAttribute('content',theme==='dark'?'#303a35':'#f2f4ee')
  const choices=page.locator('.voting-recipes article')
  await expect(choices).toHaveCount(2)
  for(const entry of await choices.all()){
    await expect(entry.locator('img')).toHaveAttribute('src','./food/IMG-041.webp')
    await expect.poll(()=>entry.locator('img').evaluate((img:HTMLImageElement)=>img.naturalWidth)).toBe(800)
    await entry.getByRole('button',{name:/Visa recept för/}).click()
    const dialog=page.getByRole('dialog')
    await expect(dialog.locator('img')).toHaveAttribute('src','./food/IMG-041.webp')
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
  await expect(menu.locator('img')).toHaveAttribute('src','./food/IMG-041.webp')
  await menu.getByRole('button',{name:/Visa recept/}).click()
  const recipe=page.getByRole('dialog')
  await expect(recipe.locator('img')).toHaveAttribute('src','./food/IMG-041.webp')
  const seasoning=recipe.locator('.ingredients li').filter({hasText:'vitpeppar'})
  await expect(seasoning).toHaveText('vitpepparIngen exakt mängd')
  await recipe.getByRole('spinbutton',{name:'Portioner'}).fill('8')
  const first=scale(external,8)[0]
  await expect(recipe.locator('.ingredients li').first()).toContainText(new Intl.NumberFormat('sv-SE',{maximumFractionDigits:2}).format(first.amount)+' '+first.unit)
  await expect(seasoning).toHaveText('vitpepparIngen exakt mängd')
  await expect(recipe.getByRole('link',{name:/Data från ReceptAPI/})).toHaveAttribute('href','https://receptapi.se/')
  expect(outside).toEqual([])
})

test.describe('bildfel före cache',()=>{
  test.use({serviceWorkers:'block'})
  for(const status of [404,200]) test(`bildfel ${status} ersätts med neutral illustration`,async({page})=>{
    await page.route('**/food/IMG-041.webp',route=>route.fulfill({status,contentType:'image/webp',body:'ogiltig bild'}))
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
  await expect.poll(()=>photo.evaluate((img:HTMLImageElement)=>img.naturalWidth)).toBe(800)
  const cachedFoods=()=>page.evaluate(async()=>(await Promise.all((await caches.keys()).map(async key=>
    (await (await caches.open(key)).keys()).map(({url})=>new URL(url).pathname)))).flat())
  await expect.poll(cachedFoods).toEqual(expect.arrayContaining([
    new URL('./food/IMG-041.webp',preview).pathname,
    new URL('./food/neutral.svg',preview).pathname,
  ]))
  expect((await cachedFoods()).filter(key=>/\/food\//.test(key)).sort()).toEqual([
    new URL('./food/IMG-041.webp',preview).pathname,
    new URL('./food/neutral.svg',preview).pathname,
  ])
  await context.setOffline(true)
  const decoded=await page.evaluate(async()=>Promise.all(['IMG-041.webp','casserole.webp','neutral.svg'].map(async file=>{
    const image=new Image()
    image.src='./food/'+file
    await image.decode()
    const canvas=document.createElement('canvas')
    canvas.width=80
    canvas.height=60
    const context=canvas.getContext('2d')!
    context.drawImage(image,0,0,80,60)
    return {width:image.naturalWidth,height:image.naturalHeight,pixels:canvas.toDataURL()}
  })))
  expect(decoded.map(({width,height})=>[width,height])).toEqual([[800,600],[800,600],[800,600]])
  expect(decoded[0].pixels).not.toBe(decoded[2].pixels)
  expect(decoded[1].pixels).toBe(decoded[2].pixels)
})

test('extern receptdialog släpper utgången data även utan nät och ny ögonblicksbild',async({page,context})=>{
  await page.clock.install()
  const expiry=await page.evaluate(()=>new Date(Date.now()+60000).toISOString())
  await seedPhotoWeek(page)
  await page.evaluate(({start,expiry})=>{
    const key='bengtssons-preview-example-v1'
    const state=JSON.parse(localStorage.getItem(key)!)
    state.weeks[start].proposals[1].recipe.external.expiresAt=expiry
    localStorage.setItem(key,JSON.stringify(state))
  },{start:nextPlanningWeek(),expiry})
  await page.reload()
  await page.getByRole('button',{name:'Visa recept för Kockens korv med ris'}).click()
  await expect(page.getByRole('dialog').getByRole('link',{name:'Extern källa'})).toBeVisible()
  await context.setOffline(true)
  await page.clock.fastForward(61000)
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('öppen inköpsexport rensas vid utgång offline och gammalt serversvar återinför inget',async({page,context})=>{
  await page.clock.install()
  const expiry=await page.evaluate(()=>new Date(Date.now()+60000).toISOString())
  await seedPhotoWeek(page)
  await page.evaluate(({start,expiry})=>{
    const key='bengtssons-preview-example-v1'
    const state=JSON.parse(localStorage.getItem(key)!)
    const week=state.weeks[start]
    const [internal,external]=week.proposals
    const ingredient=(name:string,amount:number)=>({name,amount,unit:'g',group:'Frukt och grönt'})
    internal.recipe.ingredients=[ingredient('potatis',200)]
    external.day=1
    external.recipe.ingredients=[ingredient('rotselleri',300)]
    external.recipe.external.expiresAt=expiry
    week.status='ready'
    week.settings.days=[0,1]
    week.meals=week.proposals.map((p:typeof internal)=>({day:p.day,proposal:p.id,portions:p.recipe.portions,reason:'Enigt'}))
    week.items=[
      {...ingredient('potatis',200),key:'potatis:g'},
      {...ingredient('rotselleri',300),key:'rotselleri:g'},
      {...ingredient('handlistans äpple',100),key:'manual:1',manual:true},
    ]
    localStorage.setItem(key,JSON.stringify(state))
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async(value:string)=>{document.body.dataset.clipboard=value}}})
  },{start:nextPlanningWeek(),expiry})
  await page.getByRole('button',{name:'Handla',exact:true}).click()
  const attribution=page.getByRole('link',{name:/Data från ReceptAPI/})
  await expect(attribution).toBeVisible()
  const open=()=>page.getByRole('button',{name:'Handla hos Willys eller Coop'}).click()
  await open()
  const dialog=page.getByRole('dialog',{name:'Exportera till butik'})
  await expect(dialog.getByLabel('Lista att kopiera')).toHaveValue(/Rotselleri 300 g/)
  await expect(dialog.getByLabel('Lista att kopiera')).not.toHaveValue(/vitpeppar/i)
  await dialog.getByRole('button',{name:'Kopiera produktnamn'}).click()
  await expect(page.locator('body')).toHaveAttribute('data-clipboard',/Rotselleri/)
  await context.setOffline(true)
  await page.clock.fastForward(61000)
  await expect(dialog).toHaveCount(0)
  await expect(attribution).toHaveCount(0)
  await open()
  await expect(dialog.getByLabel('Lista att kopiera')).toHaveValue('Potatis 200 g\nHandlistans äpple 100 g')
  await dialog.getByRole('button',{name:'Kopiera butikslistan'}).click()
  await expect(page.locator('body')).toHaveAttribute('data-clipboard','Potatis 200 g\nHandlistans äpple 100 g')
  await dialog.getByRole('button',{name:'Kopiera produktnamn'}).click()
  await expect(page.locator('body')).toHaveAttribute('data-clipboard','Potatis\nHandlistans äpple')
  await context.setOffline(false)
  await page.clock.fastForward(6000)
  await expect(dialog.getByLabel('Lista att kopiera')).toHaveValue('Potatis 200 g\nHandlistans äpple 100 g')
  await dialog.getByRole('button',{name:'Stäng',exact:true}).click()
  await page.getByRole('button',{name:'Kopiera',exact:true}).click()
  await expect(page.locator('body')).toHaveAttribute('data-clipboard',/potatis 200 g[\s\S]*handlistans äpple 100 g/)
  await page.getByRole('button',{name:'Veckan',exact:true}).click()
  await expect(page.getByText('Kockens korv med ris',{exact:true})).toBeVisible()
  await expect(page.getByText('Receptet är inte längre tillgängligt',{exact:true})).toBeVisible()
})
