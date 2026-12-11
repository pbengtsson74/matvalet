import { createClient } from '@supabase/supabase-js'
import { isPreview, storagePrefix } from './runtime'
import { dateAt, decide, defaults, emptyPreferences, groceries, weekAt, type Ingredient, type Item, type Meal, type Preferences, type Proposal, type Settings } from '../supabase/functions/_shared/domain.ts'
import { priceRecipe, type PriceBook } from '../supabase/functions/_shared/pricing.ts'
import { fallback, reserve } from '../supabase/functions/_shared/recipes.ts'

export interface Snapshot {
  me: string; meName: string; admin: boolean; family: string
  settings: Settings; preferences: Preferences; members: {id:string;name:string;done:boolean}[]
  start: string; currentStart: string; weekId: string | null
  plannedDays?:number[]; pausedDays?:number[]; activeDays?:number[]; pauseDates?:string[]
  status: 'waiting'|'generating'|'open'|'ready'|'paused'; source: 'ai'|'reserve'|null; error: string | null; attempts: number
  proposals: Proposal[]; votes: Record<number,string>; results: {day:number;user:string;proposal:string}[]
  meals: (Meal & {original?:string})[]; items: Item[]; history: {start:string;status:string}[]; ratings: Record<string,string>
}
const url = isPreview ? undefined : import.meta.env.VITE_SUPABASE_URL
const token = isPreview ? undefined : import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
export const supabase = url && token ? createClient(url,token,{auth:{persistSession:true,autoRefreshToken:true}}) : null
export const demo = !supabase
const demoStart = weekAt()
const dataKey = storagePrefix + '-example-v1'
interface Example {
  settings: Settings; preferences: Preferences; ballots: Record<string,Record<number,string>>; done: string[];
  status: Snapshot['status']; proposals: Proposal[]; meals: Snapshot['meals']; items: Item[]; next: number;
  ratings: Record<string,string>; name: string; error: string | null; pauses?: string[]; prices?: PriceBook
}
const exampleProposals = (s: Settings) => fallback(s,[emptyPreferences],[],demoStart).map((recipe,i)=>({id:'example-'+i,day:s.days[Math.floor(i/s.options)],slot:i%s.options,recipe}))
function readExample(): Example {
  const saved = localStorage.getItem(dataKey)
  if (saved) {
    try {
      const loaded=JSON.parse(saved) as Example
      loaded.proposals=loaded.proposals.map(p=>p.recipe.pricing?p:{...p,recipe:priceRecipe(p.recipe,loaded.prices)})
      return loaded
    } catch { localStorage.removeItem(dataKey) }
  }
  const proposals = exampleProposals(defaults)
  const lead = reserve.slice(0,3)
  const rest = fallback(defaults,[emptyPreferences],lead.map(r=>r.name),demoStart)
  proposals.forEach((p,i)=>{p.recipe=i<3?priceRecipe(lead[i]):rest[i-3]})
  return {settings:defaults,preferences:emptyPreferences,ballots:{},done:[],status:'open',proposals,meals:[],items:[],next:0,ratings:{},name:'Du',error:null}
}
const writeExample = (state: Example) => localStorage.setItem(dataKey, JSON.stringify(state))
const previous = dateAt(demoStart,-7).toISOString().slice(0,10)
const pastPause = dateAt(demoStart,-14).toISOString().slice(0,10)
function exampleDays(state:Example,start=demoStart) {
  const plannedDays=[...new Set(state.proposals.map(p=>p.day))].sort((a,b)=>a-b)
  const pausedDays=Array.from({length:7},(_,i)=>i).filter(day=>(state.pauses??[]).includes(dateAt(start,day).toISOString().slice(0,10)))
  return {plannedDays,pausedDays,activeDays:plannedDays.filter(day=>!pausedDays.includes(day))}
}
const makeExampleSnapshot = (start?: string): Snapshot => {
  const state = readExample()
  const old = start === previous || start === pastPause
  const actualStart=old?start:demoStart
  const plan=exampleDays(state,actualStart)
  if(start===pastPause) {plan.pausedDays=plan.plannedDays;plan.activeDays=[]}
  const proposals=state.proposals.filter(p=>plan.activeDays.includes(p.day))
  const previousVotes=Object.fromEntries(proposals.filter(p=>p.slot===0).map(p=>[p.day,p.id]))
  const meals = old ? decide(proposals,{you:previousVotes},['you','guest'],0).meals : state.meals
  return {
    ...state,...plan,pauseDates:state.pauses??[],start:actualStart,currentStart:demoStart,weekId:'example',family:'Min familj',
    me:'you',meName:state.name,admin:true,source:'reserve',attempts:0,status:!plan.activeDays.length?'paused':old?'ready':state.status,
    members:[{id:'you',name:state.name,done:state.done.includes('you')},{id:'guest',name:'Familjemedlem',done:state.done.includes('guest')}],
    proposals,votes:old?previousVotes:state.ballots.you??{},results:(!old && state.done.length===2)?Object.entries(state.ballots).flatMap(([user,v])=>Object.entries(v).map(([d,proposal])=>({user,day:+d,proposal}))):[],
    meals, items:old?groceries(meals,proposals):state.items, history:[{start:previous,status:'ready'},{start:pastPause,status:'paused'}].filter(week=>week.start!==actualStart),
  }
}
function finalizeExample(state: Example) {
  const active=exampleDays(state).activeDays
  const result = decide(state.proposals.filter(p=>active.includes(p.day)),state.ballots,['you','guest'],state.next)
  state.next=result.next
  state.meals=result.meals.map(meal=>({...meal,original:meal.proposal}))
  state.items=groceries(state.meals,state.proposals,state.items)
  state.status='ready'
}
export async function snapshot(start?: string): Promise<Snapshot|null> {
  if (!supabase) return makeExampleSnapshot(start)
  const {data,error} = await supabase.rpc('mat_snapshot',{requested:start??null})
  if (error) throw new Error(error.message)
  const result=data as Snapshot|null
  if(result?.status==='waiting'&&result.activeDays?.length===0) return {...result,status:'paused'}
  return result
}
export async function command(action: string, data: Record<string,unknown> = {}): Promise<{token?:string}> {
  if (supabase) {
    const {data:result,error} = await supabase.rpc('mat_command',{action,data})
    if (error) throw new Error(error.code==='P0001'?error.message:'Ändringen kunde inte sparas. Försök igen.')
    return result
  }
  const state = readExample()
  switch (action) {
    case 'vote': {
      const day=Number(data.day)
      if(state.status==='ready'||!exampleDays(state).activeDays.includes(day)) throw new Error('Dagen är inte öppen för röstning.')
      if(state.ballots.you?.[day]!==data.proposal) state.done=state.done.filter(member=>member!=='you')
      state.ballots.you={...state.ballots.you,[day]:String(data.proposal)}
      break
    }
    case 'pause': {
      const start=Date.parse(String(data.from)), end=Date.parse(String(data.to))
      if(!data.confirmed||!Number.isFinite(start)||!Number.isFinite(end)||start>end||end-start>365*86400000) throw new Error('Kontrollera datumintervallet.')
      const paused=new Set(state.pauses??[])
      const changed=new Set<string>()
      for(let date=start;date<=end;date+=86400000) {
        const value=new Date(date).toISOString().slice(0,10)
        if(state.status==='ready'&&value>=demoStart&&value<=dateAt(demoStart,6).toISOString().slice(0,10)) continue
        if(!!data.paused!==paused.has(value)) changed.add(value)
        if(data.paused) paused.add(value); else paused.delete(value)
      }
      state.pauses=[...paused].sort()
      const weeks=exampleDays(state).plannedDays.filter(day=>changed.has(dateAt(demoStart,day).toISOString().slice(0,10)))
      if(weeks.length) {
        state.done=[]
        for(const votes of Object.values(state.ballots)) for(const day of weeks) delete votes[day]
      }
      break
    }
    case 'demoPrices': {
      const fetched=new Date(Date.now()-(data.scenario==='stale'?15*86400000:0)).toISOString()
      if(data.scenario!=='error') state.prices=data.scenario==='reserve'?{}:{kycklingfilé:{unit:'kg',sek:112,samples:3,area:'local',fetched},pasta:{unit:'kg',sek:30,samples:3,area:'local',fetched}}
      state.proposals=state.proposals.map(p=>({...p,recipe:priceRecipe(p.recipe,state.prices)}))
      break
    }
    case 'confirm': state.done=['you']; break
    case 'demoGuest':
      state.ballots.guest=Object.fromEntries(state.proposals.filter(p=>p.slot===1&&exampleDays(state).activeDays.includes(p.day)).map(p=>[p.day,p.id]))
      state.done=['you','guest']; finalizeExample(state); break
    case 'close': finalizeExample(state); break
    case 'settings': state.settings=data.settings as Settings; break
    case 'preferences': state.preferences=data.preferences as Preferences; state.name=String(data.name); break
    case 'replace':
    case 'portions':
      state.meals=state.meals.map(m=>m.day===data.day?{...m,proposal:String(data.proposal),portions:action==='portions'?Number(data.portions):m.portions}:m)
      state.items=groceries(state.meals,state.proposals,state.items)
      break
    case 'rate': {
      const recipe = state.proposals.find(p=>p.id===data.proposal)?.recipe
      if (recipe) {
        if (typeof data.label==='string') state.ratings[recipe.name]=data.label
        else delete state.ratings[recipe.name]
      }
      break
    }
    case 'add': state.items.push({...data as unknown as Ingredient,key:'manual:'+crypto.randomUUID(),manual:true}); break
    case 'item': state.items=state.items.map(i=>i.key===data.key?{...i,...data.patch as Partial<Item>}:i); break
    case 'reset': localStorage.removeItem(dataKey); return {}
    default: throw new Error('Åtgärden kräver ett anslutet familjekonto.')
  }
  writeExample(state)
  return {}
}
export async function generate(manual = false) {
  if (supabase) {
    const {error} = await supabase.functions.invoke('generate',{body:{manual}})
    if (error) throw new Error('Matförslagen kunde inte hämtas. Försök igen under Inställningar.')
    return
  }
  const state = readExample()
  if (!exampleDays(state).activeDays.length) return
  if (Object.values(state.ballots).some(votes=>Object.keys(votes).length) || state.status==='ready') throw new Error('Veckan har redan röster eller en färdig matsedel.')
  try {
    state.proposals=fallback(state.settings,[state.preferences],[],demoStart,state.prices).map((recipe,i)=>({
      id:'example-'+i,recipe,day:state.settings.days[Math.floor(i/state.settings.options)],slot:i%state.settings.options,
    }))
    state.error=null
  } catch (error) {
    state.error=error instanceof Error?error.message:'Matförslagen kunde inte skapas.'
  }
  writeExample(state)
}
