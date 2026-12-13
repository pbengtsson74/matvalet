import { expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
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

it('behåller PWA-identiteten och levererar Matvalet-ikoner i rätt storlek',()=>{
  const manifest=JSON.parse(readFileSync('public/manifest.webmanifest','utf8'))
  expect(manifest).toMatchObject({name:'Matvalet',short_name:'Matvalet',id:'./',start_url:'./',scope:'./',display:'standalone'})
  expect(manifest.icons).toContainEqual({src:'icon-maskable-512.png',sizes:'512x512',type:'image/png',purpose:'maskable'})
  for(const [file,size] of [['icon-192.png',192],['icon-512.png',512],['icon-maskable-512.png',512],['apple-touch-icon.png',180]] as const){
    const png=readFileSync('public/'+file)
    expect([png.readUInt32BE(16),png.readUInt32BE(20)]).toEqual([size,size])
  }
  const favicon=readFileSync('public/favicon.ico')
  expect(favicon.readUInt16LE(4)).toBe(3)
  expect([favicon[6],favicon[22],favicon[38]].sort((a,b)=>a-b)).toEqual([16,32,48])
  expect(readFileSync('public/brand-mark.svg','utf8')).toContain('viewBox="0 0 64 64"')
})
