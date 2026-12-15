export const fallbackFood = './food/neutral.svg'

export interface ImageCompatibility {
  category: string
  // Each pattern must match at least one ingredient.
  ingredients: readonly RegExp[]
  title?: RegExp
}

interface CategoryImage {
  file: string
  match?: ImageCompatibility
}

interface DishImage {
  group: string
  aliases: readonly string[]
  file: string
  match: ImageCompatibility
  related?: readonly string[]
}

const stroganoff = {category:'Fläsk',ingredients:[/^falukorv\b/i,/^ris\b/i,/grädde/i]}

export const dishImages: readonly DishImage[] = [
  {
    group:'korvstroganoff',
    aliases:['Korv Stroganoff','Korv Stroganoff med ris','Korv Stroganov','Falukorv Stroganoff med ris','Korv Stroganov med ris'],
    file:'sausage.webp',
    match:stroganoff,
    related:['falukorv-appel-curry'],
  },
]

export const categoryImages: readonly CategoryImage[] = [
  {file:'beef.webp',match:{category:'Nöt',title:/köttbull/i,ingredients:[/^(bland|nöt)färs/i,/^potatis/i]}},
  {file:'casserole.webp'}, // The filling is indeterminate.
  {file:'chicken.webp',match:{category:'Kyckling',title:/ugnskyckling|kycklingplåt|rostad kyckling|grillad kyckling/i,ingredients:[/^kyckling(filé|lårfilé)/i]}},
  {file:'pasta.webp'}, // The topping is indeterminate.
  {file:'pizza.webp'}, // The topping is indeterminate.
  {file:'pork.webp',match:{category:'Fläsk',title:/fläskfilé/i,ingredients:[/^fläskfilé/i,/^sallad|^ruccola|^rucola/i]}},
  {file:'potato.webp',match:{category:'Vegetariskt',title:/^(rostad potatis|klyftpotatis)\b/i,ingredients:[/^potatis/i]}},
  {file:'rice.webp',match:{category:'Kyckling',title:/rispanna|risbowl|kycklingris/i,ingredients:[/^kyckling(filé|lårfilé)/i,/^ris\b/i]}},
  {file:'sausage.webp',match:{...stroganoff,title:/korv.*stroganoff|korv.*stroganov/i}},
  {file:'soup.webp',match:{category:'Vegetariskt',title:/tomatsoppa/i,ingredients:[/tomat/i]}},
  {file:'stew.webp',match:{category:'Nöt',title:/nötgryta|köttgryta|högrevsgryta/i,ingredients:[/^högrev|^grytbitar av nöt/i,/^morot/i]}},
  {file:'vegetable.webp',match:{category:'Vegetariskt',title:/rostad.*grönsak|grönsak.*rostad/i,ingredients:[/^paprika|^zucchini/i]}},
]

export const foodFiles = [...new Set([fallbackFood.slice(2),...categoryImages.concat(dishImages).map(entry=>'food/'+entry.file)])].sort()
