import { calendarWeek, canPlan, nextPlanningWeek } from '../supabase/functions/_shared/schedule.ts'
import { assertMeals, availableOffers, defaultMealPreferences, mealDate, ownerMealPreferences, validMealPreferences, type MealPreferences, type MealPlanLimits } from '../supabase/functions/_shared/catalog/meal-preferences.ts'
import { isSystemLifecycle, previewHome, previewIsAdmin, previewIsSystemAdmin, previewSystemCommand, type SystemOverview, previewViewerActive, previewPendingInvites, previewHouseholdCommand, type PendingInvite, type InvitationDetails } from './households-preview'
import { createClient } from '@supabase/supabase-js'
import { isPreview, isStaging, scheduleKey, exampleKeyForHousehold, previewHousehold } from './runtime'
import { dateAt, decide, defaults, emptyPreferences, groceries, mondayOf, weekAt, type Ingredient, type Item, type Meal, type Preferences, type Proposal, type Settings } from '../supabase/functions/_shared/domain.ts'
import { priceRecipe, type PriceBook } from '../supabase/functions/_shared/pricing.ts'
import { finalizedGroups, planRecipes, planningCatalog, RecipeSelectionError, type SelectionShortage } from '../supabase/functions/_shared/catalog/planner.ts'
import { pilotRecipe, restrictionMatches } from '../supabase/functions/_shared/catalog/catalog.ts'
import { fallback, fits } from '../supabase/functions/_shared/recipes.ts'

export interface Snapshot {
  shortage?:SelectionShortage
  mealPreferences?:MealPreferences
  pendingInvites?:PendingInvite[]; householdId?:string; systemAdmin?:boolean
  favorites?:Proposal[]; favoriteMember?:string; unmatchedHistory?:string[]
  canPlan?:boolean; canGenerate?:boolean; archived?:boolean; replanning?:boolean; archivedPlans?:{id:string;savedAt:string}[]
  me: string; meName: string; admin: boolean; family: string
  settings: Settings; preferences: Preferences; members: {id:string;name:string;done:boolean; role?:'admin'|'member'}[]
  start: string; currentStart: string; weekId: string | null
  temporaryExclusions?:string[]; plannedDays?:number[]; pausedDays?:number[]; activeDays?:number[]; pauseDates?:string[]
  status: 'waiting'|'generating'|'open'|'ready'|'paused'|'closed'; source: 'ai'|'reserve'|'catalog'|null; error: string | null; attempts: number
  proposals: Proposal[]; votes: Record<number,string>; results: {day:number;user:string;proposal:string}[]
  meals: (Meal & {original?:string})[]; items: Item[]; history: {start:string;status:string}[]; ratings: Record<string,string>
}
const url = isPreview ? undefined : import.meta.env.VITE_SUPABASE_URL
const token = isPreview ? undefined : import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
export const supabase = url && token ? createClient(url,token,{global:{fetch:(input,init)=>fetch(input,{...init,cache:'no-store'})},auth:{persistSession:true,autoRefreshToken:true,...(isStaging?{storageKey:'staging-matvalet-auth'}:{})}}) : null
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
const emptyExample = ():Example => ({settings:{...defaults,options:2},preferences:emptyPreferences,weeks:{},next:0,ratings:{},name:'Du',pauses:[]})
function readExample(): Example {
  const saved=localStorage.getItem(dataKey)
  if(!saved) {
    const state=emptyExample()
    if(isPreview) state.name=previewHome()?.admin??state.name
    // Start the local demo with a sample week and a sample archive.
    const current=calendarWeek()
    const previous=dayKey(current,-7)
    state.weeks[previous]=getExampleWeek(state,previous,true)
    state.weeks[current]=getExampleWeek(state,current,true)
    if(!isPreview||previewHousehold<=2) {
      const next=nextPlanningWeek()
      state.weeks[next]=getExampleWeek(state,next,true)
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
    const recipes=fallback(settings,[state.preferences],[],start,state.prices)
    week.proposals.push(...days.flatMap((day,index)=>recipes.slice(index*settings.options,(index+1)*settings.options)
      .map((recipe,slot)=>({id: `example-${start}-${day}-${slot}`,day,slot,recipe}))))
    week.proposals.sort((a,b)=>a.day-b.day||a.slot-b.slot)
    week.error=null
  } catch(error) {
    week.shortage=error instanceof RecipeSelectionError?error.shortage:undefined
    week.error=error instanceof Error?error.message:'Matförslagen kunde inte skapas.'
  }
}

function finalizeExample(state: Example,week:ExampleWeek,start:string,ownerOnly=false) {
  const active=exampleDays(state,week,start).activeDays
  const result=decide(week.proposals.filter(p=>active.includes(p.day)),ownerOnly?{you:week.ballots.you}:week.ballots,ownerOnly?['you']:['you','guest'],state.next)
  if(isPreview) assertExampleMeals(state,week,weekLimits(state,start),currentMeals(week,result.meals))
  if(!ownerOnly) state.next=result.next
  week.finalizedGuest=isPreview?(previewHome()?.guest?.id??'guest'):'guest'
  week.meals=result.meals.map(meal=>({...meal,decider:meal.decider==='guest'?week.finalizedGuest:meal.decider==='you'?(previewHome()?.adminId??'you'):meal.decider,original:meal.proposal,...(ownerOnly?{reason:'Fastställd av ägaren'}:{})}))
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

function getExampleWeek(state:Example,start:string,seed=false): ExampleWeek {
  const current=calendarWeek()
  if(state.weeks[start]) return state.weeks[start]
  const week:ExampleWeek={settings:state.settings,ballots:{},done:[],status:'waiting',proposals:[],meals:[],items:[],error:null}
  const previous=dayKey(current,-7)
  const pastPause=dayKey(current,-14)
  if(start===pastPause) return {...week,status:'paused'}
  if(seed&&(start>=current||start===previous)) {
    fillExampleWeek(state,week,start)
    if(week.proposals.length) week.status='open'
  }
  if(seed&&start<=current&&week.proposals.length) {
    week.ballots.you=Object.fromEntries(week.proposals.filter(p=>p.slot===0).map(p=>[p.day,p.id]))
    finalizeExample({...state},week,start)
  }
  return week
}

const makeExampleSnapshot = (requested?: string): Snapshot => {
  const state=readExample()
  const currentStart=calendarWeek()
  const start=requested?mondayOf(requested):currentStart
  const week=getExampleWeek(state,start)
  const eligible=canPlan(start)
  const closed=!eligible&&week.status!=='ready'&&week.status!=='paused'
  const plan=exampleDays(state,week,start)
  if(week.status==='paused') {
    plan.pausedDays=plan.plannedDays
    plan.activeDays=[]
  }
  if(isPreview) {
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
  for(const [date,value] of Object.entries(state.weeks)) if(value.status==='ready'||value.archivedPlans?.length) history.set(date,'ready')
  for(const date of state.pauses) if(date<currentStart&&!history.has(mondayOf(date))) history.set(mondayOf(date),'paused')
  const available=visibleOffers(state,week,start)
  const hidden=week.status!=='ready'&&available.length<week.proposals.filter(offer=>plan.activeDays.includes(offer.day)).length
  return {
    ...plan,canPlan:eligible,canGenerate:eligible&&!week.proposals.length&&week.status!=='ready'&&plan.activeDays.length>0,temporaryExclusions:week.temporaryExclusions,mealPreferences:isPreview?mealPreferencesFor(state):undefined,
    error:week.shortage||/^Det behövs \d+ olika rättgrupper, men bara/.test(week.error??'')?null:week.error??(hidden?'Några förslag har blivit spärrade av hushållets inställningar eller en närliggande matsedel. Välj ett tillåtet alternativ.':null),
    shortage:week.shortage,meals:week.meals,items:week.items,
    archivedPlans:week.archivedPlans?.map(({id,savedAt})=>({id,savedAt})),settings:state.settings,ratings:state.ratings,preferences:favoriteMember==='guest'?(state.guestPreferences??emptyPreferences):state.preferences,
    pauseDates:state.pauses,start,currentStart,weekId:'example-'+start,family:home?.name??'Min familj',householdId:isPreview?'preview-'+previewHousehold:undefined,
    me:member==='guest'?(home?.guest?.id??'guest'):adminId,meName:member==='guest'?(home?.guest?.name??'Familjemedlem'):state.name,admin:member==='you',systemAdmin:isPreview&&previewIsSystemAdmin(),pendingInvites:isPreview&&member==='you'?previewPendingInvites():undefined,source:isPreview?'catalog':'reserve',attempts:0,
    ...(isPreview?{favorites,favoriteMember,unmatchedHistory:exampleHistory(state,start,true).unmatched}:{}),
    status:!plan.activeDays.length?'paused':closed?'closed':week.status!=='ready'&&
      (isPreview?plan.activeDays.some(day=>!available.some(p=>p.day===day)):!!week.error)?'waiting':week.status,
    members:[{id:adminId,name:state.name,role:'admin',done:week.done.includes('you')},...(!isPreview||home?.guest?[{id:home?.guest?.id??'guest',name:home?.guest?.name??'Familjemedlem',role:'member' as const,done:week.done.includes('guest')}]:[])],
    proposals:closed?[]:available.map(p=>!isPreview&&p.recipe.pricing?p:{...p,recipe:priceRecipe(p.recipe,isPreview?undefined:state.prices)}).filter(p=>plan.activeDays.includes(p.day)),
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
  if(data.paused===false&&Object.entries(state.weeks).some(([start,week])=>week.status==='open'&&week.proposals.length
    &&week.settings.days.some(day=>Date.parse(dayKey(start,day))>=from&&Date.parse(dayKey(start,day))<=to
      &&state.pauses.includes(dayKey(start,day))&&!week.proposals.some(p=>p.day===day)))) {
    throw new Error('En överhoppad dag utan förslag kan inte återöppnas efter att veckan har planerats.')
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
  const start=typeof data.start==='string'?mondayOf(data.start):calendarWeek()
  const week=getExampleWeek(state,start)
  const active=exampleDays(state,week,start).activeDays
  if(['vote','confirm','close','demoGuest'].includes(action)&&!canPlan(start)) throw new Error('Röstningen är stängd.')
  const saveWeek=!['demoPrices','settings','preferences'].includes(action)
  if(saveWeek) state.weeks[start]=week
  switch (action) {
    case 'vote': {
      const day=Number(data.day)
      if(week.status!=='open'||!active.includes(day)||!visibleOffers(state,week,start).some(p=>p.day===day&&p.id===data.proposal)) throw new Error('Dagen är inte öppen för röstning.')
      week.done=week.done.filter(done=>done!==member)
      if(week.ballots[member]?.[day]===data.proposal) delete week.ballots[member][day]
      else week.ballots[member]={...week.ballots[member],[day]:String(data.proposal)}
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
      week.done=[...new Set([...week.done,member])]; if(week.done.length===2||isPreview&&!previewHome()?.guest) finalizeExample(state,week,start); break
    case 'demoGuest':
      if(week.status!=='open'||!week.done.includes('you')) throw new Error('Bekräfta dina val först.')
      week.ballots.guest=Object.fromEntries(week.proposals.filter(p=>p.slot===1&&active.includes(p.day)).map(p=>[p.day,p.id]))
      week.done=['you','guest']; finalizeExample(state,week,start); break
    case 'close':
      if(member!=='you'||data.confirmed!==true||week.status!=='open'||!active.length||week.done.includes('guest')
        ||isPreview&&!previewHome()?.guest||active.some(day=>!week.ballots.you?.[day])) throw new Error('Veckan kan inte fastställas manuellt.')
      week.done=['you']; finalizeExample(state,week,start,true); break
    case 'settings': {
      const current=data.settings as Settings
      const weekdays=current.days.filter(day=>day>=0&&day<4)
      state.settings={...current,days:weekdays.length?weekdays:[0,1,2,3],options:2}
      break
    }
    case 'preferences':
      if(testPerson()==='guest') state.guestPreferences=data.preferences as Preferences
      else {state.preferences=data.preferences as Preferences;state.name=String(data.name)}
      break
    case 'customDinner': {
      const current=week.meals.find(meal=>meal.day===data.day)
      if(member!=='you'||data.confirmed!==true||week.status!=='ready'||start<calendarWeek()||!current||!active.includes(current.day))
        throw new Error('Bara hushållets ägare kan bekräfta ett eget middagsval på en fastställd middag.')
      if(data.expected!==current.proposal||data.expectedName!==(current.customName??null))
        throw new Error('Matsedeln har ändrats. Öppna middagen igen.')
      const customName=String(data.name??'').trim()||'Eget val'
      if(customName.length>80) throw new Error('Använd högst 80 tecken i maträttsnamnet.')
      week.meals=week.meals.map(meal=>meal===current?{...meal,customName}:meal)
      if(!current.customName) week.items=groceries(week.meals,week.proposals,week.items,true)
      break
    }
    case 'replace':
    case 'portions':
      if(week.meals.some(meal=>meal.day===data.day&&meal.customName)) throw new Error('Ett eget middagsval kan inte bytas tillbaka till ett recept.')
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
    case 'item': {
      const item=week.items.find(i=>i.key===data.key&&!i.deleted)
      if(!item) throw new Error('Varan har redan tagits bort.')
      const patch=data.patch as Partial<Item>
      const expected=data.expected as Partial<Item>|undefined
      if(item.manual&&expected&&(expected.name!==item.name||expected.amount!==item.amount||expected.unit!==item.unit||expected.group!==item.group))
        throw new Error('Varan har ändrats. Öppna den igen.')
      const changed=(patch.name!==undefined&&patch.name!==item.name)||(patch.amount!==undefined&&patch.amount!==item.amount)||(patch.unit!==undefined&&patch.unit!==item.unit)
      const updated={...item,...patch,...(!item.manual&&changed?{checked:false,home:false}:{})}
      if(updated.carriedPurchased&&!updated.checked) updated.deleted=true
      if(!updated.checked) {delete updated.purchasedAmount;delete updated.purchasedUnit}
      week.items=week.items.map(i=>i===item?updated:i)
      break
    }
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
export async function generate(requested?: string) {
  if(supabase) {
    const {data,error}=await supabase.functions.invoke('generate',{body:{manual:true,requested}})
    if(error) {
      const problem=error.context instanceof Response?await error.context.json().catch(()=>null):null
      throw new Error(problem?.error??'Matförslagen kunde inte hämtas. Försök igen.')
    }
    if(data?.error) throw new Error(data.error)
    return
  }
  return withExampleLock(()=>{
    if(isPreview&&!previewViewerActive()) throw new Error('Ditt medlemskap är inte längre aktivt.')
    const state=readExample()
    const start=requested??nextPlanningWeek()
    if(!canPlan(start)) throw new Error('Välj nästa eller nästnästa vecka.')
    const week=getExampleWeek(state,start)
    if(week.proposals.length||week.status==='ready') throw new Error('Veckans matförslag finns redan.')
    const weekdays=state.settings.days.filter(day=>day>=0&&day<4)
    week.settings={...state.settings,days:weekdays.length?weekdays:[0,1,2,3],options:2}
    if(!exampleDays(state,week,start).activeDays.length) return
    fillExampleWeek(state,week,start)
    if(!week.proposals.length) {
      if(week.shortage) throw new RecipeSelectionError(week.shortage)
      throw new Error(week.error??'Veckans förslag kunde inte skapas.')
    }
    week.status='open'
    state.weeks[start]=week
    writeExample(state)
  })
}
