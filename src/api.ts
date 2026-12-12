import { createClient } from '@supabase/supabase-js'
import { isPreview, storagePrefix } from './runtime'
import { dateAt, decide, defaults, emptyPreferences, groceries, mondayOf, weekAt, type Ingredient, type Item, type Meal, type Preferences, type Proposal, type Settings } from '../supabase/functions/_shared/domain.ts'
import { priceRecipe, type PriceBook } from '../supabase/functions/_shared/pricing.ts'
import { fallback, fits, reserve } from '../supabase/functions/_shared/recipes.ts'

export interface Snapshot {
  canPlan?:boolean; archived?:boolean; replanning?:boolean; archivedPlans?:{id:string;savedAt:string}[]
  me: string; meName: string; admin: boolean; family: string
  settings: Settings; preferences: Preferences; members: {id:string;name:string;done:boolean}[]
  start: string; currentStart: string; weekId: string | null
  temporaryExclusions?:string[]; plannedDays?:number[]; pausedDays?:number[]; activeDays?:number[]; pauseDates?:string[]
  status: 'waiting'|'generating'|'open'|'ready'|'paused'; source: 'ai'|'reserve'|null; error: string | null; attempts: number
  proposals: Proposal[]; votes: Record<number,string>; results: {day:number;user:string;proposal:string}[]
  meals: (Meal & {original?:string})[]; items: Item[]; history: {start:string;status:string}[]; ratings: Record<string,string>
}
const url = isPreview ? undefined : import.meta.env.VITE_SUPABASE_URL
const token = isPreview ? undefined : import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
export const supabase = url && token ? createClient(url,token,{auth:{persistSession:true,autoRefreshToken:true}}) : null
export const demo = !supabase
const dataKey = storagePrefix + '-example-v1'
interface ExampleWeek {
  archivedPlans?:{id:string;savedAt:string;state:ExampleWeek}[]
  temporaryExclusions?:string[]; settings: Settings; ballots: Record<string,Record<number,string>>; done: string[]
  status: Snapshot['status']; proposals: Proposal[]; meals: Snapshot['meals']; items: Item[]; error: string | null
}
interface Example {
  settings: Settings; preferences: Preferences; weeks: Record<string,ExampleWeek>; next: number
  ratings: Record<string,string>; name: string; pauses: string[]; prices?: PriceBook
}
export interface CommandResult {token?:string; changed?:number; firstChanged?:string|null; lockedWeeks?:string[]}

const dayKey = (start:string,offset:number) => dateAt(start,offset).toISOString().slice(0,10)
const emptyExample = ():Example => ({settings:defaults,preferences:emptyPreferences,weeks:{},next:0,ratings:{},name:'Du',pauses:[]})
function readExample(): Example {
  const saved=localStorage.getItem(dataKey)
  if(!saved) return emptyExample()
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
    localStorage.removeItem(storagePrefix+'-schedule')
    return emptyExample()
  }
}
function writeExample(state:Example) {localStorage.setItem(dataKey,JSON.stringify(state))}

function exampleDays(state:Example,week:ExampleWeek,start:string) {
  const plannedDays=[...week.settings.days].sort((a,b)=>a-b)
  const pausedDays=Array.from({length:7},(_,i)=>i).filter(day=>state.pauses.includes(dayKey(start,day)))
  return {plannedDays,pausedDays,activeDays:plannedDays.filter(day=>!pausedDays.includes(day))}
}

function fillExampleWeek(state:Example,week:ExampleWeek,start:string) {
  if(week.status==='ready') return
  const days=exampleDays(state,week,start).activeDays.filter(day=>!week.proposals.some(p=>p.day===day))
  if(!days.length) return
  try {
    const settings={...week.settings,days,exclude:[...week.settings.exclude,...(week.temporaryExclusions??[])]}
    const lead=start===weekAt(new Date(),state.settings.release)&&!week.proposals.length&&settings.options===3
      ? reserve.slice(0,3).filter(recipe=>fits(recipe,settings,[state.preferences],[])).map(recipe=>priceRecipe(recipe,state.prices)) : []
    const recipes=[...lead,...fallback(settings,[state.preferences],lead.map(recipe=>recipe.name),start,state.prices)]
    week.proposals.push(...days.flatMap((day,index)=>recipes.slice(index*settings.options,(index+1)*settings.options)
      .map((recipe,slot)=>({id: `example-${start}-${day}-${slot}`,day,slot,recipe}))))
    week.proposals.sort((a,b)=>a.day-b.day||a.slot-b.slot)
    week.error=null
  } catch(error) {
    week.error=error instanceof Error?error.message:'Matförslagen kunde inte skapas.'
  }
}

function finalizeExample(state: Example,week:ExampleWeek,start:string) {
  const active=exampleDays(state,week,start).activeDays
  const result=decide(week.proposals.filter(p=>active.includes(p.day)),week.ballots,['you','guest'],state.next)
  state.next=result.next
  week.meals=result.meals.map(meal=>({...meal,original:meal.proposal}))
  week.items=groceries(week.meals,week.proposals,week.items)
  week.status='ready'
}

function getExampleWeek(state:Example,start:string): ExampleWeek {
  const current=weekAt(new Date(),state.settings.release)
  if(state.weeks[start]) {
    const week=state.weeks[start]
    fillExampleWeek(state,week,start)
    return week
  }
  const week:ExampleWeek={settings:state.settings,ballots:{},done:[],status:'open',proposals:[],meals:[],items:[],error:null}
  const previous=dayKey(current,-7)
  const pastPause=dayKey(current,-14)
  if(start===pastPause) return {...week,status:'paused'}
  fillExampleWeek(state,week,start)
  if(start===previous) {
    week.ballots.you=Object.fromEntries(week.proposals.filter(p=>p.slot===0).map(p=>[p.day,p.id]))
    finalizeExample({...state},week,start)
  }
  return week
}

const makeExampleSnapshot = (requested?: string): Snapshot => {
  const state=readExample()
  const currentStart=weekAt(new Date(),state.settings.release)
  const start=requested?mondayOf(requested):currentStart
  const week=getExampleWeek(state,start)
  const plan=exampleDays(state,week,start)
  if(week.status==='paused') {
    plan.pausedDays=plan.plannedDays
    plan.activeDays=[]
  }
  const history=new Map([[dayKey(currentStart,-7),'ready'],[dayKey(currentStart,-14),'paused']])
  for(const [date,value] of Object.entries(state.weeks)) if(value.status==='ready'||value.archivedPlans?.length) history.set(date,'ready')
  for(const date of state.pauses) if(date<currentStart&&!history.has(mondayOf(date))) history.set(mondayOf(date),'paused')
  return {
    ...week,...plan,archivedPlans:week.archivedPlans?.map(({id,savedAt})=>({id,savedAt})),settings:state.settings,ratings:state.ratings,preferences:state.preferences,
    pauseDates:state.pauses,start,currentStart,weekId:'example-'+start,family:isPreview?'Bengtssons':'Min familj',
    me:'you',meName:state.name,admin:true,source:'reserve',attempts:0,
    status:!plan.activeDays.length?'paused':week.error&&week.status!=='ready'?'waiting':week.status,
    members:[{id:'you',name:state.name,done:week.done.includes('you')},{id:'guest',name:'Familjemedlem',done:week.done.includes('guest')}],
    proposals:week.proposals.map(p=>p.recipe.pricing?p:{...p,recipe:priceRecipe(p.recipe,state.prices)}).filter(p=>plan.activeDays.includes(p.day)),
    votes:week.ballots.you??{},
    results:week.done.length===2?Object.entries(week.ballots).flatMap(([user,v])=>Object.entries(v).map(([d,proposal])=>({user,day:+d,proposal}))):[],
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
    for(const votes of Object.values(week.ballots)) for(const day of affected) delete votes[day]
  }
  const first=[...changed][0]
  return {changed:changed.size,firstChanged:first?mondayOf(first):null,lockedWeeks:[...locked]}
}

export async function snapshot(start?: string): Promise<Snapshot|null> {
  if (!supabase) return makeExampleSnapshot(start)
  const {data,error} = await supabase.rpc('mat_snapshot',{requested:start??null})
  if (error) throw new Error(error.message)
  const result=data as Snapshot|null
  if(result?.status==='waiting'&&result.activeDays?.length===0) return {...result,status:'paused'}
  return result
}
export async function command(action: string, data: Record<string,unknown> = {}): Promise<CommandResult> {
  if (supabase) {
    const {data:result,error} = await supabase.rpc('mat_command',{action,data})
    if (error) throw new Error(error.code==='P0001'?error.message:'Ändringen kunde inte sparas. Försök igen.')
    return result
  }
  if(action==='reset') {
    if(!isPreview) throw new Error('Återställning kan bara användas i förhandsvisningen.')
    localStorage.removeItem(dataKey)
    localStorage.removeItem(storagePrefix+'-schedule')
    return {}
  }
  const state=readExample()
  if(action==='pause') {
    const result=changeExamplePause(state,data)
    writeExample(state)
    return result
  }
  const start=typeof data.start==='string'?mondayOf(data.start):weekAt(new Date(),state.settings.release)
  const week=getExampleWeek(state,start)
  const active=exampleDays(state,week,start).activeDays
  const saveWeek=!['demoPrices','settings','preferences'].includes(action)
  if(saveWeek) state.weeks[start]=week
  switch (action) {
    case 'vote': {
      const day=Number(data.day)
      if(week.status!=='open'||!active.includes(day)||!week.proposals.some(p=>p.day===day&&p.id===data.proposal)) throw new Error('Dagen är inte öppen för röstning.')
      if(week.ballots.you?.[day]!==data.proposal) week.done=week.done.filter(member=>member!=='you')
      week.ballots.you={...week.ballots.you,[day]:String(data.proposal)}
      break
    }
    case 'demoPrices': {
      const fetched=new Date(Date.now()-(data.scenario==='stale'?15*86400000:0)).toISOString()
      if(data.scenario!=='error') state.prices=data.scenario==='reserve'?{}:{kycklingfilé:{unit:'kg',sek:112,samples:3,area:'local',fetched},pasta:{unit:'kg',sek:30,samples:3,area:'local',fetched}}
      state.weeks[start]=week
      for(const saved of Object.values(state.weeks)) saved.proposals=saved.proposals.map(p=>({...p,recipe:priceRecipe(p.recipe,state.prices)}))
      break
    }
    case 'confirm':
      if(week.status!=='open'||!active.length||active.some(day=>!week.ballots.you?.[day])) throw new Error('Välj en rätt för varje aktiv dag.')
      week.done=['you']; break
    case 'demoGuest':
      if(week.status!=='open'||!week.done.includes('you')) throw new Error('Bekräfta dina val först.')
      week.ballots.guest=Object.fromEntries(week.proposals.filter(p=>p.slot===1&&active.includes(p.day)).map(p=>[p.day,p.id]))
      week.done=['you','guest']; finalizeExample(state,week,start); break
    case 'close':
      if(week.status!=='open'||!active.length) throw new Error('Veckan kan inte avslutas.')
      finalizeExample(state,week,start); break
    case 'settings': state.settings=data.settings as Settings; break
    case 'preferences': state.preferences=data.preferences as Preferences; state.name=String(data.name); break
    case 'replace':
    case 'portions':
      if(week.status!=='ready'||!week.proposals.some(p=>p.id===data.proposal&&p.day===data.day))
        throw new Error('Rätten finns inte i den här veckans matsedel.')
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
  const saved=readExample().weeks[start]?.archivedPlans?.find(plan=>plan.id===revision)?.state
  if(!saved) throw new Error('Den tidigare planeringen kunde inte hämtas.')
  const base=makeExampleSnapshot(start)
  return {...base,archived:true,status:'ready',items:saved.items,meals:saved.meals,proposals:saved.proposals,
    members:base.members.map(member=>({...member,done:saved.done.includes(member.id)})),
    votes:saved.ballots.you??{},results:saved.done.length===2?Object.entries(saved.ballots)
      .flatMap(([user,votes])=>Object.entries(votes).map(([day,proposal])=>({user,day:+day,proposal}))):[]}
}
export interface RecipeChange {day?:number;slot?:number;exclusions?:string[];replan?:{confirmed:true;ackPurchased:boolean}}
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
  const state=readExample()
  const start=requested?mondayOf(requested):weekAt(new Date(),state.settings.release)
  const week=getExampleWeek(state,start)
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
  const recipes=fallback({...settings,days:selected,options:count,exclude:[...settings.exclude,...exclusions]},
    [state.preferences],scoped||replan?week.proposals.map(p=>p.recipe.name):[],start,state.prices,!!replan||(scoped&&slot===undefined))
  if(replan) {
    const {archivedPlans,...previous}=week
    week.archivedPlans=[{id:crypto.randomUUID(),savedAt:new Date().toISOString(),state:structuredClone(previous)},...(archivedPlans??[])]
    week.status='open'
    week.ballots={}
    week.done=[]
    week.meals=[]
    week.items=week.items.filter(item=>item.manual)
  }
  week.proposals=[...kept,...selected.flatMap((day,index)=>recipes.slice(index*count,(index+1)*count)
    .map((recipe,i)=>({id:crypto.randomUUID(),day,slot:slot??i,recipe})))].sort((a,b)=>a.day-b.day||a.slot-b.slot)
  week.settings=settings
  week.temporaryExclusions=exclusions
  week.error=null
  state.weeks[start]=week
  writeExample(state)
}
