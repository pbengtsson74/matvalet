import { expect,test } from 'vitest'
import { readFileSync,readdirSync } from 'node:fs'
import { categoryImages,dishImages,foodFiles } from '../src/food-registry'
import { fallbackFood,foodImage,imageName,matchFoodImage } from '../src/food'
import { planningCatalog } from '../supabase/functions/_shared/catalog/planner.ts'
import { reserve } from '../supabase/functions/_shared/recipes.ts'
import type { Recipe } from '../supabase/functions/_shared/domain.ts'

const recipe=(dishGroup:string)=>planningCatalog.find(entry=>entry.dishGroup===dishGroup)!.recipe
const stroganoff=recipe('korvstroganoff')

test('prioriterar exakt grupp och känner igen stavningsvarianter och kocknamn',()=>{
  const expected={src:'./food/sausage.webp',level:'exact'}
  expect(matchFoodImage({...stroganoff,dishGroup:'korvstroganoff',name:'Kockens middag'})).toEqual(expected)
  for(const name of ['Korvstroganoff med ris','Korv STROGANOV med ris','Tinas korv-stroganov med ris','Erik Karlsson: korv stroganoff']){
    expect(matchFoodImage({...stroganoff,name})).toEqual(expected)
  }
  expect(matchFoodImage({...stroganoff,dishGroup:'okand-grupp'}).level).toBe('category')
})

test('prövar kompatibel närbesläktad grupp, kategoribild och neutral bild i rätt ordning',()=>{
  expect(matchFoodImage(recipe('falukorv-appel-curry'))).toEqual({src:'./food/sausage.webp',level:'related'})
  expect(matchFoodImage(recipe('kyckling-med-rostade-rotfrukter'))).toEqual({src:'./food/chicken.webp',level:'category'})
  expect(matchFoodImage(recipe('paprikakorv-mos'))).toEqual({src:fallbackFood,level:'neutral'})
  expect(matchFoodImage({...stroganoff,name:'Okänt',dishGroup:'okand-grupp'})).toEqual({src:fallbackFood,level:'neutral'})
  const noRice={...stroganoff,dishGroup:'korvstroganoff',ingredients:stroganoff.ingredients.filter(i=>i.name!=='ris')}
  expect(foodImage(noRice)).toBe(fallbackFood)
})

test('avvisar motsägande proteinkategorier och bilder som bara visar ett tillbehör',()=>{
  for(const category of ['Vegetariskt','Fisk','Skaldjur','Kyckling','Nöt','Okänt']){
    expect(foodImage({...stroganoff,dishGroup:'korvstroganoff',category})).toBe(fallbackFood)
  }
  expect(foodImage(recipe('morotsbiffar-klyftpotatis'))).toBe(fallbackFood)
  expect(foodImage({...stroganoff,ingredients:[...stroganoff.ingredients,{name:'kycklingfilé',amount:200,unit:'g',group:'Kött och chark'}]})).toBe(fallbackFood)
  expect(foodImage({...stroganoff,name:'Tomatsoppa',category:'Vegetariskt'})).toBe(fallbackFood)
  expect(foodImage({...stroganoff,name:'Tomatsoppa',category:'Vegetariskt',
    ingredients:[{name:'tomater',amount:400,unit:'g',group:'Frukt och grönt'}]})).toBe('./food/soup.webp')
})

test('ReceptAPI och reserven får samma lokala bild från samma rättgrupp',()=>{
  const internal=reserve.find(r=>r.name===stroganoff.name)!
  expect(internal).toBeDefined()
  const external:Recipe={...stroganoff,price:30,name:'Kockens korv med ris',dishGroup:'korvstroganoff',external:{
    slug:'syntetisk',expiresAt:'2028-01-01',source:{name:'Extern källa',url:'https://example.test/recept'},attribution:'ReceptAPI',allergens:[],
  }}
  expect(foodImage(external)).toBe(foodImage(internal))
  expect(reserve.every(r=>foodFiles.includes(foodImage(r).slice(2)))).toBe(true)
})

test('validerar registerreferenser, grupper och unika alias',()=>{
  expect(categoryImages.map(entry=>entry.file)).toEqual(expect.arrayContaining([
    'beef.webp','casserole.webp','chicken.webp','pasta.webp','pizza.webp','pork.webp',
    'potato.webp','rice.webp','sausage.webp','soup.webp','stew.webp','vegetable.webp',
  ]))
  expect(foodFiles).toEqual(readdirSync('public/food').map(file=>'food/'+file).sort())
  for(const entry of dishImages){
    expect(recipe(entry.group)).toBeDefined()
    for(const group of entry.related??[]) expect(recipe(group)).toBeDefined()
    expect(matchFoodImage({...recipe(entry.group),dishGroup:entry.group}).level).toBe('exact')
    for(const group of entry.related??[]){
      const matched=matchFoodImage({...recipe(group),dishGroup:group})
      expect(matched.src).toBe('./food/'+entry.file)
    }
  }
  const exact=dishImages.map(entry=>entry.group)
  expect(new Set(exact).size).toBe(exact.length)
  const aliases=dishImages.flatMap(entry=>entry.aliases.map(imageName))
  expect(new Set(aliases).size).toBe(aliases.length)
  for(const path of foodFiles){
    expect(path).toMatch(/^food\/(?:[a-z0-9-]+\.webp|neutral\.svg)$/)
    const buffer=readFileSync('public/'+path)
    if(path.endsWith('.webp')) expect(buffer.subarray(8,12).toString()).toBe('WEBP')
    else expect(buffer.toString()).toContain('viewBox="0 0 800 600"')
  }
})
