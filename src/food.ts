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
  if(recipe.dishGroup) return recipe.dishGroup
  const titles = [recipe.name,recipe.name.replace(/^[\p{L}.-]+(?:\s+[\p{L}.-]+){0,2}\s*:\s*/u,''),
    recipe.name.replace(/^[\p{L}.-]+(?:\s+[\p{L}.-]+){0,2}s\s+/iu,'')]
  for(const name of titles) {
    const group = dishGroupOf({name})??byAlias.get(imageName(name))
    if(group) return group
  }
}

const proteinSignals:Record<string,RegExp> = {
  kyckling:/\bkyckling/iu,
  fläsk:/\b(?:fläsk|falukorv|bacon|skinka|karré)/iu,
  nöt:/\b(?:nötfärs|nötkött|högrev|lövbiff|entrecôte|oxfilé)/iu,
  fisk:/\b(?:fisk|lax|torsk|sej|tonfisk|ansjovis|makrill)/iu,
  skaldjur:/\b(?:räk|krabb|hummer|mussl|kräft)/iu,
}

function compatible(recipe:ImageRecipe, rule:ImageCompatibility) {
  const category=canonical(recipe.category)
  if(category!==canonical(rule.category)||rule.title&&!rule.title.test(recipe.name)) return false
  if(recipe.ingredients.some(ingredient=>
    (category==='vegetariskt'&&ingredient.group==='Kött och chark') ||
    Object.entries(proteinSignals).some(([protein,signal])=>protein!==category&&signal.test(ingredient.name))
  )) return false
  return rule.ingredients.every(pattern=>recipe.ingredients.some(ingredient=>pattern.test(ingredient.name)))
}

export function matchFoodImage(recipe:ImageRecipe):FoodMatch {
  const group=imageGroup(recipe)
  const exact=group&&byGroup.get(group)
  if(exact&&compatible(recipe,exact.match)) return {src:'./food/'+exact.file,level:'exact'}
  const related=group&&dishImages.find(entry=>entry.related?.includes(group)&&compatible(recipe,entry.match))
  if(related) return {src:'./food/'+related.file,level:'related'}
  const category=categoryImages.find(entry=>entry.match&&compatible(recipe,entry.match))
  return category?{src:'./food/'+category.file,level:'category'}:{src:fallbackFood,level:'neutral'}
}

export function foodImage(recipe:ImageRecipe) {
  return matchFoodImage(recipe).src
}
