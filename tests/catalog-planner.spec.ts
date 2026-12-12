import { expect, test, type Page } from '@playwright/test'

const url=process.env.MATVALET_PREVIEW_URL??'http://127.0.0.1:4174/matvalet/preview/'
const nav=(page:Page,name:string)=>page.getByRole('navigation').getByRole('button',{name,exact:true}).click()
const recipeChoices=(page:Page)=>page.locator('.voting-recipes').getByRole('button',{name:/^Välj /})
async function changeAll(page:Page) {
  await page.getByRole('button',{name:'Slumpa alla',exact:true}).click()
  await page.getByRole('dialog').getByRole('button',{name:'Skapa nya förslag'}).click()
}

test('MAT-021–024: planerar offline och behåller den befintliga veckan när urvalet inte räcker',async({page,context})=>{
  const external:string[]=[]
  context.on('request',request=>{if(new URL(request.url()).origin!==new URL(url).origin) external.push(request.url())})
  await page.goto(url)
  await nav(page,'Mina val')
  await expect(recipeChoices(page)).toHaveCount(3)
  await page.evaluate(async()=>{
    await navigator.serviceWorker.ready
    if(!navigator.serviceWorker.controller) await new Promise<void>(resolve=>{
      navigator.serviceWorker.addEventListener('controllerchange',()=>resolve(),{once:true})
    })
  })
  await context.setOffline(true)
  await page.reload({waitUntil:'domcontentloaded'})
  await expect(recipeChoices(page)).toHaveCount(3)
  await nav(page,'Inställningar')
  await page.getByLabel('Maxpris per portion (kr)').fill('1')
  await page.getByRole('button',{name:'Spara gemensamma inställningar'}).click()
  await expect(page.getByText('Inställningarna sparades för kommande förslag.')).toBeVisible()
  await nav(page,'Mina val')
  await expect(recipeChoices(page)).toHaveCount(3)
  const before=await recipeChoices(page).evaluateAll(choices=>choices.map(choice=>choice.getAttribute('aria-label')))
  const saved=()=>page.evaluate(()=>localStorage.getItem('bengtssons-preview-example-v1'))
  const savedBefore=await saved()
  for(const colorScheme of ['light','dark'] as const) {
    await page.emulateMedia({colorScheme})
    await changeAll(page)
    const shortage=page.getByRole('dialog',{name:'För få recept att välja mellan'})
    await expect(shortage).toBeVisible()
    await expect(shortage).toContainText('Inga recept matchar dina nuvarande inställningar.')
    await expect(shortage).toContainText('Du har angett ett maxpris på 1 kr per portion.')
    await expect(shortage).toContainText('Dina tidigare matförslag finns kvar.')
    await expect(shortage).not.toContainText('rättgrupper')
    if(colorScheme==='dark') await shortage.getByRole('button',{name:'Ändra inställningar'}).click()
    else await shortage.getByRole('button',{name:'Stäng',exact:true}).click()
    await expect(shortage).toHaveCount(0)
    expect(await saved()).toBe(savedBefore)
  }
  await expect(page.getByLabel('Maxpris per portion (kr)')).toHaveValue('1')
  await page.getByLabel('Maxpris per portion (kr)').fill('')
  await page.getByLabel('Max tillagningstid (min)').fill('5')
  await page.getByRole('button',{name:'Spara gemensamma inställningar'}).click()
  await expect(page.getByText('Inställningarna sparades för kommande förslag.')).toBeVisible()
  await nav(page,'Mina val')
  await changeAll(page)
  const timeShortage=page.getByRole('dialog',{name:'För få recept att välja mellan'})
  await expect(timeShortage).toContainText('Du har angett högst 5 minuter.')
  await timeShortage.getByRole('button',{name:'Stäng',exact:true}).click()
  expect(await recipeChoices(page).evaluateAll(choices=>choices.map(choice=>choice.getAttribute('aria-label')))).toEqual(before)
  expect(external).toEqual([])
})

test('MAT-023: hjärtan följer testperson och hushåll utan att påverka röster',async({page,browser})=>{
  await page.goto(url)
  await nav(page,'Mina val')
  await page.getByRole('button',{name:/^Spara som favorit:/}).first().click()
  await expect(page.getByRole('button',{name:/^Ta bort favorit:/})).toHaveCount(1)
  await expect(page.getByText('0 av 4 dagar valda')).toBeVisible()
  await nav(page,'Favoriter')
  await expect(page.getByRole('region',{name:'Sparade favoriter'}).getByRole('button')).toHaveCount(2)
  await nav(page,'Inställningar')
  await page.getByLabel('Testperson för favoriter och matpreferenser').selectOption('guest')
  await nav(page,'Favoriter')
  await expect(page.getByRole('heading',{name:'Inga favoriter än'})).toBeVisible()
  await nav(page,'Inställningar')
  await page.getByLabel('Testperson för favoriter och matpreferenser').selectOption('you')
  await nav(page,'Favoriter')
  await expect(page.getByRole('button',{name:/^Ta bort favorit:/})).toHaveCount(1)

  const otherHouse=new URL(url)
  otherHouse.searchParams.set('household','2')
  await page.goto(otherHouse.href)
  await nav(page,'Favoriter')
  await expect(page.getByRole('heading',{name:'Inga favoriter än'})).toBeVisible()

  const desktop=await browser.newContext({viewport:{width:1310,height:535}})
  try {
    const chromebook=await desktop.newPage()
    await chromebook.goto(url)
    await nav(chromebook,'Mina val')
    await expect(recipeChoices(chromebook)).toHaveCount(3)
    expect(await chromebook.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(1310)
  } finally {await desktop.close()}
})

test('MAT-022: omplanering bevarar historiken och spärrar även arkiverade rättgrupper',async({page})=>{
  await page.goto(url)
  await nav(page,'Inställningar')
  await page.getByRole('button',{name:'Avsluta röstningen'}).click()
  await page.getByRole('button',{name:'Avsluta och skapa matsedel'}).click()
  await expect(page.getByRole('heading',{name:'Matsedel',exact:true})).toBeVisible()
  const finalized=await page.locator('.meal-card h3').allTextContents()
  expect(finalized).toHaveLength(4)
  const blocked=[...finalized]
  const meal=page.locator('.meal-card h3').first()
  for(let i=0;i<2;i++){
    await page.getByRole('button',{name:'Byt rätt',exact:true}).first().click()
    const select=page.getByRole('dialog').getByLabel('Maträtt')
    const options=await select.locator('option').allTextContents()
    const next=options.findIndex(name=>!blocked.includes(name))
    expect(next).toBeGreaterThanOrEqual(0)
    await select.selectOption({index:next})
    await page.getByRole('button',{name:'Spara ändring'}).click()
    await expect(meal).toHaveText(options[next])
    blocked.push(options[next])
  }
  finalized[0]=blocked.at(-1)!
  await page.getByRole('button',{name:'Planera om veckan',exact:true}).click()
  await page.getByRole('button',{name:'Bekräfta omplanering',exact:true}).click()
  await expect(recipeChoices(page)).toHaveCount(3)
  await changeAll(page)
  for(const day of ['Måndag','Tisdag','Onsdag','Torsdag']){
    await page.getByRole('button',{name:day,exact:true}).click()
    const proposed=await recipeChoices(page).evaluateAll(choices=>choices.map(choice=>choice.getAttribute('aria-label')?.slice(5)))
    expect(proposed).toHaveLength(3)
    expect(proposed.some(name=>name&&blocked.includes(name))).toBe(false)
  }
  await nav(page,'Historik')
  await page.getByRole('region',{name:'Sparade veckor'}).getByRole('button',{name:/Vecka/}).first().click()
  await page.getByRole('button',{name:/Tidigare planering 1/}).click()
  await expect(page.locator('.meal-card h3')).toHaveText(finalized)
  await page.getByRole('button',{name:/^Spara som favorit:/}).first().click()
  await expect(page.getByRole('button',{name:/^Ta bort favorit:/})).toHaveCount(1)
})

test('MAT-021: en annan fliks ändring kan inte ersättas från en gammal bekräftelsedialog',async({page,context})=>{
  await page.goto(url)
  await nav(page,'Mina val')
  await page.getByRole('button',{name:'Slumpa alla',exact:true}).click()
  const other=await context.newPage()
  try {
    await other.goto(url)
    await nav(other,'Mina val')
    const saved=()=>other.evaluate(()=>localStorage.getItem('bengtssons-preview-example-v1'))
    const before=await saved()
    await changeAll(other)
    await expect.poll(saved).not.toBe(before)
    const changed=await saved()
    await page.bringToFront()
    await page.getByRole('dialog').getByRole('button',{name:'Skapa nya förslag'}).click()
    await expect(page.getByRole('alert')).toContainText('ändrats i en annan flik')
    expect(await saved()).toBe(changed)
  } finally {await other.close()}
})
