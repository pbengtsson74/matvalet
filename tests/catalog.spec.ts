import { expect,test } from '@playwright/test'

test('fristående MAT-020-pilot granskar, skalar och underkänner recept utan externa anrop',async({page})=>{
  const base=process.env.MATVALET_PREVIEW_URL??'http://127.0.0.1:4174/matvalet/preview/'
  const outside:string[]=[]
  page.on('request',req=>{if(!req.url().startsWith(base)) outside.push(req.url())})
  await page.goto(new URL('catalog.html',base).href)
  await expect(page.getByRole('heading',{name:'Receptkatalog'})).toBeVisible()
  await expect(page.getByText(/12 godkända recept/)).toBeVisible()
  const ingredients=page.locator('article > .ingredients')
  await expect(ingredients.getByText('500 g',{exact:true})).toBeVisible()
  await page.getByRole('combobox',{name:'Portioner',exact:true}).selectOption('8')
  await expect(ingredients.getByText('1\u00a0000 g',{exact:true})).toBeVisible()
  await page.getByText('Handlingslista för 8 portioner',{exact:true}).click()
  await expect(page.locator('article > details').first().getByText('1 kg',{exact:true})).toBeVisible()
  await page.getByLabel('Prova uteslutningar').fill('mjölk')
  await expect(page.getByText('Spärrat i provet: mjölk')).toBeVisible()
  await page.getByRole('button',{name:'Tunna pannkakor',exact:true}).click()
  await expect(page.getByRole('link',{name:'CC BY-SA 4.0'})).toBeVisible()
  await expect(page.getByRole('link',{name:'Wikibooks revision 21243'})).toBeVisible()
  await page.getByText('Prova granskningsbeslut',{exact:true}).click()
  await page.getByRole('button',{name:'Skapa testutkast'}).click()
  await page.getByRole('button',{name:'Avvisa utkast'}).click()
  await expect(page.getByText(/12 godkända recept/)).toBeVisible()
  await page.getByRole('combobox',{name:'Version',exact:true}).selectOption('1')
  await page.getByRole('button',{name:'Avpublicera version'}).click()
  await expect(page.getByText(/11 godkända recept/)).toBeVisible()
  expect(outside).toEqual([])
})

test('den utökade katalogen visar 200 recept, kan sökas och öppnar granskade egna recept',async({page})=>{
  const base=process.env.MATVALET_PREVIEW_URL??'http://127.0.0.1:4174/matvalet/preview/'
  await page.goto(new URL('catalog.html?expanded=1',base).href)
  await expect(page.getByText(/200 godkända recept/)).toBeVisible()
  await page.getByLabel('Sök recept').fill('Jordnötskyckling')
  await page.getByRole('button',{name:'Jordnötskyckling med gurka och ris',exact:true}).click()
  await expect(page.getByRole('heading',{name:'Jordnötskyckling med gurka och ris'})).toBeVisible()
  await expect(page.getByText('Identifierat i receptet: jordnötter.')).toBeVisible()
  await expect(page.getByText('Matvalets egna vardagsrecept')).toBeVisible()
  await page.getByRole('combobox',{name:'Portioner',exact:true}).selectOption('8')
  await expect(page.locator('article > .ingredients').getByText('130 g',{exact:true})).toBeVisible()
})
