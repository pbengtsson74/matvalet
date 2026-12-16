import { expect,test } from '@playwright/test'
import { mkdir } from 'node:fs/promises'

const preview=process.env.MATVALET_PREVIEW_URL??'http://127.0.0.1:4174/matvalet/preview/'

for(const [width,height] of [[320,568],[360,640],[390,844],[412,915],[1366,768]]) {
  test(`kompakta inställningar vid ${width} × ${height} i båda teman`,async({page})=>{
    const output=process.env.MATVALET_SETTINGS_SCREENSHOTS
    if(output) await mkdir(output,{recursive:true})
    await page.setViewportSize({width,height})
    for(const colorScheme of ['light','dark'] as const){
      await page.emulateMedia({colorScheme})
      await page.goto(new URL('#settings',preview).href)
      await expect(page.getByRole('heading',{name:'Mer',exact:true})).toBeVisible()
      await expect(page.locator('body')).toHaveCSS('background-color',colorScheme==='dark'?'rgb(48, 58, 53)':'rgb(242, 244, 238)')
      const sections=page.locator('.settings-grid > details')
      await expect(sections).toHaveCount(12)
      const bounds=()=>sections.evaluateAll(nodes=>nodes.map(node=>{
        const {top,bottom}=node.getBoundingClientRect()
        return {top:top+scrollY,bottom:bottom+scrollY}
      }))
      const collapsed=await bounds()
      const columns=width>=900?2:1
      for(let index=columns;index<collapsed.length;index++){
        const gap=collapsed[index].top-collapsed[index-columns].bottom
        expect(gap).toBeGreaterThanOrEqual(6)
        expect(gap).toBeLessThanOrEqual(8)
      }
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      if(output) await page.screenshot({path:output+'/'+width+'x'+height+'-'+colorScheme+'.png',fullPage:true})
      for(let index=0;index<collapsed.length;index++){
        const section=sections.nth(index)
        const summary=section.locator('summary').first()
        await expect(summary).toHaveCSS('min-height','49px')
        await summary.click()
        await expect(section).toHaveJSProperty('open',true)
        const expanded=await bounds()
        expect(expanded[index].bottom-expanded[index].top).toBeGreaterThan(collapsed[index].bottom-collapsed[index].top)
        if(index+columns<expanded.length){
          expect(expanded[index+columns].top).toBeGreaterThan(collapsed[index+columns].top)
          expect(expanded[index+columns].top-expanded[index].bottom).toBeCloseTo(8)
        }
        await summary.click()
        await expect(section).toHaveJSProperty('open',false)
        expect(await bounds()).toEqual(collapsed)
      }
    }
  })
}

for(const role of ['systemadministratör','hushållsägare','medlem'] as const){
  test(`Installera och Om ligger sist under Mer för ${role}`,async({page})=>{
    if(role==='medlem') await page.addInitScript(()=>{
      sessionStorage.setItem('bengtssons-preview-household-simulation-viewer',JSON.stringify({household:2,id:'guest'}))
    })
    const url=new URL('#settings',preview)
    if(role!=='systemadministratör') url.searchParams.set('household','2')
    const expected=[
      'Hushåll','Mina matpreferenser','Gemensamma matval',
      ...(role==='systemadministratör'?['Systemadministration']:[]),
      'Matpreferenser','Utseende',
      ...(role!=='medlem'?['Veckans röstning']:[]),
      'Notiser och planering','Planeringsuppehåll',
      ...(role!=='medlem'?['Testverktyg']:[]),
      'Installera Matvalet','Om Matvalet',
    ]
    for(const [width,height] of [[390,844],[1366,768]]){
      await page.setViewportSize({width,height})
      for(const colorScheme of ['light','dark'] as const){
        await page.emulateMedia({colorScheme})
        await page.goto(url.href)
        const summaries=page.locator('.settings-grid > details > summary')
        await expect(summaries).toHaveText(expected)
        const install=summaries.nth(expected.length-2)
        await install.click()
        const instructions=install.locator('..')
        await expect(instructions.getByText('Android',{exact:true})).toBeVisible()
        await expect(instructions.getByText('iPhone',{exact:true})).toBeVisible()
        await install.click()
        const about=summaries.last()
        await about.click()
        await expect(about.locator('..').getByRole('link',{name:/Data från ReceptAPI/})).toHaveAttribute('href','https://receptapi.se/')
        await about.click()
      }
    }
  })
}
