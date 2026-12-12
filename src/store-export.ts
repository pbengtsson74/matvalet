import { canonical, rounded, type Item } from '../supabase/functions/_shared/domain.ts'
import { normalizeQuantity } from '../supabase/functions/_shared/pricing.ts'

const productNames = new Map([
  ['kycklingfile','kycklingfilé'], ['kycklingfiléer','kycklingfilé'],
  ['potatisar','potatis'], ['morötter','morot'], ['citroner','citron'],
  ['gula lökar','gul lök'], ['röda lökar','rödlök'],
  ['tomatkross','krossade tomater'],
])
const number = new Intl.NumberFormat('sv-SE', { maximumFractionDigits: 4, useGrouping: false })

export function storeList(items: Item[], onlyRemaining: boolean) {
  const sums = new Map<string,{name:string; amount:number; unit:string}>()
  for (const item of items) {
    if (item.deleted || (onlyRemaining && (item.checked || item.home))) continue
    const nameKey = canonical(item.name)
    const name = productNames.get(nameKey) ?? nameKey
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
    return name.charAt(0).toLocaleUpperCase('sv-SE') + name.slice(1) + ' ' + number.format(amount) + ' ' + unit
  }).join('\n')
}
