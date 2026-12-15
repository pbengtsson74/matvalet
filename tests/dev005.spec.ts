import { expect,test } from '@playwright/test'
import { mkdir } from 'node:fs/promises'

const preview=process.env.MATVALET_PREVIEW_URL??'http://127.0.0.1:4174/matvalet/preview/'

test('DEV-005: två rätter, läsbara kontroller och fyra huvudvyer i båda teman',async({page})=>{
  const output=process.env.MATVALET_LAYOUT_OUTPUT
  if(output) await mkdir(output,{recursive:true})
  for(const [width,height] of [[360,640],[390,844],[412,915],[320,568],[1366,768]]){
    await page.setViewportSize({width,height})
    for(const colorScheme of ['light','dark'] as const) {
      await page.emulateMedia({colorScheme})
      await page.goto(new URL('#vote',preview).href)
      await expect(page.getByRole('heading',{name:'Veckan',exact:true})).toBeVisible()
      const nav=page.getByRole('navigation',{name:'Huvudnavigation'})
      await expect(nav.getByRole('button')).toHaveText(['Veckan','Handla','Historik','Mer'])
      const cards=page.locator('.voting-recipes article')
      await expect(cards).toHaveCount(2)
      const [left,right]=await Promise.all([cards.nth(0).boundingBox(),cards.nth(1).boundingBox()])
      const navigation=(await nav.boundingBox())!
      const progress=(await page.locator('.vote-progress').boundingBox())!
      const actions=(await page.locator('.vote-actions').boundingBox())!
      expect(left!.y).toBe(right!.y)
      expect(left!.x+left!.width).toBeLessThan(right!.x)
      const mobile=width<671
      await expect(page.locator('.sidebar')).toHaveCSS('position',mobile?'fixed':'sticky')
      if(width>=360) {
        const bottom=mobile?navigation.y:height
        expect(Math.max(left!.y+left!.height,progress.y+progress.height,actions.y+actions.height)).toBeLessThanOrEqual(bottom)
      }
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      await expect(page.locator('.recipe-link').first()).toHaveCSS('min-height','44px')
      await expect(page.locator('body')).toHaveCSS('background-color',colorScheme==='dark'?'rgb(48, 58, 53)':'rgb(242, 244, 238)')
      if(output) await page.screenshot({path:output+'/'+width+'x'+height+'-'+colorScheme+'.png'})
      await cards.first().locator('h3').evaluate(node=>{node.textContent='En extra lång maträttstitel med ugnsrostad potatis, citronsås, rosmarin och grönsaker'})
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      await cards.first().locator('.recipe-link').click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await page.getByRole('button',{name:'Stäng',exact:true}).click()
      await expect(cards.first().locator('.recipe-choice')).toHaveAttribute('aria-pressed','false')
      await nav.getByRole('button',{name:'Mer'}).click()
      const about=page.locator('summary').getByText('Om Matvalet',{exact:true})
      await expect(about).toBeVisible()
      expect(await page.locator('.settings-grid > details[open]').count()).toBe(0)
      await about.click()
      await expect(page.getByRole('link',{name:/Data från ReceptAPI/})).toHaveAttribute('href','https://receptapi.se/')
      await about.click()
      await expect(page.getByRole('link',{name:/Data från ReceptAPI/})).toBeHidden()
    }
  }
})

test('Mjuk salvia har AA-kontrast och externa källor syns i röstning och recept',async({page})=>{
  await page.emulateMedia({colorScheme:'dark'})
  await page.goto(new URL('#vote',preview).href)
  const choice=page.locator('.recipe-choice').first()
  await choice.click()
  await expect(choice).toHaveAttribute('aria-pressed','true')
  await page.evaluate(()=>{
    const key='bengtssons-preview-example-v1'
    const state=JSON.parse(localStorage.getItem(key)!)
    const active=Object.values(state.weeks as Record<string,{proposals:{recipe:Record<string,unknown>}[];status:string}>).find(week=>week.status==='open')!
    active.proposals[0].recipe.external={
      slug:'syntetisk',expiresAt:new Date(Date.now()+86400000).toISOString(),
      source:{name:'Syntetisk originalkälla',url:'https://example.test/recept'},allergens:[],
    }
    localStorage.setItem(key,JSON.stringify(state))
  })
  await page.reload()
  const checkContrast=async (foreground:string,background=foreground,minimum=4.5)=>{
    const fg=await page.locator(foreground).first().evaluate(node=>getComputedStyle(node).color)
    const bg=await page.locator(background).first().evaluate(node=>getComputedStyle(node).backgroundColor)
    const luminance=(value:string)=>value.match(/\d+/g)!.slice(0,3).map(Number)
      .map(channel=>channel/255).map(channel=>channel<=0.04045?channel/12.92:((channel+0.055)/1.055)**2.4)
      .reduce((sum,channel,index)=>sum+channel*[0.2126,0.7152,0.0722][index],0)
    const [high,low]=[luminance(fg),luminance(bg)].sort((a,b)=>b-a)
    expect((high+0.05)/(low+0.05),foreground+' on '+background).toBeGreaterThanOrEqual(minimum)
  }
  await expect(page.locator('.topbar')).toHaveCSS('background-color','rgb(53, 71, 62)')
  await expect(page.locator('.step.current')).toHaveCSS('background-color','rgb(104, 136, 117)')
  await checkContrast('.topbar .top-avatar','.topbar')
  await checkContrast('.step.current .step-label','.step.current')
  await checkContrast('.recipe-card:not(.selected)')
  await checkContrast('.vote-meta','.recipe-card')
  await checkContrast('.vote-credit a','body')
  await expect(page.locator('.vote-credit').getByRole('link')).toHaveAttribute('href','https://receptapi.se/')
  const info=page.locator('.vote-info')
  await info.locator('summary').click()
  await expect(info.getByRole('link',{name:/Originalkälla/})).toHaveAttribute('href','https://example.test/recept')
  await page.getByRole('button',{name:'Måndag',exact:true}).click()
  await page.locator('.recipe-link').first().click()
  const recipe=page.getByRole('dialog')
  await expect(recipe.getByRole('link',{name:'Syntetisk originalkälla'})).toHaveAttribute('href','https://example.test/recept')
  await expect(recipe.getByRole('link',{name:/Data från ReceptAPI/})).toBeVisible()
  await checkContrast('dialog')
  await checkContrast('dialog .allergy-note')
  await recipe.getByRole('button',{name:'Stäng',exact:true}).click()
  const nav=page.getByRole('navigation',{name:'Huvudnavigation'})
  for(const name of ['Handla','Historik','Mer']){
    await nav.getByRole('button',{name,exact:true}).click()
    await checkContrast('main','body')
    await checkContrast('.nav-link.active')
  }
})

for(const [width,height] of [[390,844],[1366,768]]) for(const colorScheme of ['light','dark'] as const) {
  test(`vänteläge och direkt fastställande vid ${width} × ${height} i ${colorScheme}`,async({page})=>{
    await page.setViewportSize({width,height})
    await page.emulateMedia({colorScheme})
    await page.goto(new URL('#vote',preview).href)
    for(const day of ['Måndag','Tisdag','Onsdag','Torsdag']){
      await page.getByRole('button',{name:day,exact:true}).click()
      await page.getByRole('button',{name:/^Välj /}).first().click()
    }
    await page.getByRole('button',{name:'Bekräfta val',exact:true}).click()
    await page.getByRole('dialog').getByRole('button',{name:'Bekräfta',exact:true}).click()
    await expect(page.getByRole('heading',{name:'Dina val är bekräftade'})).toBeVisible()
    await expect(page.getByText('Inväntar den andra familjemedlemmens val.',{exact:true})).toBeVisible()
    await expect(page.locator('.voting-recipes article')).toHaveCount(2)
    const review=page.getByRole('button',{name:'Granska mina val',exact:true})
    const close=page.getByRole('button',{name:'Fastställ veckomeny',exact:true})
    await expect(review).toHaveClass('secondary')
    await expect(close).toHaveClass('primary')
    const bottom=width<671?(await page.getByRole('navigation').boundingBox())!.y:height
    for(const button of [review,close]){
      const box=(await button.boundingBox())!
      expect(box.height).toBeGreaterThanOrEqual(44)
      expect(box.y+box.height).toBeLessThanOrEqual(bottom)
    }
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await close.click()
    const dialog=page.getByRole('dialog',{name:'Fastställ veckomeny?',exact:true})
    await expect(dialog).toBeInViewport()
    await dialog.getByRole('button',{name:'Avbryt',exact:true}).click()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByText('4 av 4 dagar valda')).toBeVisible()
    await expect(close).toBeVisible()
  })
}
