import { canonical, type Recipe } from '../supabase/functions/_shared/domain.ts'

const dishes = [
  ['pizza', /pizza/],
  ['pasta', /pasta|lasagne|spagetti|spaghetti|makaron|gnocchi|tagliatelle/],
  ['soup', /soppa/],
  ['casserole', /gratäng/],
  ['sausage', /korv/],
  ['stew', /gryta|ragù|ragout/],
  ['rice', /risotto|risrätt|äggstekt ris|stekt ris|risbowl/],
  ['potato', /rostad potatis|klyftpotatis|potatisplåt/],
] as const
const proteins = [
  ['chicken', /kyckling/],
  ['sausage', /korv/],
  ['beef', /nötfärs|köttfärs|nötkött|pannbiff|köttbull|^nöt$/],
  ['pork', /fläsk|skinka|bacon/],
  ['vegetable', /vegetariskt|vegansk/],
] as const

export function foodImage(recipe: Pick<Recipe, 'name' | 'category' | 'ingredients'>): string {
  const name = canonical(recipe.name)
  const mainIngredient = canonical(recipe.ingredients[0]?.name ?? '')
  const category = canonical(recipe.category)
  const dish = dishes.find(([, match]) => match.test(name))
  const protein = proteins.find(([, match]) => [name, mainIngredient, category].some(value => match.test(value)))
  return './food/' + (dish?.[0] ?? protein?.[0] ?? 'vegetable') + '.webp'
}

export const fallbackFood = './food/vegetable.webp'
