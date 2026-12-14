import type { MealPlanLimits } from './catalog/meal-preferences.ts'
import type { Preferences, Proposal, Recipe, Settings } from './domain.ts'

export interface Claim {
  mealLimits?:MealPlanLimits
  catalogKept?:Proposal[]
  catalogHistory?:Recipe[]
  lease: string
  start: string
  settings: Settings
  prefs: Preferences[]
  history: string[]
  randomize?: boolean
  ratings?: {name: string; label: string}[]
}
