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
      await expect(page.locator('body')).toHaveCSS('background-color',colorScheme==='dark'?'rgb(30, 43, 39)':'rgb(242, 244, 238)')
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
