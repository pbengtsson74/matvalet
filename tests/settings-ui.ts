import { expect,type Page } from '@playwright/test'

export async function expandSettings(page:Page,name?:string) {
  const section=page.locator('.settings-grid > details')
    .filter(name?{has:page.locator('summary').getByText(name,{exact:true})}:{})
  await expect(section.first()).toBeVisible()
  await section.evaluateAll(nodes=>nodes.forEach(node=>{(node as HTMLDetailsElement).open=true}))
}
