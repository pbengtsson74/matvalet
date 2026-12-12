import { expect, test } from 'vitest'
import { storeList } from '../src/store-export'
import type { Item } from '../supabase/functions/_shared/domain.ts'

const item = (name:string,amount:number,unit:string,flags:Partial<Item>={}):Item =>
  ({key:name,name,amount,unit,group:'Övrigt',...flags})

test('normaliserar säkra namn och enheter utan att blanda råvaror eller måttslag',()=>{
  const items = [
    item('Nötfärs',400,'g'), item('nötfärs',0.4,'kg'),
    item('Gula lökar',2,'st'), item('gul lök',1,'styck'), item('gul lök',300,'g'),
    item('Rödlök',2,'st'), item('Potatisar',0.5,'kg'), item('potatis',1000,'g'),
    item('Vispgrädde',3,'dl'), item('vispgrädde',20,'cl'),
    item('Matlagningsgrädde',1,'dl'),
  ]
  expect(storeList(items,false)).toBe([
    'Nötfärs 800 g','Gul lök 3 st','Gul lök 300 g','Rödlök 2 st',
    'Potatis 1,5 kg','Vispgrädde 5 dl','Matlagningsgrädde 1 dl',
  ].join('\n'))
})

test('filtrerar före summering och lämnar handlingslistan orörd',()=>{
  const items = [
    item('Pasta',500,'g'), item('pasta',1,'kg',{checked:true}),
    item('Ris',300,'g',{home:true}), item('Mjöl',200,'g',{deleted:true}),
  ]
  const original = structuredClone(items)
  expect(storeList(items,true)).toBe('Pasta 500 g')
  expect(storeList(items,false)).toBe('Pasta 1,5 kg\nRis 300 g')
  expect(items).toEqual(original)
})
