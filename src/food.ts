import { dishGroupOf } from '../supabase/functions/_shared/catalog/planner.ts'
import { canonical, type Recipe } from '../supabase/functions/_shared/domain.ts'
import { categoryImages, dishImages, fallbackFood, type ImageCompatibility } from './food-registry'

export {fallbackFood}

type ImageRecipe = Pick<Recipe,'name'|'dishGroup'|'category'|'ingredients'>
export type FoodMatch = {src:string;level:'exact'|'related'|'category'|'neutral'}
export const imageName = (name:string) => canonical(name).normalize('NFD').replace(/\p{M}/gu,'')
  .replace(/[^a-z0-9]+/g,' ').trim()

const byGroup = new Map(dishImages.map(entry=>[entry.group,entry]))
const byAlias = new Map(dishImages.flatMap(entry=>entry.aliases.map(alias=>[imageName(alias),entry.group] as const)))

function imageGroup(recipe:ImageRecipe) {
  const titles = [recipe.name,recipe.name.replace(/^[\p{L}.-]+(?:\s+[\p{L}.-]+){0,2}\s*:\s*/u,''),
    recipe.name.replace(/^[\p{L}.-]+(?:\s+[\p{L}.-]+){0,2}s\s+/iu,'')]
  for(const name of titles) {
    const group = byAlias.get(imageName(name))??dishGroupOf({name})
    if(group) return group
  }
}

const proteinSignals:Record<string,RegExp> = {
  kyckling:/\b(?:kyckling|höns)/iu,
  annat:/\b(?:kalkon|anka|lamm|fårkött|viltkött|renkött|älgkött|kanin|sardell|surimi)/iu,
  fläsk:/\b(?:fläsk|falukorv|bacon|skinka|karré)/iu,
  nöt:/\b(?:nötfärs|nötkött|högrev|lövbiff|entrecôte|oxfilé)/iu,
  fisk:/\b(?:fisk|lax|torsk|sej|tonfisk|ansjovis|makrill|sill|rödspätta|gös|röding|kolja|öring|sardiner)/iu,
  skaldjur:/\b(?:räk|krabb|hummer|mussl|kräft|ostron|bläckfisk|scampi)/iu,
}

function compatible(recipe:ImageRecipe, rule:ImageCompatibility) {
  const category=canonical(recipe.category)
  if(category!==canonical(rule.category)||rule.title&&!rule.title.test(recipe.name)) return false
  if(recipe.ingredients.some(ingredient=>
    (category==='vegetariskt'&&ingredient.group==='Kött och chark') ||
    Object.entries(proteinSignals).some(([protein,signal])=>protein!==category&&signal.test(ingredient.name))
  )) return false
  return rule.ingredients.every(pattern=>recipe.ingredients.some(ingredient=>pattern.test(canonical(ingredient.name))))
}

export function matchFoodImage(recipe:ImageRecipe):FoodMatch {
  const group=recipe.dishGroup ?? imageGroup(recipe)
  const exact=group&&byGroup.get(group)
  if(exact&&compatible(recipe,exact.match)) return {src:'./food/'+exact.file,level:'exact'}
  if (!exact && recipe.dishGroup) {
    const alias=imageGroup(recipe)
    const named=alias&&byGroup.get(alias)
    if(named&&compatible(recipe,named.match)) return {src:'./food/'+named.file,level:'exact'}
  }
  const related=group&&dishImages.find(entry=>entry.related?.includes(group)&&compatible(recipe,entry.match))
  if(related) return {src:'./food/'+related.file,level:'related'}
  const category=categoryImages.find(entry=>entry.match&&compatible(recipe,entry.match))
  return category?{src:'./food/'+category.file,level:'category'}:{src:fallbackFood,level:'neutral'}
}

export function foodImage(recipe:ImageRecipe) {
  return matchFoodImage(recipe).src
}
