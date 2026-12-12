import { canonical, rounded, type Item } from '../supabase/functions/_shared/domain.ts'
import { normalizeQuantity } from '../supabase/functions/_shared/pricing.ts'

const productNames = new Map([
  ['kycklingfile','kycklingfilé'], ['kycklingfiléer','kycklingfilé'],
  ['potatisar','potatis'], ['morötter','morot'], ['citroner','citron'],
  ['gula lökar','gul lök'], ['röda lökar','rödlök'],
  ['tomatkross','krossade tomater'],
])
const number = new Intl.NumberFormat('sv-SE', { maximumFractionDigits: 4, useGrouping: false })

const included = (item: Item, onlyRemaining: boolean) =>
  !item.deleted && (!onlyRemaining || (!item.checked && !item.home))
const productName = (name: string) => {
  const key = canonical(name)
  return productNames.get(key) ?? key
}
const capitalize = (name: string) => name.charAt(0).toLocaleUpperCase('sv-SE') + name.slice(1)

export function listsokList(items: Item[], onlyRemaining: boolean) {
  const names = items.filter(item => included(item,onlyRemaining)).map(item => productName(item.name))
  return [...new Set(names)].map(capitalize).join('\n')
}

export function storeList(items: Item[], onlyRemaining: boolean) {
  const sums = new Map<string,{name:string; amount:number; unit:string}>()
  for (const item of items) {
    if (!included(item,onlyRemaining)) continue
    const name = productName(item.name)
    const [amount, unit] = normalizeQuantity(item.amount,item.unit) ?? [item.amount,canonical(item.unit)]
    const key = name + ':' + unit
    const entry = sums.get(key) ?? {name,unit,amount:0}
    entry.amount += amount
    sums.set(key,entry)
  }

  return [...sums.values()].map(({name,amount,unit}) => {
    if (unit === 'kg' && amount < 1) {
      amount *= 1000
      unit = 'g'
    } else if (unit === 'l' && amount < 1) {
      const ml = rounded(amount * 1000)
      amount = ml >= 100 ? ml / 100 : ml
      unit = ml >= 100 ? 'dl' : 'ml'
    }
    return capitalize(name) + ' ' + number.format(amount) + ' ' + unit
  }).join('\n')
}
