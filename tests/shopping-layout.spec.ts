import { expect,test } from '@playwright/test'

const preview=process.env.MATVALET_PREVIEW_URL??'http://127.0.0.1:4174/matvalet/preview/'

for(const [width,height] of [[320,568],[360,640],[390,844],[412,915],[1366,768]]) {
  test(`handlingslistans kolumner linjerar vid ${width} × ${height} i båda teman`,async({page})=>{
    await page.setViewportSize({width,height})
    await page.goto(new URL('#shop',preview).href)
    const name='Extra långa fullkornsmakaroner med tomat och basilika'
    await page.getByRole('button',{name:'Lägg till',exact:true}).click()
    const add=page.getByRole('dialog',{name:'Lägg till vara'})
    await add.getByLabel('Vara',{exact:true}).fill(name)
    await add.getByLabel('Mängd').fill('9999.99')
    await add.getByLabel('Enhet').selectOption('kg')
    await add.getByRole('button',{name:'Spara',exact:true}).click()
    const manual=page.locator('.shop-row').filter({hasText:name})
    await expect(manual.getByText('Manuell vara')).toBeVisible()
    expect(await page.locator('.shop-group').count()).toBeGreaterThan(1)
    const home=manual.getByRole('button',{name:'Hemma: '+name})
    await home.click()
    await expect(manual.getByText('Finns hemma')).toBeVisible()
    await manual.getByRole('checkbox').click()
    await expect(manual.getByText('Köpt',{exact:true})).toBeVisible()
    for(const colorScheme of ['light','dark'] as const){
      await page.emulateMedia({colorScheme})
      await expect(page.locator('body')).toHaveCSS('background-color',colorScheme==='dark'?'rgb(48, 58, 53)':'rgb(242, 244, 238)')
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      const rows=await page.locator('.shop-row').evaluateAll(nodes=>nodes.map(row=>[
        'input[type=checkbox]','.check-label > span','.shop-home','.shop-amount','.shop-edit > svg',
      ].map(selector=>{
        const {left,width}=row.querySelector(selector)!.getBoundingClientRect()
        return {left,width}
      })))
      for(const row of rows) expect(row).toEqual(rows[0])
      await expect(manual.locator('.shop-amount')).toHaveCSS('text-align','right')
      for(const control of [home,manual.getByRole('button',{name:'Ändra '+name}),manual.locator('label')]){
        expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44)
      }
      const lines=await manual.locator('.check-label > span > span').evaluate(node=>{
        const range=document.createRange()
        range.selectNodeContents(node)
        return range.getClientRects().length
      })
      if(width<900) expect(lines).toBeGreaterThan(1)
    }
    await manual.getByRole('button',{name:'Ändra '+name}).click()
    await expect(page.getByRole('dialog').getByLabel('Mängd')).toHaveValue('9999.99')
  })
}
