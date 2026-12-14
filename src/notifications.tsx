import { useEffect, useState } from 'react'
import { Bell } from 'lucide-react'
import { demo, supabase, type Snapshot } from './api'
import { dateAt, days } from '../supabase/functions/_shared/domain.ts'
import { defaultSchedule, nextPlanningWeek, noticeLabels, noticeMessage, notices, slots, type Notice, type Schedule, type Slot } from '../supabase/functions/_shared/schedule.ts'
import { previewIsAdmin } from './households-preview'
import { isPreview, previewViewer, scheduleKey } from './runtime'

type Config = {schedule:Schedule;kinds:Notice[];endpoints:string[]}
const key=scheduleKey
const defaults=():Config=>({schedule:defaultSchedule,kinds:[...notices],endpoints:[]})
export function canPlan(start:string) {
  const next=nextPlanningWeek()
  return start>=dateAt(next,-7).toISOString().slice(0,10)&&start<=dateAt(next,721).toISOString().slice(0,10)
}
async function configure(input:Record<string,unknown>={}):Promise<Config> {
  if(!supabase) {
    if(isPreview&&input.config!==undefined&&!previewIsAdmin()) throw new Error('Bara administratören kan ändra hushållets schema.')
    const personalKey=isPreview?key+'-notices-'+(previewViewer()?.id??'you'):key
    const saved=JSON.parse(localStorage.getItem(key)??'null') as Config|null
    const personal=JSON.parse(localStorage.getItem(personalKey)??'null') as Config|null
    const config={
      schedule:(input.config as Schedule|undefined)??saved?.schedule??defaultSchedule,
      kinds:(input.kinds as Notice[]|undefined)??personal?.kinds??(!previewViewer()?saved?.kinds:undefined)??[...notices],endpoints:[],
    }
    if(!isPreview||input.config!==undefined) localStorage.setItem(key,JSON.stringify(config))
    if(isPreview&&input.kinds!==undefined) localStorage.setItem(personalKey,JSON.stringify({kinds:config.kinds}))
    return config
  }
  const {data,error}=await supabase.rpc('mat_notification_settings',input)
  if(error) throw new Error(error.message)
  return data as Config
}
async function pushCall(mode:string,endpoint?:string) {
  const result=await supabase?.functions.invoke('generate',{body:{mode,endpoint}})
  if(result?.error) throw new Error('Notisen kunde inte skickas. Kontrollera enheten eller försök igen om en minut.')
  return result?.data
}
const registration=()=>navigator.serviceWorker?.getRegistration(location.href)
export async function disconnectPush() {
  const subscription=await (await registration())?.pushManager?.getSubscription()
  if(!subscription) return
  try {await configure({remove_endpoint:subscription.endpoint})}
  finally {await subscription.unsubscribe()}
}
export async function dispatchReady() {
  try {await pushCall('ready')} catch { /* Cron can still handle an unclaimed event. */ }
}

export function Notifications({state,notice,onWeek}:{state:Snapshot;notice:(value:string)=>void;onWeek:(week:string)=>void}) {
  const [config,setConfig]=useState<Config>(defaults)
  const [scheduleChanged,setScheduleChanged]=useState(false)
  const [endpoint,setEndpoint]=useState('')
  const [working,setWorking]=useState(false)
  const [simulation,setSimulation]=useState<{title:string;body:string;recipients:string[]}>()
  const supported='serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window
  useEffect(()=>{
    let active=true
    void configure().then(value=>{if(active)setConfig(value)}).catch(()=>undefined)
    if(supported) void registration().then(async reg=>{
      const sub=await reg?.pushManager.getSubscription()
      if(active)setEndpoint(sub?.endpoint??'')
    }).catch(()=>undefined)
    return ()=>{active=false}
  },[state.me,supported])
  const enabled=!!endpoint&&config.endpoints.includes(endpoint)
  async function changePush() {
    if(enabled) {
      await disconnectPush()
      setEndpoint('')
      setConfig(await configure())
      return
    }
    if(await Notification.requestPermission()!=='granted') throw new Error('Tillåt notiser i webbläsarens inställningar.')
    const sw=await registration()
    if(!sw?.active) throw new Error('Ladda om den installerade appen och försök igen.')
    const {publicKey}=await pushCall('config')??{}
    if(!publicKey) throw new Error('Pushnotiser är ännu inte konfigurerade på servern.')
    const before=await sw.pushManager.getSubscription()
    const subscription=before??await sw.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:publicKey})
    setConfig(await configure({device:subscription.toJSON()}))
    setEndpoint(subscription.endpoint)
  }
  async function perform(task:()=>Promise<void>) {
    setWorking(true)
    try {await task()} catch(error) {notice(error instanceof Error?error.message:'Inställningen kunde inte sparas.')}
    finally {setWorking(false)}
  }
  function patch<K extends keyof Schedule>(kind:K,value:Schedule[K]) {
    setScheduleChanged(true)
    setConfig(previous=>({...previous,schedule:{...previous.schedule,[kind]:value}}))
  }
  function simulate(kind:Notice) {
    const ready=state.status==='ready'
    const remaining=state.items.filter(item=>!item.deleted&&!item.checked&&!item.home).length
    const slot=kind==='ready'?config.schedule.ready:kind==='generate'||config.schedule[kind].enabled
    const eligible = slot&&config.kinds.includes(kind)&&state.status!=='paused'&&(
      kind==='ready'?ready&&state.members.every(m=>m.done):
        ready?kind==='shopping'&&remaining>0:state.status==='open')
    const recipients=eligible?state.members.filter(member=>ready||!member.done).map(member=>member.name):[]
    setSimulation({...noticeMessage(kind,remaining,ready),recipients})
  }
  const labels:Record<Slot,string>={generate:'Utskick om nya matförslag',tuesday:noticeLabels.tuesday,wednesday:noticeLabels.wednesday,shopping:noticeLabels.shopping}
  return <section id="notifications-panel" className="settings-card panel">
    <h2><Bell size={23}/> Notiser och planering</h2>
    <p>Matförslag skapas manuellt. Tiderna för notiser följer svensk tid. Notiser väljs per person och aktiveras på varje enhet.</p>
    {!state.admin&&<dl>{slots.map(kind=>{
      const slot=config.schedule[kind]
      return <div key={kind} className="shared-planning-row"><dt>{labels[kind]}</dt><dd>{(kind==='generate'||slot.enabled)?days[slot.day]+' '+slot.time:'Av'}</dd></div>
    })}<div className="shared-planning-row"><dt>Notis när matsedeln blir färdig</dt><dd>{config.schedule.ready?'På':'Av'}</dd></div></dl>}
    <form onSubmit={event=>{event.preventDefault();void perform(async()=>{setConfig(await configure({...state.admin&&scheduleChanged?{config:config.schedule}:{},kinds:config.kinds}));setScheduleChanged(false);notice('Planering och notisval sparades.')})}}>
      {state.admin&&slots.map(kind=>{
        const slot=config.schedule[kind]
        return <fieldset key={kind}><legend>{labels[kind]}</legend>
          {kind!=='generate'&&<label className="check-label"><input type="checkbox" checked={slot.enabled} onChange={e=>patch(kind,{...slot,enabled:e.target.checked})}/> Aktiverad</label>}
          <div className="fields-grid"><label>Dag<select value={slot.day} onChange={e=>patch(kind,{...slot,day:+e.target.value})}>{days.map((day,index)=><option key={day} value={index}>{day}</option>)}</select></label>
          <label>Tid<input type="time" required value={slot.time} onChange={e=>patch(kind,{...slot,time:e.target.value})}/></label></div>
        </fieldset>
      })}
      {state.admin&&<label className="check-label"><input type="checkbox" checked={config.schedule.ready} onChange={e=>patch('ready',e.target.checked)}/> Skicka när matsedeln blir färdig</label>}
      <fieldset><legend>Mina notiser</legend>{notices.map(kind=><label key={kind} className="check-label"><input type="checkbox" checked={config.kinds.includes(kind)}
        onChange={e=>setConfig(previous=>({...previous,kinds:e.target.checked?[...previous.kinds,kind]:previous.kinds.filter(value=>value!==kind)}))}/>{noticeLabels[kind]}</label>)}</fieldset>
      <div className="settings-actions"><button className="primary" disabled={working}>{state.admin?'Spara planering och notisval':'Spara mina notiser'}</button>
        <button className="secondary" type="button" disabled={working} onClick={()=>void perform(async()=>{setConfig(await configure({...state.admin?{config:defaultSchedule}:{},kinds:[...notices]}));setScheduleChanged(false);notice('Standardtider och notisval återställdes.')})}>Återställ standard</button></div>
    </form>
    {!demo&&<div className="settings-actions">
      <button className="secondary" disabled={working||!supported} onClick={()=>void perform(changePush)}>{enabled?'Avaktivera push på enheten':'Aktivera push på enheten'}</button>
      <button className="secondary" disabled={working||!enabled} onClick={()=>void perform(async()=>{await pushCall('test',endpoint);notice('Testnotis skickad.')})}>Skicka testnotis</button>
    </div>}
    {!demo&&!supported&&<p>På iPhone behöver appen först läggas till på hemskärmen och öppnas därifrån.</p>}
    {isPreview&&<><h3>Simulera notiser</h3><p>Använder testdata från veckan som visas. Inga pushmeddelanden skickas.</p>
      <div className="settings-actions">{notices.map(kind=><button key={kind} className="secondary" onClick={()=>simulate(kind)}>{noticeLabels[kind]}</button>)}
        <button className="secondary" onClick={()=>onWeek(nextPlanningWeek())}>Visa nästa planeringsvecka</button>
      </div>
      {simulation&&<div className="pause-note" role="status"><div><strong>{simulation.title}</strong><p>{simulation.body}</p><p>{simulation.recipients.length?'Mottagare: '+simulation.recipients.join(', '):'Inget utskick för den här veckan.'}</p></div></div>}
    </>}
  </section>
}
