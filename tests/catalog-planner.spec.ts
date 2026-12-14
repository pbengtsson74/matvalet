import { expect, test, type Page } from '@playwright/test'

const url=process.env.MATVALET_PREVIEW_URL??'http://127.0.0.1:4174/matvalet/preview/'
const nav=(page:Page,name:string)=>page.getByRole('navigation').getByRole('button',{name,exact:true}).click()
const recipeChoices=(page:Page)=>page.locator('.voting-recipes').getByRole('button',{name:/^Välj /})
test('planerar offline och visar begriplig brist utan att spara ett misslyckat försök',async({page,context})=>{
  const external:string[]=[]
  context.on('request',request=>{if(new URL(request.url()).origin!==new URL(url).origin) external.push(request.url())})
  await page.goto(url)
  await nav(page,'Mina val')
  await expect(recipeChoices(page)).toHaveCount(2)
  await page.evaluate(async()=>{
    await navigator.serviceWorker.ready
    if(!navigator.serviceWorker.controller) await new Promise<void>(resolve=>{
      navigator.serviceWorker.addEventListener('controllerchange',()=>resolve(),{once:true})
    })
  })
  await context.setOffline(true)
  await page.reload({waitUntil:'domcontentloaded'})
  await expect(recipeChoices(page)).toHaveCount(2)
  await page.getByRole('button',{name:'Nästa vecka',exact:true}).click()
  await nav(page,'Inställningar')
  await page.getByLabel('Maxpris per portion (kr)').fill('1')
  await page.getByRole('button',{name:'Spara gemensamma inställningar'}).click()
  await expect(page.getByText('Inställningarna sparades för kommande förslag.')).toBeVisible()
  await nav(page,'Mina val')
  const generate=page.getByRole('button',{name:'Generera matförslag'})
  const saved=()=>page.evaluate(()=>localStorage.getItem('bengtssons-preview-example-v1'))
  const savedBefore=await saved()
  for(const colorScheme of ['light','dark'] as const) {
    await page.emulateMedia({colorScheme})
    await generate.click()
    const shortage=page.getByRole('dialog',{name:'För få recept att välja mellan'})
    await expect(shortage).toContainText('Du har angett ett maxpris på 1 kr per portion.')
    await expect(shortage).not.toContainText('rättgrupper')
    if(colorScheme==='dark') await shortage.getByRole('button',{name:'Ändra inställningar'}).click()
    else await shortage.getByRole('button',{name:'Stäng',exact:true}).click()
    expect(await saved()).toBe(savedBefore)
  }
  await page.getByLabel('Maxpris per portion (kr)').fill('')
  await page.getByRole('button',{name:'Spara gemensamma inställningar'}).click()
  await nav(page,'Mina val')
  await generate.click()
  await expect(recipeChoices(page)).toHaveCount(2)
  await expect(generate).toHaveCount(0)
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
    await expect(recipeChoices(chromebook)).toHaveCount(2)
    expect(await chromebook.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(1310)
  } finally {await desktop.close()}
})

test('samtidiga flikar kan inte ersätta veckans redan skapade förslag',async({page,context})=>{
  await page.goto(url)
  await nav(page,'Mina val')
  await page.getByRole('button',{name:'Nästa vecka',exact:true}).click()
  const other=await context.newPage()
  try {
    await other.goto(page.url())
    const generate=(view:Page)=>view.getByRole('button',{name:'Generera matförslag'})
    await expect(generate(page)).toBeVisible()
    await expect(generate(other)).toBeVisible()
    const release=await page.evaluateHandle(()=>new Promise<()=>void>((ready,reject)=>{
      const key='bengtssons-preview-example-v1'
      // Queue both browser actions before the first can hide the other's button.
      void navigator.locks.request(key,()=>new Promise<void>(unlock=>ready(unlock))).catch(reject)
    }))
    try {
      await Promise.all([generate(page).click(),generate(other).click()])
    } finally {
      await release.evaluate(unlock=>unlock())
      await release.dispose()
    }
    const choices=(view:Page)=>recipeChoices(view).evaluateAll(rows=>rows.map(row=>row.getAttribute('aria-label')))
    await expect.poll(()=>choices(other)).toHaveLength(2)
    expect(await choices(page)).toEqual(await choices(other))
    await expect(generate(page)).toHaveCount(0)
    await expect(generate(other)).toHaveCount(0)
  } finally {await other.close()}
})

test('MAT-031: Bengtssons profil är förberedd och inställningar sparas per hushåll',async({page})=>{
  await page.goto(url)
  await nav(page,'Inställningar')
  const settings=page.getByRole('region',{name:'Matpreferenser',exact:true})
  await expect(settings.getByRole('combobox',{name:'Kyckling',exact:true})).toHaveValue('often')
  await expect(settings.getByRole('combobox',{name:'Nötkött',exact:true})).toHaveValue('often')
  await expect(settings.getByRole('combobox',{name:'Fläskkött',exact:true})).toHaveValue('often')
  await expect(settings.getByRole('combobox',{name:'Vegetariskt',exact:true})).toHaveValue('fortnightly')
  await expect(settings.getByRole('combobox',{name:'Fisk',exact:true})).toHaveValue('never')
  await expect(settings.getByRole('combobox',{name:'Skaldjur',exact:true})).toHaveValue('never')
  await settings.getByRole('combobox',{name:'Fläskkött',exact:true}).selectOption('weekly')
  await settings.getByRole('button',{name:'Spara matpreferenser'}).click()
  await expect(settings).toContainText('Fläskkött · max 1 gång per vecka')
  await page.reload()
  await expect(settings.getByRole('combobox',{name:'Fläskkött',exact:true})).toHaveValue('weekly')
  expect(await page.getByLabel('Uteslut ingredienser').inputValue()).toContain('bönor')
  const other=new URL(url)
  other.searchParams.set('household','2')
  other.hash='settings'
  await page.goto(other.href)
  await expect(settings.getByRole('combobox',{name:'Fläskkött',exact:true})).toHaveValue('sometimes')
})
