import { acceptsOffers, assertMeals, availableOffers, defaultMealPreferences, mealDate, ownerMealPreferences, validMealPreferences, type MealPreferences, type MealPlanLimits } from '../supabase/functions/_shared/catalog/meal-preferences.ts'
import { isSystemLifecycle, previewHome, previewIsAdmin, previewIsSystemAdmin, previewSystemCommand, type SystemOverview, previewViewerActive, previewPendingInvites, previewHouseholdCommand, type PendingInvite, type InvitationDetails } from './households-preview'
import { createClient } from '@supabase/supabase-js'
import { isPreview, isStaging, scheduleKey, exampleKeyForHousehold, previewHousehold } from './runtime'
import { dateAt, decide, defaults, emptyPreferences, groceries, mondayOf, weekAt, type Ingredient, type Item, type Meal, type Preferences, type Proposal, type Settings } from '../supabase/functions/_shared/domain.ts'
import { priceRecipe, type PriceBook } from '../supabase/functions/_shared/pricing.ts'
import { dishGroupOf, finalizedGroups, planRecipes, planningCatalog, RecipeSelectionError, type SelectionShortage } from '../supabase/functions/_shared/catalog/planner.ts'
import { pilotRecipe, restrictionMatches } from '../supabase/functions/_shared/catalog/catalog.ts'
import { defaultSchedule, nextPlanningWeek, type Schedule } from '../supabase/functions/_shared/schedule.ts'
import { fallback, fits, reserve } from '../supabase/functions/_shared/recipes.ts'

export interface Snapshot {
  shortage?:SelectionShortage
  mealPreferences?:MealPreferences
  pendingInvites?:PendingInvite[]; householdId?:string; systemAdmin?:boolean
  favorites?:Proposal[]; favoriteMember?:string; unmatchedHistory?:string[]
  canPlan?:boolean; archived?:boolean; replanning?:boolean; archivedPlans?:{id:string;savedAt:string}[]
  me: string; meName: string; admin: boolean; family: string
  settings: Settings; preferences: Preferences; members: {id:string;name:string;done:boolean; role?:'admin'|'member'}[]
  start: string; currentStart: string; weekId: string | null
  temporaryExclusions?:string[]; plannedDays?:number[]; pausedDays?:number[]; activeDays?:number[]; pauseDates?:string[]
  status: 'waiting'|'generating'|'open'|'ready'|'paused'; source: 'ai'|'reserve'|'catalog'|null; error: string | null; attempts: number
  proposals: Proposal[]; votes: Record<number,string>; results: {day:number;user:string;proposal:string}[]
  meals: (Meal & {original?:string})[]; items: Item[]; history: {start:string;status:string}[]; ratings: Record<string,string>
}
const url = isPreview ? undefined : import.meta.env.VITE_SUPABASE_URL
const token = isPreview ? undefined : import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
const authHash = new URLSearchParams(location.hash.slice(1))
export const authReturn = {
  kind: authHash.get('type'),
  accessToken: authHash.get('access_token'),
}
export const supabase = url && token ? createClient(url,token,{auth:{persistSession:true,autoRefreshToken:true,...(isStaging?{storageKey:'staging-matvalet-auth'}:{})}}) : null
export const demo = !supabase
const dataKey=exampleKeyForHousehold(previewHousehold)
const favoriteMemberKey=dataKey+'-favorite-member'
const votingMember=()=>isPreview&&!previewIsAdmin()?'guest':'you'
const testPerson=()=>isPreview&&(votingMember()==='guest'||(previewHome()?.guest?.id==='guest'&&sessionStorage.getItem(favoriteMemberKey)==='guest'))?'guest':'you'
const withExampleLock = <T>(run:()=>T,key=dataKey) => isPreview && navigator.locks
  ? navigator.locks.request(key,run)
  : Promise.resolve().then(run)
interface ExampleWeek {
  shortage?:SelectionShortage
  archivedPlans?:{id:string;savedAt:string;state:ExampleWeek}[]
  previousFinalized?:string[]
  finalizedGuest?:string
  temporaryExclusions?:string[]; settings: Settings; ballots: Record<string,Record<number,string>>; done: string[]
  status: Snapshot['status']; proposals: Proposal[]; meals: Snapshot['meals']; items: Item[]; error: string | null
}
interface Example {
  settings: Settings; preferences: Preferences; weeks: Record<string,ExampleWeek>; next: number
  mealPreferences?:MealPreferences
  ratings: Record<string,string>; name: string; pauses: string[]; prices?: PriceBook; favorites?:Record<string,string[]>; guestPreferences?:Preferences
}
export interface CommandResult {system?:SystemOverview; invitation?:InvitationDetails; token?:string; inviteId?:string; changed?:number; firstChanged?:string|null; lockedWeeks?:string[]}

const dayKey = (start:string,offset:number) => dateAt(start,offset).toISOString().slice(0,10)
const emptyExample = ():Example => ({settings:defaults,preferences:emptyPreferences,weeks:{},next:0,ratings:{},name:'Du',pauses:[]})
function readExample(): Example {
  const saved=localStorage.getItem(dataKey)
  if(!saved) {
    const state=emptyExample()
    if(isPreview) {
      state.name=previewHome()?.admin??state.name
      const previous=dayKey(weekAt(),-7)
      state.weeks[previous]=getExampleWeek(state,previous)
    }
    return state
  }
  try {
    const loaded=JSON.parse(saved)
    if(loaded.weeks) return loaded as Example
    const old=loaded as ExampleWeek & Omit<Example,'weeks'>
    const {settings,preferences,next,ratings,name,prices,pauses=[],...week}=old
    const migrated={settings,preferences,next,ratings,name,prices,pauses,weeks:{[weekAt()]:{...week,settings}}}
    writeExample(migrated)
    return migrated
  } catch {
    localStorage.removeItem(dataKey)
    localStorage.removeItem(scheduleKey)
    return emptyExample()
  }
}
function writeExample(state:Example) {localStorage.setItem(dataKey,JSON.stringify(state))}

function exampleDays(state:Example,week:ExampleWeek,start:string) {
  const plannedDays=[...week.settings.days].sort((a,b)=>a-b)
  const pausedDays=Array.from({length:7},(_,i)=>i).filter(day=>state.pauses.includes(dayKey(start,day)))
  return {plannedDays,pausedDays,activeDays:plannedDays.filter(day=>!pausedDays.includes(day))}
}

function exampleHistory(state:Example,start:string,includeCurrent=false,onlyCurrent=false) {
  return finalizedGroups(Object.entries(state.weeks).flatMap(([date,week])=>{
    if(date>start||(onlyCurrent&&date!==start)) return []
    const finalized=[...(week.archivedPlans??[]).map(plan=>plan.state)]
    if(week.status==='ready'&&(date<start||includeCurrent)) finalized.push(week)
    return finalized.flatMap(saved=>{
      const ids=new Set([...(saved.previousFinalized??[]),...saved.meals.flatMap(meal=>[meal.proposal,meal.original])])
      return saved.proposals.filter(p=>ids.has(p.id)).map(p=>p.recipe)
    })
  }))
}

const householdPreferences=(state:Example)=>[state.preferences,...(state.guestPreferences?[state.guestPreferences]:[])]

function householdFavorites(state:Example,start:string,replanning=false) {
  const sameWeek=exampleHistory(state,start,replanning,true).groups
  return new Set(['you','guest'].flatMap(member=>state.favorites?.[member]??[]).filter(group=>!sameWeek.has(group)))
}

const mealPreferencesFor=(state:Example)=>state.mealPreferences??(isPreview&&previewHousehold===1?ownerMealPreferences:defaultMealPreferences)

function currentMeals(week:ExampleWeek,meals:Pick<Meal,'day'|'proposal'>[]=week.meals) {
  return meals.flatMap(meal=>{
    const recipe=week.proposals.find(proposal=>proposal.id===meal.proposal)?.recipe
    return recipe?[{day:meal.day,recipe}]:[]
  })
}

function weekLimits(state:Example,start:string):MealPlanLimits {
  const finalized=Object.entries(state.weeks).flatMap(([date,week])=>date!==start&&week.status==='ready'
    ?currentMeals(week).map(meal=>({date:mealDate(date,meal.day),category:meal.recipe.category})):[])
  return {start,preferences:mealPreferencesFor(state),finalized}
}

function matchesRestrictions(state:Example,week:ExampleWeek,recipe:Proposal['recipe']) {
  const limits=[...state.settings.exclude,...(week.temporaryExclusions??[]),
    ...householdPreferences(state).flatMap(preference=>[...preference.avoid,...preference.allergies])]
    .map(limit=>limit.toLocaleLowerCase('sv').trim().replace(/^(?:allergi mot |intolerans mot )/,''))
  const entry=planningCatalog.find(candidate=>candidate.id===recipe.catalogId&&candidate.version===recipe.catalogVersion)
  if(entry) return !restrictionMatches(entry,limits).length
  if(recipe.catalogId) return !limits.some(Boolean)
  return fits(recipe,{...state.settings,exclude:limits,minutes:Infinity},[],[])
}

function visibleOffers(state:Example,week:ExampleWeek,start:string) {
  const active=exampleDays(state,week,start).activeDays
  const offers=week.proposals.filter(proposal=>active.includes(proposal.day))
  return isPreview&&week.status!=='ready'
    ?availableOffers(weekLimits(state,start),offers.filter(offer=>matchesRestrictions(state,week,offer.recipe)))
    :offers
}

function assertExampleMeals(state:Example,week:ExampleWeek,limits:MealPlanLimits,offers:Pick<Proposal,'day'|'recipe'>[]) {
  if(offers.some(offer=>!matchesRestrictions(state,week,offer.recipe))) {
    throw new Error('Dagens rätt stämmer inte längre med hushållets allergier eller uteslutningar. Välj ett annat förslag.')
  }
  assertMeals(limits,offers)
}

function fillExampleWeek(state:Example,week:ExampleWeek,start:string) {
  if(week.status==='ready') return
  const days=exampleDays(state,week,start).activeDays.filter(day=>!week.proposals.some(p=>p.day===day))
  if(!days.length) return
  try {
    const settings={...week.settings,days,exclude:[...week.settings.exclude,...(week.temporaryExclusions??[])]}
    if(isPreview) {
      const kept=week.proposals.filter(proposal=>exampleDays(state,week,start).activeDays.includes(proposal.day))
      const slots=days.flatMap(day=>Array.from({length:settings.options},(_,slot)=>({day,slot})))
      const planned=planRecipes({settings,preferences:householdPreferences(state),history:exampleHistory(state,start).groups,
        favorites:householdFavorites(state,start),slots,kept,limits:weekLimits(state,start)})
      week.proposals=[...kept,...planned.map(p=>({...p,id:crypto.randomUUID()}))].sort((a,b)=>a.day-b.day||a.slot-b.slot)
      week.error=null
      delete week.shortage
      return
    }
    const lead=start===weekAt(new Date(),state.settings.release)&&!week.proposals.length&&settings.options===3
      ? reserve.slice(0,3).filter(recipe=>fits(recipe,settings,[state.preferences],[])).map(recipe=>priceRecipe(recipe,state.prices)) : []
    const recipes=[...lead,...fallback(settings,[state.preferences],lead.map(recipe=>recipe.name),start,state.prices)]
    week.proposals.push(...days.flatMap((day,index)=>recipes.slice(index*settings.options,(index+1)*settings.options)
      .map((recipe,slot)=>({id: `example-${start}-${day}-${slot}`,day,slot,recipe}))))
    week.proposals.sort((a,b)=>a.day-b.day||a.slot-b.slot)
    week.error=null
  } catch(error) {
    week.shortage=error instanceof RecipeSelectionError?error.shortage:undefined
    week.error=error instanceof Error?error.message:'Matförslagen kunde inte skapas.'
  }
}

function finalizeExample(state: Example,week:ExampleWeek,start:string) {
  const active=exampleDays(state,week,start).activeDays
  const result=decide(week.proposals.filter(p=>active.includes(p.day)),week.ballots,['you','guest'],state.next)
  if(isPreview) assertExampleMeals(state,week,weekLimits(state,start),currentMeals(week,result.meals))
  state.next=result.next
  week.finalizedGuest=isPreview?(previewHome()?.guest?.id??'guest'):'guest'
  week.meals=result.meals.map(meal=>({...meal,decider:meal.decider==='guest'?week.finalizedGuest:meal.decider==='you'?(previewHome()?.adminId??'you'):meal.decider,original:meal.proposal}))
  week.items=groceries(week.meals,week.proposals,week.items)
  week.status='ready'
}

function exampleVotes(week:ExampleWeek,guestId:string,adminId:string) {
  const historicalGuest=week.finalizedGuest??'guest'
  const member=votingMember()
  return {
    votes:member==='guest'&&week.status==='ready'&&guestId!==historicalGuest?{}:week.ballots[member]??{},
    results:week.done.length===2?Object.entries(week.ballots).flatMap(([user,votes])=>
      Object.entries(votes).map(([day,proposal])=>({user:user==='guest'?historicalGuest:adminId,day:+day,proposal}))):[],
  }
}

function refreshUnvotedExampleWeek(state:Example,week:ExampleWeek,start:string) {
  if(week.status!=='open'||Object.values(week.ballots).some(votes=>Object.keys(votes).length)) return
  const blocked=exampleHistory(state,start).groups
  const favorites=householdFavorites(state,start)
  const groups=week.proposals.map(p=>dishGroupOf(p.recipe))
  if(acceptsOffers(weekLimits(state,start),week.proposals.filter(p=>exampleDays(state,week,start).activeDays.includes(p.day)))
    &&week.proposals.every(p=>matchesRestrictions(state,week,p.recipe))
    &&week.proposals.every(p=>p.recipe.catalogId)
    && new Set(groups).size===groups.length
    && groups.every(group=>group!==undefined&&(!blocked.has(group)||favorites.has(group)))) return
  const fresh={...week,proposals:[],error:null}
  fillExampleWeek(state,fresh,start)
  week.shortage=fresh.shortage
  if(fresh.error) week.error=fresh.error
  else if(fresh.proposals.length) {week.proposals=fresh.proposals;week.error=null}
}

function localGenerationSlot():Schedule['generate'] {
  try {
    return (JSON.parse(localStorage.getItem(scheduleKey)??'null') as {schedule?:Schedule}|null)?.schedule?.generate??defaultSchedule.generate
  } catch {return defaultSchedule.generate}
}

function getExampleWeek(state:Example,start:string,auto=true): ExampleWeek {
  const current=weekAt(new Date(),state.settings.release)
  if(state.weeks[start]) {
    const week=state.weeks[start]
    if(auto) {
      if(isPreview&&week.proposals.length) refreshUnvotedExampleWeek(state,week,start)
      fillExampleWeek(state,week,start)
    }
    return week
  }
  const week:ExampleWeek={settings:state.settings,ballots:{},done:[],status:'open',proposals:[],meals:[],items:[],error:null}
  const previous=dayKey(current,-7)
  const pastPause=dayKey(current,-14)
  if(start===pastPause) return {...week,status:'paused'}
  if(auto&&(start>=current||start===previous)) fillExampleWeek(state,week,start)
  if(start===previous&&week.proposals.length) {
    week.ballots.you=Object.fromEntries(week.proposals.filter(p=>p.slot===0).map(p=>[p.day,p.id]))
    finalizeExample({...state},week,start)
  }
  return week
}

const makeExampleSnapshot = (requested?: string): Snapshot => {
  const state=readExample()
  const currentStart=weekAt(new Date(),state.settings.release)
  const start=requested?mondayOf(requested):currentStart
  const slot=isPreview?localGenerationSlot():defaultSchedule.generate
  const next=nextPlanningWeek()
  if(isPreview&&slot.enabled&&start!==next&&!state.weeks[next]) {
    const now=new Date()
    const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Stockholm',dateStyle:'short'}).format(now)
    const time=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Stockholm',hour:'2-digit',minute:'2-digit'}).format(now)
    const due=dayKey(next,slot.day-7)
    if(date>due||date===due&&time>=slot.time) state.weeks[next]=getExampleWeek(state,next)
  }
  const week=getExampleWeek(state,start,slot.enabled||!isPreview)
  const plan=exampleDays(state,week,start)
  if(week.status==='paused') {
    plan.pausedDays=plan.plannedDays
    plan.activeDays=[]
  }
  if(isPreview) {
    if(start>=currentStart&&plan.activeDays.length&&(slot.enabled||state.weeks[start])) state.weeks[start]=week
    const saved=JSON.stringify(state)
    if(localStorage.getItem(dataKey)!==saved) localStorage.setItem(dataKey,saved)
  }
  const home=isPreview?previewHome():undefined
  const member=votingMember()
  const adminId=home?.adminId??'you'
  const favoriteMember=testPerson()
  const favorites=(state.favorites?.[favoriteMember]??[]).flatMap(group=>{
    const entry=planningCatalog.find(entry=>entry.dishGroup===group)
    return entry?[{id:'favorite-'+group,day:-1,slot:0,recipe:{...pilotRecipe(entry,entry.recipe.portions),dishGroup:group}}]:[]
  })
  const history=new Map([[dayKey(currentStart,-14),'paused']])
  if(!isPreview) history.set(dayKey(currentStart,-7),'ready')
  for(const [date,value] of Object.entries(state.weeks)) if(value.status==='ready'||value.archivedPlans?.length) history.set(date,'ready')
  for(const date of state.pauses) if(date<currentStart&&!history.has(mondayOf(date))) history.set(mondayOf(date),'paused')
  const available=visibleOffers(state,week,start)
  const hidden=week.status!=='ready'&&available.length<week.proposals.filter(offer=>plan.activeDays.includes(offer.day)).length
  return {
    ...plan,temporaryExclusions:week.temporaryExclusions,mealPreferences:isPreview?mealPreferencesFor(state):undefined,
    error:week.shortage||/^Det behövs \d+ olika rättgrupper, men bara/.test(week.error??'')?null:week.error??(hidden?'Några förslag har blivit spärrade av hushållets inställningar eller en närliggande matsedel. Välj ett tillåtet alternativ.':null),
    shortage:week.shortage,meals:week.meals,items:week.items,
    archivedPlans:week.archivedPlans?.map(({id,savedAt})=>({id,savedAt})),settings:state.settings,ratings:state.ratings,preferences:favoriteMember==='guest'?(state.guestPreferences??emptyPreferences):state.preferences,
    pauseDates:state.pauses,start,currentStart,weekId:'example-'+start,family:home?.name??'Min familj',householdId:isPreview?'preview-'+previewHousehold:undefined,
    me:member==='guest'?(home?.guest?.id??'guest'):adminId,meName:member==='guest'?(home?.guest?.name??'Familjemedlem'):state.name,admin:member==='you',systemAdmin:isPreview&&previewIsSystemAdmin(),pendingInvites:isPreview&&member==='you'?previewPendingInvites():undefined,source:isPreview?'catalog':'reserve',attempts:0,
    ...(isPreview?{favorites,favoriteMember,unmatchedHistory:exampleHistory(state,start,true).unmatched}:{}),
    status:!plan.activeDays.length?'paused':week.status!=='ready'&&
      (isPreview?plan.activeDays.some(day=>!available.some(p=>p.day===day)):!!week.error)?'waiting':week.status,
    members:[{id:adminId,name:state.name,role:'admin',done:week.done.includes('you')},...(!isPreview||home?.guest?[{id:home?.guest?.id??'guest',name:home?.guest?.name??'Familjemedlem',role:'member' as const,done:week.done.includes('guest')}]:[])],
    proposals:available.map(p=>!isPreview&&p.recipe.pricing?p:{...p,recipe:priceRecipe(p.recipe,isPreview?undefined:state.prices)}).filter(p=>plan.activeDays.includes(p.day)),
    ...exampleVotes(week,home?.guest?.id??'guest',adminId),
    history:[...history.entries()].map(([start,status])=>({start,status})).filter(entry=>entry.start!==start||!!week.archivedPlans?.length).sort((a,b)=>b.start.localeCompare(a.start)),
  }
}

function changeExamplePause(state:Example,data:Record<string,unknown>): CommandResult {
  const from=Date.parse(String(data.from)), to=Date.parse(String(data.to))
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Stockholm',dateStyle:'short'}).format(new Date())
  if(data.confirmed!==true||typeof data.paused!=='boolean'||!Number.isFinite(from)||!Number.isFinite(to)||from<Date.parse(today)||from>to||to-from>365*86400000||to>Date.parse(today)+730*86400000) {
    throw new Error('Välj ett kommande datumintervall på högst 366 dagar inom de närmaste två åren.')
  }
  const paused=new Set(state.pauses)
  const changed=new Set<string>()
  const locked=new Set<string>()
  for(let date=from;date<=to;date+=86400000) {
    const value=new Date(date).toISOString().slice(0,10)
    const monday=mondayOf(value)
    if(state.weeks[monday]?.status==='ready') {locked.add(monday);continue}
    if(data.paused!==paused.has(value)) changed.add(value)
    if(data.paused) paused.add(value); else paused.delete(value)
  }
  state.pauses=[...paused].sort()
  for(const [date,week] of Object.entries(state.weeks)) {
    if(week.status==='ready') continue
    const affected=week.settings.days.filter(day=>changed.has(dayKey(date,day)))
    if(!affected.length) continue
    week.done=[]
    week.error=null
    delete week.shortage
    for(const votes of Object.values(week.ballots)) for(const day of affected) delete votes[day]
  }
  const first=[...changed][0]
  return {changed:changed.size,firstChanged:first?mondayOf(first):null,lockedWeeks:[...locked]}
}

export async function snapshot(start?: string): Promise<Snapshot|null> {
  if (!supabase) return withExampleLock(()=>!isPreview||previewViewerActive()?makeExampleSnapshot(start):null)
  const {data,error} = await supabase.rpc('mat_snapshot',{requested:start??null})
  if (error) throw new Error(error.message)
  const result=data as Snapshot|null
  if(result?.status==='waiting'&&result.activeDays?.length===0) return {...result,status:'paused'}
  return result
}
function clearExampleMemberData(household:number) {
  const key=exampleKeyForHousehold(household)
  const raw=localStorage.getItem(key)
  if(!raw) return
  const state=JSON.parse(raw) as Example
  delete state.guestPreferences
  delete state.favorites?.guest
  for(const week of Object.values(state.weeks??{})) if(week.status!=='ready'){
    delete week.ballots.guest
    week.done=week.done.filter(member=>member!=='guest')
  }
  localStorage.setItem(key,JSON.stringify(state))
}

export async function command(action: string, data: Record<string,unknown> = {}): Promise<CommandResult> {
  if (supabase) {
    const {data:result,error} = await supabase.rpc('mat_command',{action,data})
    if (error) throw new Error(error.code==='P0001'?error.message:'Ändringen kunde inte sparas. Försök igen.')
    return result
  }
  if(isPreview&&isSystemLifecycle(action)) return withExampleLock(()=>previewSystemCommand(action,data,clearExampleMemberData),exampleKeyForHousehold(Number(data.householdId)))
  if(isPreview&&['systemOverview','systemInvite','systemRevoke'].includes(action)) return previewSystemCommand(action,data)
  return withExampleLock(async()=>{
    if(isPreview&&!previewViewerActive()) throw new Error('Ditt medlemskap är inte längre aktivt.')
    if(isPreview&&['householdInvite','revokeHouseholdInvite','removeHouseholdMember','renameHousehold'].includes(action)) {
      const result=await previewHouseholdCommand(action,data)
      if(action==='removeHouseholdMember') clearExampleMemberData(previewHousehold)
      return result
    }
    if(isPreview&&!previewIsAdmin()&&['reset','favoriteMember','settings','mealPreferences','close','demoGuest'].includes(action)) throw new Error('Bara hushållets administratör kan göra det.')
    if(isPreview&&(action==='demoGuest'||action==='favoriteMember')&&previewHome()?.guest?.id!=='guest') {
      throw new Error('Byt till medlemmens egen flik.')
    }
    return exampleCommand(action,data)
  })
}

function exampleCommand(action:string,data:Record<string,unknown>):CommandResult {
  if(action==='reset') {
    if(!isPreview) throw new Error('Återställning kan bara användas i förhandsvisningen.')
    localStorage.removeItem(dataKey)
    localStorage.removeItem(scheduleKey)
    sessionStorage.removeItem(favoriteMemberKey)
    return {}
  }
  const state=readExample()
  const member=votingMember()
  if(isPreview&&action==='favoriteMember') {
    sessionStorage.setItem(favoriteMemberKey,data.member==='guest'?'guest':'you')
    return {}
  }
  if(isPreview&&action==='favorite') {
    const group=data.group
    if(typeof group!=='string'||!planningCatalog.some(entry=>entry.dishGroup===group)) throw new Error('Rätten saknar en granskad rättgrupp.')
    const member=testPerson()
    if(data.member!==member) throw new Error('Testperson har ändrats. Försök igen.')
    const saved=new Set(state.favorites?.[member]??[])
    if(data.selected===true) saved.add(group)
    else saved.delete(group)
    state.favorites={...state.favorites,[member]:[...saved]}
    writeExample(state)
    return {}
  }
  if(action==='mealPreferences'){
    if(!isPreview||!validMealPreferences(data.preferences)) throw new Error('Välj en giltig matpreferens för varje kategori.')
    state.mealPreferences=data.preferences
    writeExample(state)
    return {}
  }
  if(action==='pause') {
    const result=changeExamplePause(state,data)
    writeExample(state)
    return result
  }
  const start=typeof data.start==='string'?mondayOf(data.start):weekAt(new Date(),state.settings.release)
  const week=getExampleWeek(state,start,!isPreview)
  const active=exampleDays(state,week,start).activeDays
  const saveWeek=!['demoPrices','settings','preferences'].includes(action)
  if(saveWeek) state.weeks[start]=week
  switch (action) {
    case 'vote': {
      const day=Number(data.day)
      if(week.status!=='open'||!active.includes(day)||!visibleOffers(state,week,start).some(p=>p.day===day&&p.id===data.proposal)) throw new Error('Dagen är inte öppen för röstning.')
      if(week.ballots[member]?.[day]!==data.proposal) week.done=week.done.filter(done=>done!==member)
      week.ballots[member]={...week.ballots[member],[day]:String(data.proposal)}
      break
    }
    case 'demoPrices': {
      const fetched=new Date(Date.now()-(data.scenario==='stale'?15*86400000:0)).toISOString()
      if(isPreview) throw new Error('Förhandsvisningen använder den interna prisboken.')
      if(data.scenario!=='error') state.prices=data.scenario==='reserve'?{}:{kycklingfilé:{unit:'kg',sek:112,samples:3,area:'local',fetched},pasta:{unit:'kg',sek:30,samples:3,area:'local',fetched}}
      state.weeks[start]=week
      for(const saved of Object.values(state.weeks)) saved.proposals=saved.proposals.map(p=>({...p,recipe:priceRecipe(p.recipe,isPreview?undefined:state.prices)}))
      break
    }
    case 'confirm':
      if(week.status!=='open'||!active.length||active.some(day=>!week.ballots[member]?.[day])) throw new Error('Välj en rätt för varje aktiv dag.')
      week.done=[...new Set([...week.done,member])]; if(week.done.length===2) finalizeExample(state,week,start); break
    case 'demoGuest':
      if(week.status!=='open'||!week.done.includes('you')) throw new Error('Bekräfta dina val först.')
      week.ballots.guest=Object.fromEntries(week.proposals.filter(p=>p.slot===1&&active.includes(p.day)).map(p=>[p.day,p.id]))
      week.done=['you','guest']; finalizeExample(state,week,start); break
    case 'close':
      if(week.status!=='open'||!active.length||active.some(day=>!week.proposals.some(p=>p.day===day))) throw new Error('Veckan kan inte avslutas.')
      finalizeExample(state,week,start); break
    case 'settings': state.settings=data.settings as Settings; break
    case 'preferences':
      if(testPerson()==='guest') state.guestPreferences=data.preferences as Preferences
      else {state.preferences=data.preferences as Preferences;state.name=String(data.name)}
      break
    case 'replace':
    case 'portions':
      if(week.status!=='ready'||!week.proposals.some(p=>p.id===data.proposal&&p.day===data.day))
        throw new Error('Rätten finns inte i den här veckans matsedel.')
      if(isPreview&&typeof data.expected==='string'&&!week.meals.some(m=>m.day===data.day&&m.proposal===data.expected))
        throw new Error('Matsedeln har ändrats i en annan flik. Försök igen när vyn har uppdaterats.')
      if(isPreview&&action==='replace'){
        const proposed=week.proposals.find(proposal=>proposal.id===data.proposal)!
        const limits=weekLimits(state,start)
        limits.finalized.push(...currentMeals(week).filter(meal=>meal.day!==data.day)
          .map(meal=>({date:mealDate(start,meal.day),category:meal.recipe.category})))
        assertExampleMeals(state,week,limits,[proposed])
      }
      const previous=week.meals.find(meal=>meal.day===data.day)?.proposal
      if(isPreview&&action==='replace'&&previous&&previous!==data.proposal) {
        week.previousFinalized=[...new Set([...(week.previousFinalized??[]),previous])]
      }
      week.meals=week.meals.map(m=>m.day===data.day?{...m,proposal:String(data.proposal),portions:action==='portions'?Number(data.portions):m.portions}:m)
      week.items=groceries(week.meals,week.proposals,week.items)
      break
    case 'rate': {
      const recipe=week.proposals.find(p=>p.id===data.proposal)?.recipe
      if(recipe) {
        if(typeof data.label==='string') state.ratings[recipe.name]=data.label
        else delete state.ratings[recipe.name]
      }
      break
    }
    case 'add': week.items.push({...data as unknown as Ingredient,key:'manual:'+crypto.randomUUID(),manual:true}); break
    case 'item': week.items=week.items.map(i=>i.key===data.key?{...i,...data.patch as Partial<Item>}:i); break
    default: throw new Error('Åtgärden kräver ett anslutet familjekonto.')
  }
  writeExample(state)
  return {}
}
export async function archivedPlan(start:string,revision:string):Promise<Snapshot> {
  if(supabase) {
    const {data,error}=await supabase.rpc('mat_archived_plan',{revision})
    if(error) throw new Error('Den tidigare planeringen kunde inte hämtas.')
    return data as Snapshot
  }
  return withExampleLock(()=>readExampleArchive(start,revision))
}
function readExampleArchive(start:string,revision:string):Snapshot {
  if(isPreview&&!previewViewerActive()) throw new Error('Ditt medlemskap är inte längre aktivt.')
  const saved=readExample().weeks[start]?.archivedPlans?.find(plan=>plan.id===revision)?.state
  if(!saved) throw new Error('Den tidigare planeringen kunde inte hämtas.')
  const base=makeExampleSnapshot(start)
  return {...base,archived:true,status:'ready',items:saved.items,meals:saved.meals,proposals:isPreview?saved.proposals.map(p=>({...p,recipe:priceRecipe(p.recipe)})):saved.proposals,
    members:base.members.map(member=>({...member,done:member.role==='admin'?saved.done.includes('you'):member.id===(saved.finalizedGuest??'guest')&&saved.done.includes('guest')})),
    ...exampleVotes(saved,previewHome()?.guest?.id??'guest',previewHome()?.adminId??'you')}
}
export interface RecipeChange {all?:boolean; version?:string; day?:number;slot?:number;exclusions?:string[];replan?:{confirmed:true;ackPurchased:boolean}}
export async function generate(manual = false, requested?: string, change?:RecipeChange) {
  if(supabase) {
    const {data,error}=await supabase.functions.invoke('generate',{body:{manual,requested,change}})
    if(error) {
      const problem=error.context instanceof Response?await error.context.json().catch(()=>null):null
      throw new Error(problem?.error??'Matförslagen kunde inte hämtas. Försök igen under Inställningar.')
    }
    if(data?.error) throw new Error(data.error)
    if(change?.replan&&data?.status!=='open') throw new Error('Omplaneringen slutfördes inte. Den tidigare matsedeln finns kvar.')
    return
  }
  return withExampleLock(()=>{
    if(isPreview&&(!previewViewerActive()||!previewIsAdmin())) throw new Error('Bara hushållets administratör kan generera matförslag.')
    return generateExample(requested,change)
  })
}

export const proposalVersion = (proposals:Proposal[]) => proposals.map(p=>p.id).sort().join(',')

function generateExample(requested?:string,change?:RecipeChange) {
  const state=readExample()
  const start=requested?mondayOf(requested):weekAt(new Date(),state.settings.release)
  const week=getExampleWeek(state,start,!isPreview)
  if(isPreview&&change?.version!==undefined&&change.version!==proposalVersion(visibleOffers(state,week,start))) {
    throw new Error('Veckans förslag har ändrats i en annan flik. Försök igen när vyn har uppdaterats.')
  }
  const active=exampleDays(state,week,start).activeDays
  if(!active.length) return
  const day=change?.day
  const slot=change?.slot
  const scoped=day!==undefined
  const replan=change?.replan
  if(replan&&(week.status!=='ready'||(!replan.ackPurchased&&week.items.some(item=>item.checked&&!item.deleted)))) {
    throw new Error('Bekräfta omplaneringen och eventuella avbockade inköp.')
  }
  if(!replan&&(week.status==='ready'||Object.values(week.ballots).some(votes=>scoped?!!votes[day]:Object.keys(votes).length>0))) {
    throw new Error(scoped?'Dagens förslag är låsta eftersom någon redan har röstat.':'Veckan har redan röster eller en färdig matsedel.')
  }
  if(scoped&&(!active.includes(day)||!week.proposals.some(p=>p.day===day&&(slot===undefined||p.slot===slot)))) throw new Error('Välj ett befintligt förslag på en aktiv dag.')
  const exclusions=change?.exclusions??week.temporaryExclusions??[]
  const settings=scoped||replan?week.settings:state.settings
  const selected=scoped?[day]:active
  const count=slot===undefined?settings.options:1
  const kept=scoped?week.proposals.filter(p=>p.day!==day||(slot!==undefined&&p.slot!==slot)):[]
  const selection=selected.flatMap(day=>Array.from({length:count},(_,i)=>({day,slot:slot??i})))
  const filters=isPreview?state.settings:settings
  const filterSettings={...settings,minutes:filters.minutes,maxPerPortion:filters.maxPerPortion,budget:filters.budget,
    exclude:[...filters.exclude,...exclusions]}
  const replaced=scoped?week.proposals.filter(p=>p.day===day&&(slot===undefined||p.slot===slot)):[]
  const replacements=isPreview
    ? planRecipes({settings:filterSettings,preferences:householdPreferences(state),history:exampleHistory(state,start,!!replan).groups,
      favorites:householdFavorites(state,start,!!replan),slots:selection,kept,replaced,limits:weekLimits(state,start)})
    : fallback({...filterSettings,days:selected,options:count},[state.preferences],
      scoped||replan?week.proposals.map(p=>p.recipe.name):[],start,state.prices,!!replan||(scoped&&slot===undefined))
      .map((recipe,i)=>({...selection[i],recipe}))
  if(replan) {
    const {archivedPlans,...previous}=week
    week.archivedPlans=[{id:crypto.randomUUID(),savedAt:new Date().toISOString(),state:structuredClone(previous)},...(archivedPlans??[])]
    week.status='open'
    week.ballots={}
    week.done=[]
    week.meals=[]
    delete week.previousFinalized
    week.items=week.items.filter(item=>item.manual)
  }
  week.proposals=[...kept,...replacements.map(p=>({...p,id:crypto.randomUUID()}))].sort((a,b)=>a.day-b.day||a.slot-b.slot)
  week.settings=settings
  week.temporaryExclusions=exclusions
  week.error=null
  delete week.shortage
  state.weeks[start]=week
  writeExample(state)
}
