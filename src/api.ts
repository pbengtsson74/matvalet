import { createClient } from '@supabase/supabase-js'
import { isPreview, storagePrefix } from './runtime'
import { dateAt, decide, defaults, emptyPreferences, groceries, weekAt, type Ingredient, type Item, type Meal, type Preferences, type Proposal, type Settings } from '../supabase/functions/_shared/domain.ts'
import { fallback, reserve } from '../supabase/functions/_shared/recipes.ts'

export interface Snapshot {
  me: string; meName: string; admin: boolean; family: string
  settings: Settings; preferences: Preferences; members: {id:string;name:string;done:boolean}[]
  start: string; currentStart: string; weekId: string | null
  status: 'waiting'|'generating'|'open'|'ready'; source: 'ai'|'reserve'|null; error: string | null; attempts: number
  proposals: Proposal[]; votes: Record<number,string>; results: {day:number;user:string;proposal:string}[]
  meals: (Meal & {original?:string})[]; items: Item[]; history: {start:string;status:string}[]; ratings: Record<string,string>
}
const url = isPreview ? undefined : import.meta.env.VITE_SUPABASE_URL
const token = isPreview ? undefined : import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
export const supabase = url && token ? createClient(url,token) : null
export const demo = !supabase
const demoStart = weekAt()
const dataKey = storagePrefix + '-example-v1'
interface Example {
  settings: Settings; preferences: Preferences; ballots: Record<string,Record<number,string>>; done: string[];
  status: Snapshot['status']; proposals: Proposal[]; meals: Snapshot['meals']; items: Item[]; next: number;
  ratings: Record<string,string>; name: string; error: string | null
}
const exampleProposals = (s: Settings) => fallback(s,[emptyPreferences],[],demoStart).map((recipe,i)=>({id:'example-'+i,day:s.days[Math.floor(i/s.options)],slot:i%s.options,recipe}))
function readExample(): Example {
  const saved = localStorage.getItem(dataKey)
  if (saved) {
    try { return JSON.parse(saved) } catch { localStorage.removeItem(dataKey) }
  }
  const proposals = exampleProposals(defaults)
  const lead = reserve.slice(0,3)
  const rest = fallback(defaults,[emptyPreferences],lead.map(r=>r.name),demoStart)
  proposals.forEach((p,i)=>{p.recipe=i<3?lead[i]:rest[i-3]})
  return {settings:defaults,preferences:emptyPreferences,ballots:{},done:[],status:'open',proposals,meals:[],items:[],next:0,ratings:{},name:'Du',error:null}
}
const writeExample = (state: Example) => localStorage.setItem(dataKey, JSON.stringify(state))
const previous = dateAt(demoStart,-7).toISOString().slice(0,10)
const makeExampleSnapshot = (start?: string): Snapshot => {
  const state = readExample()
  const old = start === previous
  const meals = old ? decide(state.proposals,{},['you','guest'],0).meals : state.meals
  return {
    ...state, start:old?previous:demoStart,currentStart:demoStart,weekId:'example',family:'Min familj',
    me:'you',meName:state.name,admin:true,source:'reserve',attempts:0,status:old?'ready':state.status,
    members:[{id:'you',name:state.name,done:state.done.includes('you')},{id:'guest',name:'Familjemedlem',done:state.done.includes('guest')}],
    votes:state.ballots.you??{},results:(!old && state.done.length===2)?Object.entries(state.ballots).flatMap(([user,v])=>Object.entries(v).map(([d,proposal])=>({user,day:+d,proposal}))):[],
    meals, items:old?groceries(meals,state.proposals):state.items, history:[{start:old?demoStart:previous,status:'ready'}],
  }
}
function finalizeExample(state: Example) {
  const result = decide(state.proposals,state.ballots,['you','guest'],state.next)
  state.next=result.next
  state.meals=result.meals.map(meal=>({...meal,original:meal.proposal}))
  state.items=groceries(state.meals,state.proposals,state.items)
  state.status='ready'
}
export async function snapshot(start?: string): Promise<Snapshot|null> {
  if (!supabase) return makeExampleSnapshot(start)
  const {data,error} = await supabase.rpc('mat_snapshot',{requested:start??null})
  if (error) throw new Error(error.message)
  return data
}
export async function command(action: string, data: Record<string,unknown> = {}): Promise<{token?:string}> {
  if (supabase) {
    const {data:result,error} = await supabase.rpc('mat_command',{action,data})
    if (error) throw new Error(error.code==='P0001'?error.message:'Ändringen kunde inte sparas. Försök igen.')
    return result
  }
  const state = readExample()
  switch (action) {
    case 'vote': state.ballots.you={...state.ballots.you,[Number(data.day)]:String(data.proposal)}; break
    case 'confirm': state.done=['you']; break
    case 'demoGuest':
      state.ballots.guest=Object.fromEntries(state.proposals.filter(p=>p.slot===1).map(p=>[p.day,p.id]))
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
  if (Object.keys(state.ballots).length || state.status==='ready') throw new Error('Veckan har redan röster eller en färdig matsedel.')
  try {
    state.proposals=fallback(state.settings,[state.preferences],[],demoStart).map((recipe,i)=>({
      id:'example-'+i,recipe,day:state.settings.days[Math.floor(i/state.settings.options)],slot:i%state.settings.options,
    }))
    state.error=null
  } catch (error) {
    state.error=error instanceof Error?error.message:'Matförslagen kunde inte skapas.'
  }
  writeExample(state)
}
