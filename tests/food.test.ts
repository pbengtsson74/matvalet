import { expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { fallbackFood, foodImage } from '../src/food'
import { reserve } from '../supabase/functions/_shared/recipes.ts'

it('väljer exempelbild efter typ, kategori eller huvudingrediens och har lokal reservbild',()=>{
  const base={name:'Nytt recept',category:'Oklassificerat',ingredients:[]}
  expect(foodImage({...base,name:'Pasta med kyckling',category:'Kyckling'})).toBe('./food/pasta.webp')
  expect(foodImage({...base,category:'Kyckling'})).toBe('./food/chicken.webp')
  expect(foodImage({...base,ingredients:[{name:'Fläskfilé',amount:500,unit:'g',group:'Kött'}]})).toBe('./food/pork.webp')
  expect(foodImage(base)).toBe(fallbackFood)
  expect(reserve.every(recipe=>existsSync('public/'+foodImage(recipe).slice(2)))).toBe(true)
})
