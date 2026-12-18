import { receptApiAttribution, receptApiHome } from '../supabase/functions/_shared/receptapi-source.ts'
import { categoryLabels, frequencies, type MealPreferences } from '../supabase/functions/_shared/catalog/meal-preferences.ts'
import React, { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowRight, Bell, RefreshCw, CalendarDays, Coins, Check, ChevronDown, ChevronLeft, ChevronRight, CircleCheck, Clock3, Copy, CookingPot, History, House, Leaf, LoaderCircle, Plus, Settings as Gear, Settings2, ShoppingBasket, UsersRound, Utensils, X } from 'lucide-react'
import { command, dinnerHistory, demo, generate, snapshot, supabase, type CommandResult, type HistoryDinner, type Snapshot } from './api'
import { dateAt, days, groups, isoWeek, mondayOf, scale, units, type Item, type Proposal, type Settings } from '../supabase/functions/_shared/domain.ts'
import { mealEstimate, priceIsStale, recipeCost } from '../supabase/functions/_shared/pricing.ts'
import { FoodPhoto } from './food-photo'
import { listsokList, storeList } from './store-export'
import { nextRecipeExpiry, retainSnapshot, shoppingUsesExternalRecipes } from './recipe-retention'
import { calendarWeek, canPlan, nextPlanningWeek } from '../supabase/functions/_shared/schedule.ts'
import { Notifications, disconnectPush, dispatchReady } from './notifications'
import { planningCatalog, RecipeSelectionError, type SelectionShortage } from '../supabase/functions/_shared/catalog/planner.ts'
import { allergenReview, sources } from '../supabase/functions/_shared/catalog/catalog.ts'
import { acceptPreviewInvite, dropPreviewViewer, previewHome, previewHouseholdInactive, previewInvitation, type InvitationDetails, type SystemOverview } from './households-preview'
import { isPreview, isStaging, storagePrefix } from './runtime'
import './style.css'

type View = 'week'|'shop'|'history'|'settings'
const nav = [{id:'week',label:'Veckan',icon:CalendarDays},{id:'shop',label:'Handla',icon:ShoppingBasket},{id:'history',label:'Historik',icon:History},{id:'settings',label:'Mer',icon:Gear}] as const
const fmt = new Intl.NumberFormat('sv-SE',{maximumFractionDigits:2})
const dateFmt = new Intl.DateTimeFormat('sv-SE',{day:'numeric',month:'short',timeZone:'Europe/Stockholm'})
const money = (p:number) => fmt.format(isPreview?Math.round(p):p)+' kr'
function route(value:string):View {
  if(value==='shop'||value==='history'||value==='settings') return value
  return 'week'
}
const parseInput = (text:string) => text.split(/[,\n]+/).map(x=>x.trim()).filter(Boolean)
const lower = (s:string) => s.charAt(0).toLowerCase()+s.slice(1)
const themeModes = ['system','light','dark'] as const
type Theme = typeof themeModes[number]
const stagingPasswordLink = isStaging && ['invite','recovery'].includes(new URLSearchParams(location.hash.slice(1)).get('type')??'')
const legacyOnboarding=import.meta.env.DEV&&import.meta.env.VITE_OPEN_SIGNUP==='true'
const invitationCode=(value:string)=>value.trim().match(/(?:^|[#&]invite=)([a-f0-9]{48})(?:&|$)/i)?.[1]?.toLowerCase()
const inviteKey = storagePrefix + '-invite'
const themeKey = storagePrefix + '-theme'

function BrandMark() {
  return <span className="brand-icon brand-symbol" aria-hidden="true"/>
}
function Brand() {
  return <div className="brand"><BrandMark/><span><strong>Matvalet</strong><small>Planera, laga och handla tillsammans</small></span></div>
}
function Modal({title,children,close,recipe=false,showClose=true}: {title:string;children:ReactNode;close:()=>void;recipe?:boolean;showClose?:boolean}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    const dialog=ref.current
    dialog?.showModal()
    return ()=>{ dialog?.close() }
  },[])
  return <dialog className={recipe?'recipe-dialog':undefined} aria-label={title} ref={ref} onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.target===e.currentTarget) close()}}>
    <div className="dialog-content">{showClose&&<div className={recipe?'recipe-close-bar':undefined}><button className="icon-btn dialog-close" aria-label="Stäng" onClick={close}><X size={21}/></button></div>}{children}</div>
  </dialog>
}
function ShortageMessage({shortage,hasPrevious,hasMenu}: {shortage:SelectionShortage;hasPrevious:boolean;hasMenu:boolean}) {
  const {cause}=shortage
  return <>
    <p>{shortage.available===0?'Inga recept matchar dina nuvarande inställningar.':'Det finns recept som passar, men de räcker inte till alla förslag.'}</p>
    <p>{cause.kind==='price'
      ?'Du har angett ett maxpris på '+money(cause.limit)+' per portion. Prova att höja prisgränsen för att få fler receptförslag.'
      :cause.kind==='time'
        ?'Du har angett högst '+fmt.format(cause.limit)+' minuter. Prova att ge recepten lite längre tillagningstid.'
        :cause.kind==='history'
          ?'Flera rätter som passar har redan funnits på matsedeln. Utbudet av nya rätter räcker inte den här gången.'
          :cause.kind==='frequency'
            ?'Hushållets matpreferenser begränsar vilka dagar som kan få vissa rätter. Förslagen räcker inte när närliggande matsedlar och gränser räknas in.'
            :'Receptkatalogen har för få olika rätter som passar den här planeringen.'}</p>
    {hasPrevious&&<p>{hasMenu?'Din tidigare matsedel finns kvar.':'Dina tidigare matförslag finns kvar.'}</p>}
  </>
}
function Auth({signedIn,reload}: {signedIn:boolean;reload:()=>Promise<void>}) {
  const invitation = invitationCode(location.hash)?location.hash:sessionStorage.getItem(inviteKey)??''
  const [mode,setMode]=useState(invitation?'join':'create')
  const [details,setDetails]=useState<{code:string;invite:InvitationDetails}>()
  const [email,setEmail]=useState('')
  const [name,setName]=useState('')
  const [family,setFamily]=useState('')
  const [token,setToken]=useState(invitation)
  const [message,setMessage]=useState('')
  const [busy,setBusy]=useState(false)
  const [password,setPassword]=useState('')
  const [register,setRegister]=useState(false)
  const [newInviteAccount,setNewInviteAccount]=useState(true)
  const [confirmation,setConfirmation]=useState('')
  const [initialPassword,setInitialPassword]=useState(stagingPasswordLink)
  const code=invitationCode(token)
  const verified=details?.code===code?details?.invite:undefined
  const registeringInvite=!signedIn&&!legacyOnboarding&&Boolean(code)&&newInviteAccount
  useEffect(()=>{
    if(legacyOnboarding||!code||!supabase) return
    let current=true
    const lookup=signedIn?command('inspectHouseholdInvite',{token:code}).then(result=>result.invitation):
      supabase.functions.invoke<InvitationDetails>('invitation',{body:{action:'inspect',code}}).then(({data,error})=>{
        if(error) throw new Error('Inbjudan kunde inte öppnas. Kontrollera länken eller be om en ny.')
        return data
      })
    void lookup.then(invite=>{
      if(current&&invite) setDetails({code,invite})
    }).catch(error=>{if(current)setMessage(error instanceof Error?error.message:'Inbjudan kunde inte läsas.')})
    return ()=>{current=false}
  },[signedIn,code])
  async function submit(e:FormEvent) {
    e.preventDefault(); setBusy(true);setMessage('')
    try {
      if (initialPassword && signedIn && supabase) {
        const {error}=await supabase.auth.updateUser({password})
        if(error) throw new Error('Lösenordet kunde inte sparas. Kontrollera lösenordet och försök igen.')
        setInitialPassword(false);setPassword('');setMessage('Lösenordet är sparat.')
      } else if (!signedIn && supabase) {
        if(invitation) sessionStorage.setItem(inviteKey,invitation)
        if(registeringInvite) {
          if(!verified || password!==confirmation) throw new Error('Kontrollera att lösenorden är likadana.')
          const {error}=await supabase.functions.invoke('invitation',{body:{action:'register',code,name,family,password}})
          if(error) throw new Error('Kontot kunde inte skapas. Försök logga in om du redan har ett konto eller om anslutningen bröts.')
        }
        const result = register
          ? await supabase.auth.signUp({email,password,options:{emailRedirectTo:new URL('./',location.href).href}})
          : await supabase.auth.signInWithPassword({email:verified?.email??email,password})
        if(result.error) throw new Error(register?'Kontot kunde inte skapas. Kontrollera e-post och lösenord.':'Inloggningen misslyckades. Kontrollera e-post och lösenord.')
        if(registeringInvite) {
          sessionStorage.removeItem(inviteKey)
          history.replaceState(null,'',location.pathname+location.search)
        }
        if(!result.data.session) setMessage('Öppna bekräftelselänken i din e-post och logga sedan in här.')
      } else {
        if((!legacyOnboarding||mode==='join')&&!code) throw new Error('Ange en giltig inbjudningskod eller länk.')
        if(!legacyOnboarding&&!verified) throw new Error('Kontrollera inbjudan först.')
        await command(legacyOnboarding?mode:'acceptHouseholdInvite',{name,family,token:code})
        sessionStorage.removeItem(inviteKey)
        history.replaceState(null,'',location.pathname+location.search)
        await reload()
      }
    } catch (error) {setMessage(error instanceof Error?error.message:'Det gick inte att fortsätta.')}
    finally {setBusy(false)}
  }
  if(initialPassword&&signedIn) return <div className="auth-page"><main className="auth-card">
    <h1>Välj lösenord för Matvalet Staging</h1>
    <form onSubmit={submit}><label>Nytt lösenord<input required minLength={8} type="password" autoComplete="new-password" value={password} onChange={event=>setPassword(event.target.value)}/></label>
      {message&&<p role="status">{message}</p>}<button className="primary" disabled={busy}>Spara lösenord</button>
    </form>
  </main></div>
  return <div className="auth-page"><div className="auth-identity"><BrandMark/><span>Matvalet</span><p>Planera, laga och handla tillsammans</p></div><main className="auth-card">
    <span className="eyebrow"><Utensils size={15}/> Matvalet</span>
    <h1>{signedIn?'Hitta din familj':register||registeringInvite?'Skapa konto':'Välkommen till bords'}</h1>
    <p>{signedIn?(legacyOnboarding?'Skapa en familjegrupp eller använd din inbjudan.':'Använd den personliga inbjudan du har fått.'):registeringInvite?'Välj ett lösenord för ditt personliga konto.':'Logga in för att planera veckans middagar tillsammans.'}</p>
    {signedIn && legacyOnboarding && <div className="segmented"><button type="button" className={mode==='create'?'active':''} onClick={()=>setMode('create')}>{legacyOnboarding?'Skapa familj':'Starta eget hushåll'}</button><button type="button" className={mode==='join'?'active':''} onClick={()=>setMode('join')}>Gå med</button></div>}
    <form onSubmit={submit}>
      {!signedIn ? <>
        {registeringInvite&&verified?<InvitationFields invite={verified} name={name} setName={setName} family={family} setFamily={setFamily}/>:
          <label>E-post<input required type="email" autoComplete="email" readOnly={Boolean(verified)} value={verified?.email??email} onChange={e=>setEmail(e.target.value)}/></label>}
        <label>Lösenord<input required minLength={8} type="password" autoComplete={register||registeringInvite?'new-password':'current-password'} value={password} onChange={e=>setPassword(e.target.value)}/></label>
        {registeringInvite&&<label>Bekräfta lösenord<input required minLength={8} type="password" autoComplete="new-password" value={confirmation} onChange={e=>setConfirmation(e.target.value)}/></label>}
      </>
        : legacyOnboarding?<><label>Visningsnamn<input required maxLength={40} value={name} onChange={e=>setName(e.target.value)}/></label>
        {mode==='create'?<label>Familjenamn<input required maxLength={50} value={family} onChange={e=>setFamily(e.target.value)}/></label>:
        <label>Inbjudningskod eller länk<input required value={token} onChange={e=>setToken(e.target.value)}/></label>}</>
        : verified?<InvitationFields invite={verified} name={name} setName={setName} family={family} setFamily={setFamily}/>:
        <label>Inbjudningskod eller länk<input required value={token} onChange={e=>{setMessage('');setDetails(undefined);setToken(e.target.value)}}/></label>}
      {message && <p role="status">{message}</p>}
      <button className="primary" disabled={busy||((signedIn||Boolean(code))&&!legacyOnboarding&&!verified)}>{signedIn?legacyOnboarding?'Fortsätt':verified?.kind==='household'?'Skapa hushåll':'Anslut till hushållet':register||registeringInvite?'Skapa konto':'Logga in'} <ArrowRight size={17}/></button>
    </form>
    {!signedIn&&code&&!legacyOnboarding&&<button type="button" className="text-button" onClick={()=>{setNewInviteAccount(!newInviteAccount);setMessage('');setPassword('');setConfirmation('')}}>{newInviteAccount?'Jag har redan ett konto':'Jag behöver ett konto'}</button>}
    {isStaging&&signedIn&&<button type="button" className="secondary" disabled={busy} onClick={()=>{setMessage('');setInitialPassword(true)}}>Välj lösenord</button>}
    {!signedIn && legacyOnboarding && <button className="text-button" onClick={()=>{setRegister(!register);setMessage('')}}>{register?'Tillbaka till inloggning':'Ny här? Skapa ett konto'}</button>}
    {signedIn && <button className="text-button" onClick={()=>void disconnectPush().finally(()=>supabase?.auth.signOut())}>Logga ut</button>}
  </main></div>
}

function RecipePhoto({recipe}: {recipe:Proposal['recipe']}) {
  if(isPreview&&recipe.catalogId&&planningCatalog.find(entry=>entry.id===recipe.catalogId&&entry.version===recipe.catalogVersion)?.image==='none') return null
  return <FoodPhoto recipe={recipe}/>
}
function RecipeMeta({recipe, portions=recipe.portions}: {recipe:Proposal['recipe'];portions?:number}) {
  return <div className="meta recipe-meta"><span><Clock3 size={15}/> {recipe.minutes} min</span><span><UsersRound size={15}/> {portions} port.</span><span><Coins size={15}/> ca {money(recipeCost(recipe,portions)/portions)} per portion</span></div>
}
function WeekNavigation({state,onWeek}: {state:Snapshot;onWeek:(start?:string)=>void}) {
  const relative=(days:number)=>dateAt(state.start,days).toISOString().slice(0,10)
  const upcoming=state.start>state.currentStart
  const limit=dateAt(state.currentStart,14).toISOString().slice(0,10)
  return <section className="week-controls compact-week" aria-label="Veckonavigering">
    <button className="secondary" aria-label="Föregående vecka" disabled={!upcoming} onClick={()=>onWeek(relative(-7))}><ChevronLeft size={17}/></button>
    <div>{upcoming?<button className="text-button" aria-label="Till aktuell vecka" onClick={()=>onWeek()}>Vecka {isoWeek(state.start).week}</button>:<span>Vecka {isoWeek(state.start).week}</span>}</div>
    <button className="secondary" aria-label="Nästa vecka" disabled={state.start>=limit} onClick={()=>onWeek(relative(7))}><ChevronRight size={17}/></button>
  </section>
}

function readWeekParameter() {
  const date=new URLSearchParams(location.search).get('week')
  if(!date||!/^\d{4}-\d{2}-\d{2}$/.test(date)) return undefined
  try {return mondayOf(date)===date&&date>=calendarWeek()?date:undefined} catch {return undefined}
}
function Empty({icon, title, description,children}: {icon:ReactNode;title:string;description:string;children?:ReactNode}) {
  return <section className="empty panel"><div className="empty-icon">{icon}</div><h2>{title}</h2><p>{description}</p>{children}</section>
}
type Run = (action:string,data?:Record<string,unknown>)=>Promise<false|CommandResult>
type OpenRecipe = (p:Proposal,portions?:number)=>void

function PriceNote({proposals}: {proposals:Proposal[]}) {
  const sources=proposals.flatMap(p=>p.recipe.pricing?[p.recipe.pricing]:[])
  const date=sources.flatMap(price=>price.updated?[price.updated]:[]).sort()[0]
  const checked=sources.flatMap(price=>price.confirmed?[price.confirmed]:[]).sort()[0]
  const areas=new Set(sources.flatMap(price=>price.areas??[]))
  if(!sources.length) return null
  return <p className="source-note price-source">Uppskattad kostnad för mängden som används. Hela förpackningar kan kosta mer.
    {date&&<span>{demo?'Simulerade priser':<a href="https://primat.nu/" target="_blank" rel="noreferrer">Prisdata från Primat</a>}
      {areas.has('local')&&' · Örnsköldsvik med omnejd'}{areas.has('national')&&' · Nationella priser'} · Äldsta hämtning {dateFmt.format(new Date(date))}
      {checked&&<> · Äldsta kända prisbekräftelse {dateFmt.format(new Date(checked))}</>}
      {(priceIsStale(checked??date))&&' · Äldre prisunderlag'}
      {!checked||sources.some(price=>price.unknownConfirmation)?' · Bekräftelsedatum saknas för delar av underlaget':''}
    </span>}
    {isPreview?<span>Intern prisbok.</span>:sources.some(price=>price.fallback)&&<span>Reservpriser ingår.</span>}
  </p>
}
function VoteView({state,busy,run,onMenu,onRecipe,onGenerate,onWeek}: {state:Snapshot;busy:boolean;run:Run;onMenu:()=>void;onRecipe:OpenRecipe;onGenerate:()=>void;onWeek:(start?:string)=>void}) {
  const votingDays=state.activeDays??[...new Set(state.proposals.map(p=>p.day))].sort((a,b)=>a-b)
  const firstDay=Math.max(0,votingDays.findIndex(d=>!state.votes[d]))
  const [step,setStep]=useState(firstDay)
  const [confirming,setConfirming]=useState(false)
  const [closing,setClosing]=useState(false)
  const currentStep=Math.min(step,Math.max(0,votingDays.length-1))
  const day=votingDays[currentStep]
  const done=state.members.find(m=>m.id===state.me)?.done
  const completed=votingDays.filter(d=>state.votes[d]).length
  const all=completed===votingDays.length
  const preferred=state.votes[day]
  const canConfirm=all&&votingDays.length>0&&!done
  const canClose=state.status==='open'&&state.admin&&state.members.length===2&&all&&votingDays.length>0&&state.members.some(m=>m.id!==state.me&&!m.done)
  const waitingForMember=done&&canClose
  const externalSources=[...new Map(state.proposals.flatMap(({recipe})=>recipe.external?[[recipe.external.source.url,recipe.external.source.name] as const]:[]))]
  const reserve=state.source==='reserve'&&!state.proposals.some(p=>p.recipe.externalUnavailable)
  return <section className="week-content">
    {state.status==='paused' ? <Empty icon={<CalendarDays/>} title="Planeringsuppehåll" description="Veckan har inga aktiva middagsdagar och kostnaden är 0 kr. Planeringen återupptas efter uppehållet."/>
    : state.status==='generating' ? <Empty icon={<LoaderCircle className="spin"/>} title="Förbereder veckans förslag" description="Det kan ta upp till en minut. Förslagen visas här när de är klara."/>
    : state.status==='closed' ? <Empty icon={<CalendarDays/>} title="Röstningen är stängd" description="Ni kan planera nästa och nästnästa kalendervecka."><button className="primary" onClick={()=>onWeek(nextPlanningWeek())}>Visa nästa vecka</button></Empty>
    : state.status==='waiting' ? <Empty icon={<CookingPot/>} title="Väntar på matförslag"
      description={state.error??'Båda medlemmarna kan skapa veckans matförslag.'}>
      {(state.canGenerate??(state.canPlan??canPlan(state.start)))&&<button className="primary" disabled={busy} onClick={onGenerate}>{isPreview&&state.proposals.length?'Komplettera matförslag':'Generera matförslag'} <ArrowRight size={17}/></button>}
    </Empty>
    : <>
      {done&&<div className="vote-saved"><h2>{waitingForMember?'Dina val är bekräftade':'Dina val är sparade'}</h2>
        {waitingForMember?<p>Inväntar den andra familjemedlemmens val.</p>:<span> · Du kan ändra dem tills matsedeln fastställs.</span>}
        {demo&&state.admin&&(!isPreview||previewHome()?.guest?.id==='guest')&&<button className="text-button" disabled={busy} onClick={async()=>{if(await run('demoGuest')) onMenu()}}>Prova familjemedlemmens röst</button>}
      </div>}
      <div className="step-grid" aria-label="Veckodagar">
        {days.slice(0,4).map((name,d)=>{
          const index=votingDays.indexOf(d)
          return <button type="button" key={name} disabled={index<0}
            aria-label={name} aria-current={d===day?'step':undefined}
            className={'step '+(d===day?'current':'')} onClick={()=>setStep(index)}>
            <span className="step-label">{state.votes[d]&&<Check size={12}/>}<span>{name.slice(0,3)}</span></span>
          </button>
        })}
      </div>
      <section className="daily" id="vote-day">
        <h2 className="visually-hidden">{days[day]}</h2>
        <div className="recipe-list voting-recipes">{state.proposals.filter(p=>p.day===day).map(p=>{
          const selected=p.id===preferred
          return <article className={'recipe-card '+(selected?'selected':'')} key={p.id}>
            <button type="button" className="recipe-choice" aria-pressed={selected} aria-label={'Välj '+p.recipe.name} disabled={busy||p.recipe.externalUnavailable} onClick={()=>void run('vote',{day,proposal:p.id})}>
              {!p.recipe.externalUnavailable&&<RecipePhoto recipe={p.recipe}/>}
              <div className="recipe-copy"><h3>{p.recipe.name}</h3><div className="vote-meta">{p.recipe.externalUnavailable?<span>Receptet är inte längre tillgängligt</span>:<><span><Clock3 size={14}/> {p.recipe.minutes} min</span><span>ca {money(recipeCost(p.recipe,p.recipe.portions)/p.recipe.portions)}/port</span></>}</div>
              {selected&&<span className="choice-pill is-selected"><Check size={16}/> Vald</span>}</div>
            </button>
            <div className="proposal-actions">
              <button className="recipe-link" disabled={p.recipe.externalUnavailable} aria-label={'Visa recept för '+p.recipe.name} onClick={()=>onRecipe(p)}>Visa recept <ChevronRight size={15}/></button>
            </div>
          </article>
        })}</div>
      </section>
      <section className="vote-progress" aria-label="Röstningsförlopp">
        <div className="progress-top"><strong>{completed} av {votingDays.length} dagar valda</strong></div>
        <progress value={completed} max={votingDays.length} aria-label="Valda matdagar"/>
      </section>
      <div className="vote-actions">
        {waitingForMember ? <>
          <button className="secondary" disabled={busy} onClick={()=>setConfirming(true)}>Granska mina val</button>
          <button className="primary" disabled={busy} onClick={()=>setClosing(true)}>Fastställ veckomeny</button>
        </> : <>
          <button className="secondary" disabled={currentStep===0||busy} onClick={()=>setStep(currentStep-1)}><ChevronLeft size={17}/> Föregående</button>
          {canConfirm
            ? <button className="primary" disabled={busy} onClick={()=>setConfirming(true)}>Bekräfta val <Check size={18}/></button>
            : currentStep<votingDays.length-1&&!done&&<button className="primary" disabled={!preferred||busy} onClick={()=>setStep(currentStep+1)}>Nästa dag <ArrowRight size={18}/></button>}
        </>}
      </div>
    </>}
    {state.proposals.length>0&&<div className="vote-info">
      {externalSources.length>0&&<div className="vote-credit"><ReceptApiCredit/></div>}
      <details>
      <summary>Pris- och receptinformation{reserve&&' · Reservrecept'}</summary>
      {externalSources.length>0&&<div className="vote-sources">
        {externalSources.map(([url,name])=><a key={url} href={url} target="_blank" rel="noreferrer">Originalkälla: {name}</a>)}
      </div>}
      {reserve&&<p>Reservrecept från Matvalets receptsamling.</p>}
      {state.source==='catalog'&&<p>Recept från Matvalets interna receptsamling.</p>}
      {state.proposals.some(p=>p.recipe.pricing)?<PriceNote proposals={state.proposals}/>:<p>Priset uppskattas för mängden som används. Hela förpackningar kan kosta mer.</p>}
      </details>
    </div>}
    {state.status==='open'&&state.error&&<div role="status"><p>{state.error}</p>
      {isPreview&&state.canGenerate&&state.proposals.length>0&&<button className="secondary" disabled={busy} onClick={onGenerate}>Komplettera matförslag</button>}</div>}
    {closing&&<Modal title="Fastställ veckomeny?" close={()=>setClosing(false)}>
      <h2>Fastställ veckomeny?</h2><p>Veckans matsedel fastställs utifrån dina val utan att invänta den andra familjemedlemmen. Handlingslistan skapas automatiskt.</p>
      <div className="dialog-actions"><button className="secondary" onClick={()=>setClosing(false)}>Avbryt</button>
        <button className="primary" disabled={busy||!canClose} onClick={async()=>{if(await run('close',{confirmed:true})){setClosing(false);onMenu()}}}>Fastställ veckomeny</button></div>
    </Modal>}
    {confirming&&(canConfirm||canClose)&&<Modal title={done?'Granska mina val':'Bekräfta dina val'} close={()=>setConfirming(false)}><h2>{done?'Granska mina val':'Bekräfta dina val'}</h2><p>{done?'Dina val är bekräftade.':state.members.length===1?'Matsedeln fastställs direkt när du bekräftar.':'Dina val låses när båda har bekräftat.'}</p>
      <ul className="summary-list">{votingDays.map(d=><li key={d}><strong>{days[d]}</strong> {state.proposals.find(p=>p.id===state.votes[d])?.recipe.name}</li>)}</ul>
      <div className="dialog-actions">
        <button className="secondary" onClick={()=>setConfirming(false)}>Tillbaka</button>
        {canClose&&!done&&<button className="secondary" disabled={busy} onClick={()=>{setConfirming(false);setClosing(true)}}>Fastställ veckomeny</button>}
        {canConfirm&&<button className="primary" disabled={busy} onClick={async()=>{if(await run('confirm'))setConfirming(false)}}>Bekräfta <Check size={17}/></button>}
      </div>
    </Modal>}
  </section>
}

function MenuView({state,busy,run,onRecipe,onVote}: {state:Snapshot;busy:boolean;run:Run;onRecipe:OpenRecipe;onVote:()=>void}) {
  const [editing,setEditing]=useState<number>()
  const [replacement,setReplacement]=useState('')
  const dayProposals=state.proposals.filter(p=>p.day===editing&&!p.recipe.externalUnavailable)
  const currentProposal=state.meals.find(meal=>meal.day===editing)?.proposal
  const [custom,setCustom]=useState<Snapshot['meals'][number]>()
  const [customName,setCustomName]=useState('')
  const estimate=mealEstimate(state.meals,state.proposals)
  const today=new Intl.DateTimeFormat('sv-SE',{dateStyle:'short',timeZone:'Europe/Stockholm'}).format(new Date())
  const ended=new Intl.DateTimeFormat('sv-SE',{dateStyle:'short',timeZone:'Europe/Stockholm'}).format(dateAt(state.start,6))<today
  return <>

    {!state.meals.length?<Empty icon={<CalendarDays/>} title={state.status==='paused'?'Planeringsuppehåll':'Matsedeln är inte klar än'} description={state.status==='paused'?'De överhoppade dagarna visas i veckans översikt.':'Matsedeln visas när familjens röstning är avslutad.'}><button className="primary" onClick={onVote}>Till röstningen <ArrowRight size={16}/></button></Empty>
      :<><h2 className="menu-heading">Matsedel</h2><div className="menu-total panel"><span><CalendarDays size={22}/> {estimate.known===estimate.count?'Veckans uppskattade kostnad':`Ofullständig delsumma · ${estimate.known} av ${estimate.count} middagar ingår`}</span><strong>{estimate.known?'ca '+money(estimate.total):'Okänt pris'}</strong></div>
      <div className="recipe-list">{state.meals.map(m=>{
        const p=state.proposals.find(p=>p.id===m.proposal)
        if(!p) return null
        const original=state.proposals.find(p=>p.id===m.original)
        const modified=!!original&&original.id!==p.id
        const isToday=new Intl.DateTimeFormat('sv-SE',{dateStyle:'short',timeZone:'Europe/Stockholm'}).format(dateAt(state.start,m.day))===today
        return <article className={'meal-card panel '+(isToday?'today':'')} key={m.day}>{!m.customName&&!p.recipe.externalUnavailable&&<RecipePhoto recipe={p.recipe}/>}<div className="recipe-copy">
          <div className="category">{days[m.day]} · {dateFmt.format(dateAt(state.start,m.day))}{isToday?' · Idag':''}</div>
          <h3>{m.customName??p.recipe.name}</h3>{m.customName?<p>Eget middagsval · Okänt pris</p>:p.recipe.externalUnavailable?<p>Receptet är inte längre tillgängligt</p>:<RecipeMeta recipe={p.recipe} portions={m.portions}/>}
          <p className="result-note">{modified?'Ändrad · Ursprungligt val: '+original.recipe.name+' · ':''}{m.reason}{m.decider?' · '+(state.members.find(v=>v.id===m.decider)?.name??'Familjemedlem'):''}</p>
          {state.results.length>0&&<details className="result-details"><summary>Visa röster</summary>{state.results.filter(v=>v.day===m.day).map(v=><div key={v.user}>{state.members.find(u=>u.id===v.user)?.name} · {state.proposals.find(pr=>pr.id===v.proposal)?.recipe.name}</div>)}</details>}
        </div><div className="meal-actions">{!m.customName&&<><button className="text-button" disabled={p.recipe.externalUnavailable} onClick={()=>onRecipe(p,m.portions)}>Visa recept <ChevronRight size={15}/></button>{!ended&&!state.archived&&!state.replanning&&<button className="text-button quiet" onClick={()=>{setReplacement(p.id);setEditing(m.day)}}>Byt rätt</button>}</>}
          {state.admin&&state.status==='ready'&&!ended&&!state.archived&&!state.replanning&&!state.pausedDays?.includes(m.day)&&
            <button className="text-button quiet" disabled={busy} onClick={()=>{setCustom(m);setCustomName(m.customName??'')}}>{m.customName?'Ändra eget val':'Eget middagsval'}</button>}
        </div></article>
      })}</div>{state.proposals.some(p=>p.recipe.external)?<p><ReceptApiCredit/></p>:state.source==='reserve'&&!state.proposals.some(p=>p.recipe.externalUnavailable)&&<div className="source-note"><Leaf size={17}/> Veckans matsedel kommer från reservrecepten i Matvalet.</div>}</>}
    {state.pausedDays?.length?<p className="pause-note">Överhoppade dagar: {state.pausedDays.map(d=>days[d]).join(', ')}</p>:null}
    <PriceNote proposals={state.proposals.filter(p=>state.meals.some(m=>!m.customName&&m.proposal===p.id))}/>
    {custom&&<Modal title="Eget middagsval" close={()=>setCustom(undefined)}>
      <h2>{custom.customName?'Ändra eget val':'Eget middagsval'} för {lower(days[custom.day])}</h2>
      <p>{custom.customName?'Det nya namnet visas för båda medlemmarna.':'Ingredienser för den här middagen räknas bort från handlingslistan. Det tidigare receptet kan inte återställas.'}</p>
      <label>Maträttsnamn (valfritt)<input maxLength={80} placeholder="Eget val" value={customName} onChange={e=>setCustomName(e.target.value)}/></label>
      <div className="dialog-actions"><button className="secondary" onClick={()=>setCustom(undefined)}>Avbryt</button>
        <button className="primary" disabled={busy} onClick={async()=>{if(await run('customDinner',{day:custom.day,name:customName,confirmed:true,expected:custom.proposal,expectedName:custom.customName??null}))setCustom(undefined)}}>Bekräfta eget val</button></div>
    </Modal>}
    {editing!==undefined&&<Modal title="Byt maträtt" close={()=>setEditing(undefined)}><h2>Byt rätt för {lower(days[editing])}</h2><p>Familjens matsedel och handlingslista uppdateras när du sparar. Kontrollera alltid receptets ingredienser och produktmärkning vid allergi.</p>
      <label>Maträtt<select value={replacement} onChange={e=>setReplacement(e.target.value)}>{dayProposals.map(p=><option key={p.id} value={p.id}>{p.recipe.name}</option>)}</select></label>
      <div className="dialog-actions"><button className="secondary" onClick={()=>setEditing(undefined)}>Avbryt</button><button className="primary" disabled={busy||currentProposal===replacement} onClick={async()=>{if(await run('replace',{day:editing,proposal:replacement,expected:currentProposal,confirmed:true})) setEditing(undefined)}}>Spara ändring</button></div>
    </Modal>}
  </>
}

function HistoryView() {
  const [dinners,setDinners]=useState<HistoryDinner[]>()
  const [error,setError]=useState('')
  useEffect(()=>{
    let active=true
    void dinnerHistory().then(rows=>{if(active)setDinners(rows)},problem=>{if(active)setError(problem.message)})
    return ()=>{active=false}
  },[])
  const weeks=new Map<string,HistoryDinner[]>()
  for(const meal of dinners??[]){const start=mondayOf(meal.date);weeks.set(start,[...(weeks.get(start)??[]),meal])}
  return <>
    <h1 className="view-heading">Historik</h1>
    {error?<p role="alert">{error}</p>:!dinners?<p role="status">Hämtar historik …</p>:!dinners.length?
      <Empty icon={<History/>} title="Inga tidigare middagar" description="Fastställda middagar visas här när veckan har passerat."/>:
      <div className="history-list">{[...weeks].map(([start,meals])=><details className="settings-card panel" key={start}>
        <summary>Vecka {isoWeek(start).week}, {isoWeek(start).year}</summary>
        <dl>{meals.map(meal=><div className="shared-planning-row" key={meal.date}><dt>{dateFmt.format(dateAt(meal.date,0))}</dt><dd>{meal.name}</dd></div>)}</dl>
      </details>)}</div>}
  </>
}

function ReceptApiCredit() {
  return <a href={receptApiHome} target="_blank" rel="noreferrer">{receptApiAttribution}</a>
}

function RecipeDialog({p,initial,state,busy,run,close}: {p:Proposal;initial:number;state:Snapshot;busy:boolean;run:Run;close:()=>void}) {
  const [portions,setPortions]=useState(initial)
  const [saving,setSaving]=useState(false)
  const winner=state.archived?undefined:state.meals.find(m=>!m.customName&&m.proposal===p.id)
  const entry=isPreview?planningCatalog.find(entry=>entry.id===p.recipe.catalogId&&entry.version===p.recipe.catalogVersion):undefined
  const allergens=entry?allergenReview(p.recipe.ingredients):undefined
  const weekOpen=dateAt(state.start,7).getTime()+12*3600000>Date.now()
  if(p.recipe.externalUnavailable||p.recipe.external&&Date.parse(p.recipe.external.expiresAt)<=Date.now()) {
    return <Modal title={p.recipe.name} close={close} recipe><h2>{p.recipe.name}</h2><p>Receptet är inte längre tillgängligt i Matvalet.</p></Modal>
  }
  return <Modal title={p.recipe.name} close={close} recipe>
    <div className="recipe-cover"><RecipePhoto recipe={p.recipe}/></div>
    <div className="favorite-row"><h2>{p.recipe.name}</h2></div><p>{p.recipe.description}</p>
    {p.recipe.external&&<p><ReceptApiCredit/> · Ursprunglig källa <a href={p.recipe.external.source.url} target="_blank" rel="noreferrer">{p.recipe.external.source.name}</a></p>}
    <RecipeMeta recipe={p.recipe} portions={portions}/>
    <p className="recipe-price">Receptkostnad · ca {money(recipeCost(p.recipe,portions))}</p>
    <label className="portion-control">Portioner<input type="number" min={1} max={30} value={portions} onChange={e=>setPortions(Math.max(1,Math.min(30,Number(e.target.value))))}/></label>
    <h3>Ingredienser</h3>
    <p className="allergy-note">{p.recipe.external?'Allergener är beräknade automatiskt och kan vara fel. Kontrollera alltid förpackningen.':'Recepten kan innehålla allergener. Kontrollera alltid ingredienser och produktmärkning.'}</p>
    <ul className="ingredients">{scale(p.recipe,portions).map((i,index)=><li key={index}><span>{i.name}</span><strong>{fmt.format(i.amount)} {i.unit}</strong></li>)}
      {p.recipe.external?.seasonings?.map(name=><li key={name}><span>{name}</span><strong>Ingen exakt mängd</strong></li>)}</ul>
    {winner&&weekOpen&&portions!==winner.portions&&<button className="secondary" disabled={busy} onClick={()=>setSaving(true)}>Spara {portions} portioner till matsedeln</button>}
    {saving&&<div className="inline-confirm"><p>Handlingslistan räknas om för hela familjen.</p><button className="primary" disabled={busy} onClick={async()=>{if(await run('portions',{day:p.day,proposal:p.id,expected:p.id,portions,confirmed:true})) setSaving(false)}}>Bekräfta</button><button className="text-button" onClick={()=>setSaving(false)}>Avbryt</button></div>}
    <h3>Gör så här</h3><ol className="cooking-steps">{p.recipe.steps.map((s,i)=><li key={i}>{s}</li>)}</ol>
    <details className="recipe-extra"><summary>Recept- och prisinformation</summary>
      <p>{p.recipe.price<=35?'Budgetvänlig':'Högre prisnivå'}{p.recipe.lunchbox!==null&&' · '+(p.recipe.lunchbox?'Passar som matlåda':'Ät helst nylagat')}</p>
      {entry&&<p>Källa {sources[entry.source].name} · {sources[entry.source].license} · version {entry.version}</p>}
      {allergens&&<p>Innehåller {allergens.contains.join(', ')||'inga markerade allergener'}. Kontrollera produktmärkning{allergens.verify.length?' för '+allergens.verify.join(', '):''}.</p>}
      {state.source==='reserve'&&!p.recipe.external&&<p>Reservrecept från receptsamlingen i Matvalet.</p>}
      {p.recipe.pricing?<PriceNote proposals={[p]}/>:<p>Kostnaden är uppskattad för mängden som används. Hela förpackningar kan kosta mer.</p>}
    </details>
    {winner&&<div className="ratings"><h3>Vad tyckte du?</h3>{[['avoid','Vill inte äta igen']].map(([value,label])=><button className="secondary" key={value} aria-pressed={state.ratings[p.recipe.name]===value} disabled={busy} onClick={()=>void run('rate',{proposal:p.id,label:state.ratings[p.recipe.name]===value?null:value})}>{label}</button>)}</div>}
  </Modal>
}

function ShopView({state,busy,run,onMenu,onWeek,notice}: {state:Snapshot;busy:boolean;run:Run;onMenu:()=>void;onWeek:(start?:string)=>void;notice:(msg:string)=>void}) {
  const [hide,setHide]=useState(false)
  const [exporting,setExporting]=useState(false)
  const [onlyRemaining,setOnlyRemaining]=useState(true)
  const [copyStatus,setCopyStatus]=useState('')
  const [adding,setAdding]=useState(false)
  const [editing,setEditing]=useState<Item>()
  const [amount,setAmount]=useState('1')
  const [name,setName]=useState('')
  const [unit,setUnit]=useState('st')
  const [group,setGroup]=useState(groups[7])
  const estimate=mealEstimate(state.meals,state.proposals)
  const items=state.items.filter(i=>!i.deleted)
  const usesReceptApi=shoppingUsesExternalRecipes(state)
  const currentItems=()=>retainSnapshot(state).items.filter(i=>!i.deleted)
  const visible=items.filter(i=>!hide||(!i.checked&&!i.home))
  const exportText=exporting?storeList(items,onlyRemaining):''
  const listsokText=exporting?listsokList(items,onlyRemaining):''
  async function copyStore(format:typeof storeList, success:string) {
    const text=format(currentItems(),onlyRemaining)
    if(!text) return
    try {
      await navigator.clipboard.writeText(text)
      setCopyStatus(success)
    } catch {
      setCopyStatus('Markera och kopiera texten i motsvarande fält.')
    }
  }
  async function copy() {
    const copyItems=currentItems()
    const text=groups.flatMap(g=>{
      const list=copyItems.filter(i=>i.group===g)
      return list.length?[g,...list.map(i=>(i.checked?'✓ ':i.home?'Hemma · ':'– ')+i.name+' '+fmt.format(i.amount)+' '+i.unit),'']:[]
    }).join('\n')
    try {await navigator.clipboard.writeText(text);notice('Handlingslistan kopierades.')} catch {notice('Det gick inte att kopiera från den här enheten.')}
  }
  return <>
    <div className="vote-title shop-title"><h1>Handlingslista</h1><WeekNavigation state={state} onWeek={onWeek}/></div>
    {state.status==='ready'&&<section className="shop-overview panel" aria-label="Veckans inköp">
      <div><ShoppingBasket size={20}/><span><strong>{items.length} varor</strong><small>{items.filter(i=>!i.checked&&!i.home).length} kvar att köpa</small></span></div>
      <div><Coins size={20}/><span><strong>{estimate.known?'ca '+money(estimate.total):'Okänt pris'}</strong><small>{estimate.known===estimate.count?'Beräknad receptkostnad':`Ofullständig delsumma · ${estimate.known} av ${estimate.count} middagar ingår`}</small></span></div>
    </section>}
    {state.status!=='ready'&&!items.length&&<Empty icon={<ShoppingBasket/>} title={state.status==='paused'?'Inga inköp planerade':'Handlingslistan väntar'} description="Du kan lägga till egna varor redan nu."><button className="secondary" onClick={onMenu}>Till matsedeln <ArrowRight size={16}/></button></Empty>}
    {usesReceptApi&&<p className="source-note"><ReceptApiCredit/></p>}
    <div className="shop-tools"><label className="check-label"><input type="checkbox" checked={hide} onChange={e=>setHide(e.target.checked)}/> Dölj klara varor</label><div><button className="secondary" onClick={()=>void copy()}><Copy size={17}/> Kopiera</button><button className="primary" onClick={()=>{setAmount('1');setName('');setUnit('st');setGroup(groups[7]);setAdding(true)}}><Plus size={19}/> Lägg till</button></div></div>
      {items.length>0&&<button className="secondary store-export-button" onClick={()=>{setCopyStatus('');setExporting(true)}}>Handla hos Willys eller Coop</button>}
      {visible.length===0&&(state.status==='ready'||items.length>0)&&<Empty icon={<CircleCheck/>} title="Inga varor att visa" description="Visa klara varor eller lägg till något på listan."/>}
      <div className="shop-list">{groups.map(g=>{
        const list=visible.filter(i=>i.group===g)
        if(!list.length) return null
        return <section className="panel shop-group" key={g}><h2>{g}</h2>{list.map(i=><div className={'shop-row '+(i.checked?'complete':i.home?'at-home':'')} key={i.key}>
          <label className="check-label"><input type="checkbox" aria-label={'Bocka av '+i.name} checked={!!i.checked} disabled={busy} onChange={e=>void run('item',{key:i.key,patch:{checked:e.target.checked,home:false,changed:false}})}/><span><span>{i.name}</span>{i.manual&&<small>Manuell vara</small>}{i.checked?<small>Köpt</small>:i.home&&<small>Finns hemma</small>}{i.changed&&<small>Ändrad mängd</small>}{i.purchasedAmount!==undefined&&(i.purchasedAmount!==i.amount||i.purchasedUnit!==i.unit)&&<small>Inköpt: {fmt.format(i.purchasedAmount)} {i.purchasedUnit}</small>}</span></label>
          <button className="secondary shop-home" aria-label={'Hemma: '+i.name} aria-pressed={!!i.home} disabled={busy}
            onClick={()=>void run('item',{key:i.key,patch:{home:!i.home,checked:false,changed:false}})}><House size={14} aria-hidden="true"/> Hemma</button>
          <button className="text-button shop-edit" aria-label={'Ändra '+i.name} onClick={()=>{setAmount(String(i.amount));setName(i.name);setUnit(i.unit);setGroup(i.group);setEditing(i)}}><span className="shop-amount">{fmt.format(i.amount)} {i.unit}</span><ChevronDown size={16} aria-hidden="true"/></button>
        </div>)}</section>
      })}</div>
    {exporting&&<Modal title="Exportera till butik" close={()=>setExporting(false)}>
      <h2>Exportera till butik</h2>
      <p>Kopiera listan och öppna butiken för att söka efter varorna.</p>
      <label className="check-label"><input type="checkbox" checked={onlyRemaining} onChange={e=>{setOnlyRemaining(e.target.checked);setCopyStatus('')}}/> Bara varor som återstår att köpa</label>
      <label>Lista att kopiera<textarea className="store-export-text" rows={6} readOnly value={exportText} onFocus={e=>e.target.select()}/></label>
      {!exportText&&<p>Inga varor återstår att köpa.</p>}
      <button className="primary" disabled={!exportText} onClick={()=>void copyStore(storeList,'Butikslistan kopierades.')}><Copy size={17}/> Kopiera butikslistan</button>
      <div className="store-export-links">
        <a className="secondary" href="https://www.coop.se/handla/" target="_blank" rel="noopener noreferrer">Öppna Coop <ArrowRight size={16}/></a>
      </div>
      <h3>Willys Listsök</h3>
      <p>Kopiera produktnamnen, öppna Listsök och klistra in dem i sökfältet. Listan har en produkt per rad.</p>
      <label>Produktnamn för Listsök<textarea className="store-export-text" rows={3} readOnly value={listsokText} onFocus={e=>e.target.select()}/></label>
      <button className="secondary" disabled={!listsokText} onClick={()=>void copyStore(listsokList,'Produktnamnen kopierades.')}><Copy size={17}/> Kopiera produktnamn</button>
      <div className="store-export-links">
        <a className="secondary" href="https://www.willys.se/artikel/listsok" target="_blank" rel="noopener noreferrer">Öppna Willys Listsök <ArrowRight size={16}/></a>
        <a className="secondary" href="https://www.willys.se/" target="_blank" rel="noopener noreferrer">Öppna Willys startsida <ArrowRight size={16}/></a>
      </div>
      {copyStatus&&<p role="status">{copyStatus}</p>}
    </Modal>}
    {(adding||editing)&&<Modal title={adding?'Lägg till vara':'Ändra '+editing?.name} close={()=>{setAdding(false);setEditing(undefined)}}>
      <h2>{adding?'Lägg till vara':editing?.name}</h2>
      <form onSubmit={async e=>{
        e.preventDefault()
        const fields={name,amount:Number(amount),unit,group}
        const expected=editing?.manual?{name:editing.name,amount:editing.amount,unit:editing.unit,group:editing.group}:undefined
        const updated=adding?await run('add',fields):await run('item',{key:editing?.key,expected,patch:editing?.manual?fields:{amount:Number(amount)}})
        if(updated){setAdding(false);setEditing(undefined)}
      }}>
      {(adding||editing?.manual)&&<label>Vara<input required maxLength={70} value={name} onChange={e=>setName(e.target.value)}/></label>}
      <label>Mängd{editing&&!editing.manual?' ('+editing.unit+')':''}<input required type="number" min={0.01} max={10000} step="any" value={amount} onChange={e=>setAmount(e.target.value)}/></label>
      {(adding||editing?.manual)&&<><label>Enhet<select value={unit} onChange={e=>setUnit(e.target.value)}>{units.map(u=><option key={u}>{u}</option>)}</select></label><label>Varugrupp<select value={group} onChange={e=>setGroup(e.target.value)}>{groups.map(g=><option key={g}>{g}</option>)}</select></label></>}
      <div className="dialog-actions"><button className="primary" disabled={busy}>Spara</button></div>
      </form>
      {editing&&<div className="edit-item-actions"><button className="text-button danger" disabled={busy} onClick={async()=>{if(await run('item',{key:editing.key,patch:{deleted:true}}))setEditing(undefined)}}>Ta bort vara</button></div>}
    </Modal>}
  </>
}

function PlanningPause({state,busy,run,notice,onWeek}: {state:Snapshot;busy:boolean;run:Run;notice:(msg:string)=>void;onWeek:(start:string)=>void}) {
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Stockholm',dateStyle:'short'}).format(new Date())
  const first=state.start>today?state.start:today
  const [from,setFrom]=useState(first)
  const [to,setTo]=useState(first)
  const [paused,setPaused]=useState(true)
  const [review,setReview]=useState(false)
  const ranges:{from:string;to:string}[]=[]
  for(const date of (state.pauseDates??[]).filter(date=>date>=today)) {
    const last=ranges.at(-1)
    if(last&&Date.parse(date)-Date.parse(last.to)===86400000) last.to=date
    else ranges.push({from:date,to:date})
  }
  return <details className="settings-card panel"><summary><CalendarDays size={21}/> Planeringsuppehåll</summary>
    <p>Välj ett datum eller en period. Ordinarie veckoschema återupptas efter uppehållet.</p>
    <form onSubmit={e=>{e.preventDefault();setReview(true)}}>
      <div className="fields-grid"><label>Från datum<input type="date" min={today} required value={from} onChange={e=>{setFrom(e.target.value);if(to<e.target.value)setTo(e.target.value)}}/></label>
      <label>Till datum<input type="date" min={from||today} required value={to} onChange={e=>setTo(e.target.value)}/></label></div>
      <label>Åtgärd<select value={paused?'pause':'restore'} onChange={e=>setPaused(e.target.value==='pause')}><option value="pause">Hoppa över perioden</option><option value="restore">Återaktivera dagar</option></select></label>
      <button className="primary" disabled={busy}>Granska ändring</button>
    </form>
    {ranges.length>0&&<ul className="pause-ranges">{ranges.map(range=><li key={range.from}><span>{range.from===range.to?range.from:range.from+' – '+range.to}</span><button className="text-button" onClick={()=>{setFrom(range.from);setTo(range.to);setPaused(false);setReview(true)}}>Återaktivera</button></li>)}</ul>}
    {review&&<Modal title="Bekräfta planeringsändring" close={()=>setReview(false)}>
      <h2>{paused?'Hoppa över dagar?':'Återaktivera dagar?'}</h2>
      <p>{from} – {to}. Ändrade dagar i öppna veckor tappar sina röster och båda måste bekräfta veckan igen. Fastställda veckor påverkas inte.</p>
      <div className="dialog-actions"><button className="secondary" onClick={()=>setReview(false)}>Avbryt</button>
      <button className="primary" disabled={busy} onClick={async()=>{const result=await run('pause',{from,to,paused,confirmed:true})
        if(!result) return
        setReview(false)
        const locked=result.lockedWeeks?.length
        notice(locked
          ? result.changed?'Planeringsuppehållet uppdaterades. Fastställda veckor är låsta.':'Fastställd matsedel är låst. Ingen dag i den veckan ändrades.'
          : result.changed?'Planeringsuppehållet uppdaterades.':'Inga dagar behövde ändras.')
        if(result.firstChanged) onWeek(result.firstChanged)}}>Bekräfta ändring</button></div>
    </Modal>}
  </details>
}

function InvitationFields({invite,name,setName,family,setFamily}: {
  invite:InvitationDetails;name:string;setName:(value:string)=>void;family:string;setFamily:(value:string)=>void
}) {
  return <>
    <label>Mottagarens e-post<input type="email" value={invite.email} readOnly/></label>
    <label>Visningsnamn<input required maxLength={40} value={name} onChange={event=>setName(event.target.value)}/></label>
    <label>Hushållsnamn{invite.kind==='member'?<input value={invite.family} readOnly/>:
      <input required maxLength={50} value={family} onChange={event=>setFamily(event.target.value)}/>}</label>
  </>
}

function PreviewInvite({token}: {token:string}) {
  const [message,setMessage]=useState('')
  const [busy,setBusy]=useState(false)
  const [name,setName]=useState('')
  const [family,setFamily]=useState('')
  const invite=previewInvitation(token)
  const submitLabel=invite?.kind==='household'?'Skapa hushåll':'Anslut till hushållet'
  return <main className="auth-page"><section className="auth-card">
    <Brand/><h1>{invite?submitLabel:'Inbjudan till Matvalet'}</h1>
    <p>Förhandsvisning med testdata. Använd en separat flik i samma webbläsarprofil som den som bjöd in dig.</p>
    {invite?<form onSubmit={async event=>{
      event.preventDefault()
      setBusy(true);setMessage('')
      try {
        const household=await acceptPreviewInvite(token,name,family)
        location.replace('./?household='+household)
      } catch(error) {setMessage(error instanceof Error?error.message:'Det gick inte att använda inbjudan.');setBusy(false)}
    }}>
      <InvitationFields invite={invite} name={name} setName={setName} family={family} setFamily={setFamily}/>
      <button className="primary" disabled={busy}>{submitLabel}</button>
    </form>:<p role="status">Inbjudan är ogiltig eller har gått ut.</p>}
    {message&&<p role="alert">{message}</p>}
    <a className="text-button" href="./">Till förhandsvisningen</a>
  </section></main>
}

function MemberRole({state,member}: {state:Snapshot;member:Snapshot['members'][number]}) {
  const role=member.role??(state.members[0]?.id===member.id?'admin':'member')
  return <span className="household-person"><span>{member.name}{member.id===state.me?' (du)':''}</span><small>{role==='admin'?'Administratör':'Medlem'}</small></span>
}

function SharedPlanning({state}: {state:Snapshot}) {
  const config=state.settings
  const rows=[
    ['Middagsdagar',config.days.map(day=>days[day]).join(', ')],
    ['Förslag per dag',2],
    ['Middagsportioner',config.dinner],
    ['Extra matlådor',config.boxes],
    ['Max tillagningstid',config.minutes+' min'],
    isPreview?['Maxpris per portion',config.maxPerPortion?money(config.maxPerPortion):'Ingen övre gräns']:['Undvik upprepning',config.avoidWeeks+' veckor'],
    ['Uteslutna ingredienser',config.exclude.join(', ')||'Inga'],
    ['Budgetläge',config.budget?'På':'Av'],
  ]
  return <details className="settings-card panel" aria-label="Gemensamma matval"><summary><CookingPot size={23}/> Gemensamma matval</summary>
    <p>Hushållets administratör kan ändra de gemensamma inställningarna.</p>
    <dl>{rows.map(([label,value])=><div key={label} className="shared-planning-row"><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
  </details>
}

function linkForInvitation(token:string) {
  const url=new URL('./',location.href)
  url.hash=new URLSearchParams({invite:token}).toString()
  return url.href
}

function InvitationLink({link,notice}: {link:string;notice:(msg:string)=>void}) {
  return <div className="invite"><label>Engångslänk · Giltig i 72 timmar<input readOnly value={link} onFocus={event=>event.target.select()}/></label>
    <div className="settings-actions">
      <button className="secondary" onClick={async()=>{try{await navigator.clipboard.writeText(link);notice('Inbjudningslänken kopierades.')}catch{notice('Markera och kopiera länken i fältet.')}}}><Copy size={17}/> Kopiera</button>
      {typeof navigator.share==='function'&&<button className="secondary" onClick={()=>void navigator.share({title:'Inbjudan till Matvalet',url:link}).catch(error=>{if(error?.name!=='AbortError')notice('Dela länken med hjälp av Kopiera.')})}>Dela</button>}
    </div>
  </div>
}

type ManagedHousehold=SystemOverview['households'][number]
type LifecycleAction='systemDeactivate'|'systemReactivate'|'systemDelete'|'systemRemoveMember'
type HouseholdChange={action:LifecycleAction;home:ManagedHousehold;member?:ManagedHousehold['people'][number]}
const lifecycleLabels={
  systemDeactivate:'Inaktivera hushåll',
  systemReactivate:'Återaktivera hushåll',
  systemDelete:'Radera hushåll permanent',
  systemRemoveMember:'Ta bort medlem',
}

function ManagedHouseholds({homes,active,busy,choose}: {
  homes:ManagedHousehold[];active:boolean;busy:boolean;choose:(change:HouseholdChange)=>void
}) {
  const title=active?'Aktiva hushåll':'Inaktiva hushåll'
  return <section className="managed-households" aria-label={title}>
    <h3>{title}</h3>
    {homes.length===0&&<p>{active?'Inga aktiva hushåll.':'Inga inaktiva hushåll.'}</p>}
    {homes.map(home=><details key={home.id} className="managed-household">
      <summary>{home.name} · {home.members} {home.members===1?'medlem':'medlemmar'}</summary>
      <ul className="people">{home.people.map(member=><li key={member.id}>
        <span>{member.name}<br/><small>{member.role==='admin'?'Administratör':'Medlem'} · {home.active?'Aktiv':'Inaktiv'}</small></span>
        {!home.protected&&member.role==='member'&&<button className="secondary" disabled={busy}
          onClick={()=>choose({action:'systemRemoveMember',home,member})}>Ta bort medlem</button>}
      </li>)}</ul>
      {home.protected?<p className="form-note">Eget hushåll. Medlemskap hanteras under Hushåll.</p>:
        <div className="settings-actions">
          <button className="secondary" disabled={busy} onClick={()=>choose({action:home.active?'systemDeactivate':'systemReactivate',home})}>{home.active?'Inaktivera hushåll':'Återaktivera hushåll'}</button>
          {!home.active&&<button className="secondary" disabled={busy} onClick={()=>choose({action:'systemDelete',home})}>Radera hushåll permanent</button>}
        </div>}
    </details>)}
  </section>
}

function ConfirmHouseholdChange({change,close,completed}: {change:HouseholdChange;close:()=>void;completed:()=>Promise<void>}) {
  const [confirmation,setConfirmation]=useState('')
  const [working,setWorking]=useState(false)
  const [error,setError]=useState('')
  const deleting=change.action==='systemDelete'
  const title=lifecycleLabels[change.action]
  const description={
    systemDeactivate:'Hushållet förlorar åtkomst. Automatisk planering och push stoppas och väntande inbjudningar återkallas. Matsedlar och historik sparas och den aktiva kapaciteten frigörs.',
    systemReactivate:'Medlemmarna får åtkomst igen om det finns ledig aktiv kapacitet. Hushållets sparade uppgifter finns kvar. Återkallade länkar förblir ogiltiga.',
    systemDelete:'Hushållets inställningar, röster, matsedlar, receptval, historik, handlingslistor, inbjudningar och pushregistreringar försvinner permanent. Användarnas inloggningskonton bevaras.',
    systemRemoveMember:'Medlemmen förlorar åtkomst direkt och medlemsplatsen blir ledig. Redan fastställda matsedlar och historik sparas.',
  }[change.action]
  return <Modal title={title} close={()=>{if(!working)close()}}>
    <h2>{title}</h2><p><strong>{change.member?change.member.name+' · ':''}{change.home.name}</strong></p><p>{description}</p>
    <form onSubmit={async event=>{
      event.preventDefault()
      if(working||deleting&&confirmation!==change.home.name) return
      setWorking(true);setError('')
      try {
        await command(change.action,{householdId:change.home.id,memberId:change.member?.id,confirmed:true,confirmation})
        await completed()
      } catch(problem) {
        setError(problem instanceof Error?problem.message:'Ändringen kunde inte sparas.')
        setWorking(false)
      }
    }}>
      {deleting&&<label>Skriv hushållets exakta namn<input value={confirmation} required autoComplete="off" onChange={event=>setConfirmation(event.target.value)}/></label>}
      {error&&<p role="alert">{error}</p>}
      <div className="dialog-actions">
        <button type="button" className="secondary" disabled={working} onClick={close}>Avbryt</button>
        <button className="primary" disabled={working||deleting&&confirmation!==change.home.name}>{deleting?'Radera permanent':title}</button>
      </div>
    </form>
  </Modal>
}

function SystemAdministration({busy,run,notice}: {busy:boolean;run:Run;notice:(msg:string)=>void}) {
  const [open,setOpen]=useState(false)
  const [change,setChange]=useState<HouseholdChange>()
  const [system,setSystem]=useState<SystemOverview>()
  const [message,setMessage]=useState('')
  const [email,setEmail]=useState('')
  const [invite,setInvite]=useState<{id:string;link:string}>()
  const requestId=useRef(0)
  async function loadOverview() {
    const id=++requestId.current
    try {
      const result=await command('systemOverview')
      if(id===requestId.current){setSystem(result.system);setMessage('')}
    } catch(error) {
      if(id===requestId.current){setSystem(undefined);setMessage(error instanceof Error?error.message:'Översikten kunde inte hämtas.')}
    }
  }
  useEffect(()=>{
    if(!open) return
    const refresh=()=>void loadOverview()
    refresh()
    window.addEventListener('focus',refresh)
    window.addEventListener('storage',refresh)
    return ()=>{
      requestId.current++
      window.removeEventListener('focus',refresh)
      window.removeEventListener('storage',refresh)
    }
  },[open])
  const active=system?.invitations.filter(row=>row.status==='pending')??[]
  const earlier=system?.invitations.filter(row=>row.status!=='pending')??[]
  const activeHouseholds=system?.households.filter(home=>home.active)??[]
  const statuses={accepted:'Använd',revoked:'Återkallad',expired:'Utgången',pending:'Väntar'}
  return <details className="settings-card panel" aria-label="Systemadministration"><summary><Gear size={23}/> Systemadministration</summary>
    <button className="secondary" aria-expanded={open} aria-controls="system-overview" onClick={()=>setOpen(!open)}>{open?'Dölj systemöversikt':'Öppna systemöversikt'}</button>
    {open&&<div id="system-overview">
      {message&&<p role="alert">{message}</p>}
      {!message&&!system&&<p role="status">Hämtar systemöversikten…</p>}
      {system&&<>
        <p><strong>{activeHouseholds.length} av 4 hushåll</strong> · <strong>{system.activeMembers} av 8 aktiva medlemmar</strong></p>
        <ManagedHouseholds homes={activeHouseholds} active busy={busy} choose={setChange}/>
        <ManagedHouseholds homes={system.households.filter(home=>!home.active)} active={false} busy={busy} choose={setChange}/>
        <h3>Bjud in till nytt hushåll</h3>
        <form onSubmit={async event=>{
          event.preventDefault()
          const result=await run('systemInvite',{email})
          if(result&&result.inviteId&&result.token){
            setInvite({id:result.inviteId,link:linkForInvitation(result.token)})
            setEmail('')
            await loadOverview()
          }
        }}>
          <label>Mottagarens e-post<input type="email" required value={email} maxLength={254} onChange={event=>setEmail(event.target.value)}/></label>
          <button className="primary" disabled={busy||activeHouseholds.length>=4||system.activeMembers>=8||system.households.length>=15}><Plus size={18}/> Skapa inbjudan till nytt hushåll</button>
          {activeHouseholds.length>=4&&<p>Matvalet har nått gränsen på fyra aktiva hushåll.</p>}
          {system.activeMembers>=8&&<p>Matvalet har nått gränsen på åtta aktiva medlemmar.</p>}
          {system.households.length>=15&&<p>Matvalet har nått lagringsgränsen på femton hushåll.</p>}
        </form>
        {invite&&active.some(row=>row.id===invite.id)&&<InvitationLink link={invite.link} notice={notice}/>}
        <h3>Väntande hushållsinbjudningar</h3>
        {active.length?<ul className="people">{active.map(row=><li key={row.id}><span>{row.email}<br/><small>Giltig till {dateFmt.format(new Date(row.expires))}</small></span>
          <button className="text-button" disabled={busy} onClick={async()=>{if(await run('systemRevoke',{inviteId:row.id})) await loadOverview()}}>Återkalla</button>
        </li>)}</ul>:<p>Inga väntande hushållsinbjudningar.</p>}
        {earlier.length>0&&<details><summary>Tidigare hushållsinbjudningar</summary><ul className="people">
          {earlier.map(row=><li key={row.id}>{row.email} · {statuses[row.status]}</li>)}
        </ul></details>}
      </>}
    </div>}
    {change&&<ConfirmHouseholdChange change={change} close={()=>setChange(undefined)} completed={async()=>{
      setChange(undefined)
      await loadOverview()
      notice('Hushållsöversikten uppdaterades.')
    }}/>}
  </details>
}

function HouseholdSettings({state,busy,run,notice}: {state:Snapshot;busy:boolean;run:Run;notice:(msg:string)=>void}) {
  const [householdName,setHouseholdName]=useState<string>()
  const [email,setEmail]=useState('')
  const [invite,setInvite]=useState<{id:string;link:string}>()
  const [removing,setRemoving]=useState<Snapshot['members'][number]>()
  const full=state.members.length>=2
  const liveInvite=state.pendingInvites?.some(pending=>pending.id===invite?.id)?invite:undefined
  return <details className="settings-card panel household-settings" aria-label="Hushåll"><summary><UsersRound size={23}/> Hushåll</summary><p>{state.family}</p>
    <h3>Aktiva medlemmar</h3>
    <ul className="people">{state.members.map(member=><li key={member.id}>
      <span className="avatar">{member.name.slice(0,1).toUpperCase()}</span>
      <MemberRole state={state} member={member}/>
      {state.admin&&member.id!==state.me&&<button type="button" className="text-button" disabled={busy} onClick={()=>setRemoving(member)}>Ta bort</button>}
    </li>)}</ul>
    {state.admin&&<>
      <form onSubmit={async event=>{
        event.preventDefault()
        if(await run('renameHousehold',{name:householdName??state.family})){setHouseholdName(undefined);notice('Hushållsnamnet sparades.')}
      }}>
        <label>Hushållsnamn<input required maxLength={50} value={householdName??state.family} onChange={event=>setHouseholdName(event.target.value)}/></label>
        <button className="secondary" disabled={busy||householdName===undefined||householdName.trim()===state.family}>Spara hushållsnamn</button>
      </form>
      <h3>Bjud in en medlem</h3>
      {full?<p>Hushållet är fullt med två aktiva medlemmar.</p>:<form onSubmit={async event=>{
        event.preventDefault()
        const result=await run('householdInvite',{email,kind:'member'})
        if(!result||!result.token||!result.inviteId) return
        setInvite({id:result.inviteId,link:linkForInvitation(result.token)})
        setEmail('')
      }}>
        <label>Mottagarens e-post<input type="email" required value={email} maxLength={254} onChange={event=>setEmail(event.target.value)}/></label>
        <button className="primary" disabled={busy}><Plus size={18}/> Skapa medlemsinbjudan</button>
      </form>}
      {liveInvite&&<InvitationLink link={liveInvite.link} notice={notice}/>}
      <h3>Väntande inbjudningar</h3>
      {state.pendingInvites?.length?<ul className="people">{state.pendingInvites.map(pending=><li key={pending.id}>
        <span><strong>{pending.email}</strong><br/><small>{pending.kind==='member'?'Medlem':'Eget hushåll'} · Giltig till {dateFmt.format(new Date(pending.expires))}</small></span>
        <button className="text-button" disabled={busy} onClick={()=>void run('revokeHouseholdInvite',{inviteId:pending.id})}>Återkalla</button>
      </li>)}</ul>:<p>Inga väntande inbjudningar.</p>}
    </>}
    {removing&&<Modal title="Ta bort medlemskap" close={()=>setRemoving(undefined)}>
      <h2>Ta bort {removing.name}?</h2><p>Personen förlorar åtkomst till hushållet och rösterna i pågående planering tas bort. Fastställd historik bevaras.</p>
      <div className="settings-actions"><button className="secondary" onClick={()=>setRemoving(undefined)}>Avbryt</button><button className="primary" disabled={busy} onClick={async()=>{if(await run('removeHouseholdMember',{memberId:removing.id,confirmed:true}))setRemoving(undefined)}}>Ta bort medlemskap</button></div>
    </Modal>}
  </details>
}

function MealPreferenceSettings({saved,admin,run,busy,notice}:{
  saved:MealPreferences;admin:boolean;run:Run;busy:boolean;notice:(msg:string)=>void
}) {
  const [draft,setDraft]=useState<MealPreferences>()
  const categories=Object.keys(saved)
  const label=(category:string)=>categoryLabels[category]??category
  const summary=Object.entries(frequencies).flatMap(([frequency,text])=>{
    const names=categories.filter(category=>saved[category]===frequency).map(label)
    return names.length?[names.join(', ')+' · '+text.toLocaleLowerCase('sv')]:[]
  })
  return <details className="settings-card panel" aria-label="Matpreferenser"><summary><CookingPot size={23}/> Matpreferenser</summary>
    <p>{summary.join('. ')}.</p>
    {admin?<form onSubmit={async event=>{
      event.preventDefault()
      if(draft&&await run('mealPreferences',{preferences:draft})){setDraft(undefined);notice('Hushållets matpreferenser sparades.')}
    }}>
      <div className="fields-grid">{categories.map(category=><label key={category}>{label(category)}
        <select value={(draft??saved)[category]} onChange={event=>{
          const value=event.currentTarget.value as MealPreferences[string]
          setDraft(previous=>({...previous??saved,[category]:value}))
        }}>{Object.entries(frequencies).map(([value,text])=><option key={value} value={value}>{text}</option>)}</select>
      </label>)}</div>
      <button className="primary" disabled={busy||!draft}>Spara matpreferenser</button>
    </form>:<p>Hushållets administratör kan ändra matpreferenserna.</p>}
    <p className="form-note">Gränserna gäller i följd över veckogränser. Tidigare fastställda middagar finns kvar.</p>
  </details>
}

function SettingsView({state,busy,run,theme,setTheme,notice,onWeek}: {state:Snapshot;busy:boolean;run:Run;theme:Theme;setTheme:(t:Theme)=>void;notice:(msg:string)=>void;onWeek:(start:string)=>void}) {
  const [config,setConfig]=useState(state.settings)
  const [excluded,setExcluded]=useState(state.settings.exclude.join(', '))
  const [name,setName]=useState(state.meName)
  const [avoid,setAvoid]=useState(state.preferences.avoid.join(', '))
  const [allergies,setAllergies]=useState(state.preferences.allergies.join(', '))
  const [invite,setInvite]=useState('')
  const patch = <K extends keyof Settings>(key:K,value:Settings[K])=>setConfig(s=>({...s,[key]:value}))
  const numeric = (key:'dinner'|'boxes'|'minutes'|'avoidWeeks',label:string,min:number,max:number)=><label>{label}<input type="number" required min={min} max={max} value={config[key]} onChange={e=>patch(key,+e.target.value)}/></label>
  return <>
    <h1 className="view-heading">Mer</h1>
    {legacyOnboarding?<details className="settings-card panel"><summary><UsersRound size={23}/> Familj</summary><p>{state.family}</p>
      <ul className="people">{state.members.map(member=><li key={member.id}><span className="avatar">{member.name.slice(0,1).toUpperCase()}</span>{member.name}{member.id===state.me?' (du)':''}</li>)}</ul>
      {state.admin&&!demo&&<><button className="secondary" disabled={busy} onClick={async()=>{
        try {
          const result=await command('invite')
          const link=new URL('./',location.href);link.hash='invite='+result.token
          setInvite(link.href)
        }catch(error){notice(error instanceof Error?error.message:'Det gick inte att skapa en länk.')}
      }}><Plus size={18}/> Skapa inbjudan</button>{invite&&<div className="invite"><label>Engångslänk · Giltig i 72 timmar<input readOnly value={invite} onFocus={e=>e.target.select()}/></label><button className="secondary" onClick={async()=>{try{await navigator.clipboard.writeText(invite);notice('Inbjudningslänken kopierades.')}catch{notice('Markera och kopiera länken i fältet.')}}}><Copy size={17}/> Kopiera</button></div>}</>}
    </details>:<HouseholdSettings state={state} busy={busy} run={run} notice={notice}/>}
    <details className="settings-card panel"><summary><Leaf size={23}/> Mina matpreferenser</summary>
      <form onSubmit={async e=>{e.preventDefault();if(await run('preferences',{name,preferences:{avoid:parseInput(avoid),allergies:parseInput(allergies),favorites:state.preferences.favorites}}))notice('Dina preferenser sparades.')}}>
        {(!isPreview||state.admin)&&<label>Visningsnamn<input required maxLength={40} value={name} onChange={e=>setName(e.target.value)}/></label>}
        <label>Ingredienser och rätter att undvika<input value={avoid} onChange={e=>setAvoid(e.target.value)} placeholder="Till exempel svamp, falukorv"/></label>
        <label>Allergener och intoleranser<input value={allergies} onChange={e=>setAllergies(e.target.value)} placeholder="Till exempel mjölk, gluten"/></label>
        <p className="form-note">Ange bara mat, med komma mellan varje post. Kontrollera alltid ingredienser och produktmärkning.</p>
        <button className="primary" disabled={busy}>Spara mina preferenser</button>
      </form>
    </details>
    {state.admin?<details className="settings-card panel"><summary><CookingPot size={23}/> Gemensamma matval</summary>
      <form onSubmit={async e=>{
        e.preventDefault()
        if(!config.days.length){notice('Välj minst en middagsdag.');return}
        if(await run('settings',{settings:{...config,days:[...config.days].sort((a,b)=>a-b),exclude:parseInput(excluded)}}))notice('Inställningarna sparades för kommande förslag.')
      }}>
        <fieldset><legend>Middagsdagar</legend><div className="day-options">{days.slice(0,4).map((d,i)=><label className="check-label" key={d}><input type="checkbox" checked={config.days.includes(i)} onChange={e=>patch('days',e.target.checked?[...config.days,i]:config.days.filter(v=>v!==i))}/>{d}</label>)}</div></fieldset>
        <div className="fields-grid">
          {numeric('dinner','Middagsportioner',1,15)}{numeric('boxes','Extra matlådor',0,15)}{numeric('minutes','Max tillagningstid (min)',5,120)}
          {isPreview?<label>Maxpris per portion (kr)<input type="number" min={1} max={1000} value={config.maxPerPortion??''} placeholder="Ingen övre gräns" onChange={e=>patch('maxPerPortion',e.target.value?+e.target.value:undefined)}/></label>
            :numeric('avoidWeeks','Undvik upprepning (veckor)',0,8)}
        </div>
        <label>Uteslut ingredienser<input value={excluded} onChange={e=>setExcluded(e.target.value)}/></label>
        <label className="check-label"><input type="checkbox" checked={config.budget} onChange={e=>patch('budget',e.target.checked)}/> Budgetläge, prioritera cirka 35 kr per portion</label>
        <button className="primary" disabled={busy}>Spara gemensamma inställningar</button>
      </form>
    </details>:<SharedPlanning state={state}/>}
    {state.systemAdmin&&<SystemAdministration busy={busy} run={run} notice={notice}/>}
    {state.mealPreferences&&<MealPreferenceSettings saved={state.mealPreferences} admin={state.admin} busy={busy} run={run} notice={notice}/>}
    <details className="settings-card panel"><summary><Settings2 size={23}/> Utseende</summary><label>Tema<select value={theme} onChange={e=>setTheme(e.target.value as Theme)}><option value="system">Följ systemet</option><option value="light">Ljust</option><option value="dark">Mörkt</option></select></label></details>
    {state.admin&&<details className="settings-card panel"><summary><CalendarDays size={23}/> Veckans röstning</summary>
      <p>Tidigare fastställda rätter spärras i kommande planering.</p>
      {state.error&&<p role="status">{state.error}</p>}
    </details>}
    <Notifications state={state} notice={notice} onWeek={onWeek}/>
    <PlanningPause key={state.start} state={state} busy={busy} run={run} notice={notice} onWeek={onWeek}/>
    {demo&&!isPreview&&<details className="settings-card panel"><summary>Simulerat prisunderlag</summary><p>Prova uppdatering, äldre priser, reservvärden och API-avbrott med testdata.</p><div className="settings-actions">
      {[['fresh','Uppdaterade testpriser'],['stale','Äldre testpriser'],['reserve','Reservvärden'],['error','Simulera API-avbrott']].map(([scenario,label])=><button key={scenario} className="secondary" disabled={busy} onClick={async()=>{if(await run('demoPrices',{scenario}))notice(scenario==='error'?'API-avbrott. Senast sparade underlag används.':'Testpriser uppdaterade.')}}>{label}</button>)}
    </div></details>}
    {isPreview&&state.admin&&<details className="settings-card panel"><summary>Testverktyg</summary>
      <div className="preview-tools">
        <a className="secondary" onClick={dropPreviewViewer} href={new URLSearchParams(location.search).get('household')==='2'?'./#settings':'./?household=2#settings'}><RefreshCw size={18} aria-hidden="true"/> Byt testhushåll</a>
      </div>
      {!!state.unmatchedHistory?.length&&<p>Historik utan säker rättgrupp: {state.unmatchedHistory.join(', ')}.</p>}
      <p>Börja om med en ny syntetisk omröstning. Sparade testveckor och uppehåll rensas i den här webbläsaren.</p><button className="secondary" disabled={busy} onClick={()=>void run('reset').then(result=>{if(result)notice('Förhandsvisningen återställdes.')})}>Återställ förhandsvisningen</button></details>}
    <details className="settings-card panel"><summary>Installera Matvalet</summary><p><strong>Android</strong> Öppna Chrome-menyn och välj Installera app eller Lägg till på startskärmen.</p><p><strong>iPhone</strong> Öppna i Safari, tryck på Dela och välj Lägg till på hemskärmen.</p></details>
    <details className="settings-card panel"><summary>Om Matvalet</summary><p><ReceptApiCredit/></p></details>
    {!demo&&<button className="text-button quiet" disabled={busy} onClick={()=>void disconnectPush().finally(()=>supabase?.auth.signOut())}>Logga ut</button>}
  </>
}

function App() {
  const [authenticated,setAuthenticated]=useState(demo)
  const [loading,setLoading]=useState(!demo)
  const [state,setState]=useState<Snapshot|null>(()=>null)
  const [requested,setRequested]=useState(()=>readWeekParameter()??(location.hash==='#vote'?nextPlanningWeek():undefined))
  const [view,setView]=useState<View>(()=>route(location.hash.slice(1)))
  const target=view==='history'?undefined:requested
  const targetRef=useRef(target)
  const [loadedTarget,setLoadedTarget]=useState<string>()
  const [previewInvite,setPreviewInvite]=useState(()=>isPreview?invitationCode(location.hash):undefined)
  const [notice,setNotice]=useState('')
  const [error,setError]=useState('')
  const [shortage,setShortage]=useState<SelectionShortage>()
  const [busy,setBusy]=useState(false)
  const [recipe,setRecipe]=useState<{id:string;portions:number}>()
  const openProposal=recipe&&state?.proposals.find(proposal=>proposal.id===recipe.id)
  const nextExpiry=state?nextRecipeExpiry(state):Infinity
  useEffect(()=>{
    if(!Number.isFinite(nextExpiry)) return
    let timer:number
    const checkDeadline=()=>{
      window.clearTimeout(timer)
      const remaining=nextExpiry-Date.now()
      if(remaining<=0) setState(current=>current&&retainSnapshot(current))
      else timer=window.setTimeout(checkDeadline,Math.min(remaining,2**31-1))
    }
    checkDeadline()
    document.addEventListener('visibilitychange',checkDeadline)
    window.addEventListener('pageshow',checkDeadline)
    window.addEventListener('online',checkDeadline)
    return ()=>{
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange',checkDeadline)
      window.removeEventListener('pageshow',checkDeadline)
      window.removeEventListener('online',checkDeadline)
    }
  },[nextExpiry])
  const [theme,setTheme]=useState<Theme>(()=>{
    const saved=localStorage.getItem(themeKey)
    return themeModes.find(m=>m===saved)??'system'
  })
  const jumpToNotifications=useRef(false)
  const seq=useRef(0)
  const scrollOnNavigate = () => window.scrollTo({top:0,behavior:'instant'})
  const refresh = async (week=targetRef.current) => {
    const current=++seq.current
    try {
      const currentState=await snapshot(week)
      if(current!==seq.current||week!==targetRef.current) return
      setState(currentState&&retainSnapshot(currentState));setLoadedTarget(week)
      if(!currentState){setRecipe(undefined);setShortage(undefined);setError('')}
    } catch (problem) {
      if(current===seq.current)setError(problem instanceof Error?problem.message:'Det gick inte att hämta veckan.')
    } finally {if(current===seq.current)setLoading(false)}
  }
  useEffect(()=>{
    document.documentElement.dataset.theme=theme
    localStorage.setItem(themeKey,theme)
    const system=window.matchMedia('(prefers-color-scheme: dark)')
    const updateChromeColor=()=>{
      const dark=theme==='dark'||(theme==='system'&&system.matches)
      document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach(meta=>{
        meta.content=dark?'#303a35':'#f2f4ee'
      })
    }
    updateChromeColor()
    system.addEventListener('change',updateChromeColor)
    return ()=>system.removeEventListener('change',updateChromeColor)
  },[theme])
  useEffect(()=>{
    if(!supabase) return
    const {data}=supabase.auth.onAuthStateChange((event,session)=>{
      if(isStaging&&event==='USER_UPDATED') return
      if(!session) {
        if(event==='SIGNED_OUT') {
          sessionStorage.removeItem(inviteKey); localStorage.removeItem(themeKey); setTheme('system')
        }
        ++seq.current; setState(null);setRequested(undefined);setRecipe(undefined);setLoading(false);setError('');setShortage(undefined);setNotice('')
      } else if(event!=='TOKEN_REFRESHED') setLoading(true)
      setAuthenticated(!!session)
      if(session && event!=='TOKEN_REFRESHED') window.setTimeout(()=>void refresh(undefined),0)
    })
    return ()=>data.subscription.unsubscribe()
    // Supabase's session listener is registered once.
  },[])
  useEffect(()=>{
    targetRef.current=target
    if(!authenticated) return
    const interval=view==='settings'||view==='history'?30000:5000
    const poll=window.setInterval(()=>{if(document.visibilityState==='visible')void refresh()},interval)
    if(document.visibilityState==='visible') void refresh(target)
    const update=()=>{if(document.visibilityState==='visible')void refresh()}
    document.addEventListener('visibilitychange',update)
    window.addEventListener('focus',update)
    window.addEventListener('storage',update)
    window.addEventListener('online',update)
    return ()=>{window.clearInterval(poll);document.removeEventListener('visibilitychange',update);window.removeEventListener('focus',update);window.removeEventListener('storage',update);window.removeEventListener('online',update)}
  // Refresh uses the current history selection.
  },[authenticated,target,view])
  useEffect(()=>{
    const db=supabase
    const family=state?.householdId
    if(!db||!authenticated||!family) return
    const channel=db.channel('household-updates:'+family)
      .on('postgres_changes',{event:'UPDATE',schema:'public',table:'mat_household_updates',filter:'family=eq.'+family},()=>void refresh())
      .on('postgres_changes',{event:'INSERT',schema:'public',table:'mat_household_updates',filter:'family=eq.'+family},()=>void refresh())
      .subscribe()
    return ()=>{void db.removeChannel(channel)}
  },[authenticated,state?.householdId])
  useEffect(()=>{
    if(!notice) return
    const id=window.setTimeout(()=>setNotice(''),4500)
    return ()=>window.clearTimeout(id)
  },[notice])
  useEffect(()=>{
    const onHash=()=>{
      if(isPreview) setPreviewInvite(invitationCode(location.hash))
      const next=location.hash.slice(1)
      if(['week','home','menu','vote','shop','history','settings'].includes(next)){setView(route(next));setRequested(readWeekParameter()??(next==='vote'?nextPlanningWeek():undefined));setRecipe(undefined);scrollOnNavigate()}
    }
    window.addEventListener('hashchange',onHash)
    return ()=>window.removeEventListener('hashchange',onHash)
  },[])
  useEffect(()=>{
    if(view!=='settings'||loadedTarget!==target||!jumpToNotifications.current) return
    const panel=document.querySelector<HTMLDetailsElement>('#notifications-panel')
    if(panel) {
      jumpToNotifications.current=false
      openNotifications()
    }
  },[view,loadedTarget,target])
  function openNotifications() {
    const panel=document.querySelector<HTMLDetailsElement>('#notifications-panel')
    if(panel) {panel.open=true;panel.scrollIntoView({block:'start'})}
  }
  function navigate(next:View, selection?:{week?:string}) {
    const week=selection?selection.week:requested
    const url=new URL(location.href)
    if(week) url.searchParams.set('week',week)
    else url.searchParams.delete('week')
    url.hash=next
    history.replaceState(null,'',url)
    setRequested(week)
    setView(next);setRecipe(undefined);setError('');setShortage(undefined)
    scrollOnNavigate()
  }
  function selectWeek(week?:string) {
    const url=new URL(location.href)
    if(week && week!==state?.currentStart) url.searchParams.set('week',week)
    else url.searchParams.delete('week')
    history.replaceState(null,'',url)
    setRequested(week===state?.currentStart?undefined:week)
    setRecipe(undefined);setError('')
    scrollOnNavigate()
  }
  const run:Run = async(action,data={})=>{
    if(busy) return false
    setBusy(true);setError('')
    try {
      const result=await command(action,{start:state?.start,...data})
      if((action==='confirm'||action==='close')&&!demo) void dispatchReady()
      await refresh()
      if(action==='reset') {navigate('week');selectWeek()}
      return result
    } catch (problem) {setError(problem instanceof Error?problem.message:'Ändringen kunde inte sparas.');return false}
    finally {setBusy(false)}
  }
  function handleGenerationError(problem:unknown,fallbackMessage:string) {
    if(isPreview&&problem instanceof RecipeSelectionError) {
      console.debug('Matvalet: otillräckligt recepturval',problem.message,problem.shortage)
      setShortage(problem.shortage)
      return
    }
    setError(problem instanceof Error?problem.message:fallbackMessage)
  }
  async function generateNow() {
    setBusy(true);setError('')
    try {await generate(state?.start);await refresh();navigate('week',{week:state?.start})}
    catch(problem){handleGenerationError(problem,'Veckans förslag kunde inte skapas.')}
    finally{setBusy(false)}
  }
  const openRecipe:OpenRecipe=(p,portions)=>setRecipe({id:p.id,portions:portions??p.recipe.portions})
  if(previewInvite) return <PreviewInvite key={previewInvite} token={previewInvite}/>
  if (!state && loading) return <div className="startup"><Brand/><LoaderCircle className="spin" aria-label="Laddar Matvalet"/></div>
  if (!state && error) return <div className="startup"><Brand/><p role="alert">{error}</p><button className="primary" onClick={()=>void refresh()}>Försök igen</button></div>
  if(!state&&isPreview) return <main className="startup"><Brand/><p>{previewHouseholdInactive()?'Det här testhushållet är inaktivt.':'Du har inget aktivt medlemskap i det här testhushållet.'}</p><a className="secondary" href="./" onClick={dropPreviewViewer}>Öppna det förberedda testhushållet</a></main>
  if (!state) return demo?<div className="startup"><Brand/><LoaderCircle className="spin" aria-label="Laddar Matvalet"/></div>:<Auth signedIn={authenticated} reload={refresh}/>
  const currentNav=view
  return <div className="shell">
    <aside className="sidebar">
      <Brand/>
      <nav aria-label="Huvudnavigation" >{nav.map(({id,label,icon:Icon})=><button type="button" className={'nav-link '+(currentNav===id?'active':'')} aria-current={currentNav===id?'page':undefined} key={id} onClick={()=>navigate(id)}><Icon size={20} strokeWidth={1.85}/><span>{label}</span>{currentNav===id&&<span className="nav-indicator"/>}</button>)}</nav>
      <div className="sidebar-bottom">
        <button className="family-tile" onClick={()=>navigate('settings')}><span className="avatar"><UsersRound size={18}/></span><span><strong>{state.family}</strong><small>{state.members.length} medlemmar</small></span><ChevronRight size={17}/></button>

      </div>
    </aside>
    <div className="main-shell">
      <div className="topbar"><div className="mobile-brand"><Brand/></div><div className="top-family"><UsersRound size={17}/><span>{state.family}</span></div><div className="top-end">{demo&&<span className="demo-label"><span/>Förhandsvisning</span>}<button className="avatar top-avatar" aria-label="Notiser och planering" onClick={()=>{if(view==='settings'&&loadedTarget===target) openNotifications();else {jumpToNotifications.current=true;navigate('settings')}}}><Bell size={22}/></button></div></div>
      <main className="workspace">
        {error&&<div className="alert" role="alert"><span>{error}</span><button className="icon-btn" aria-label="Dölj fel" onClick={()=>setError('')}><X size={18}/></button></div>}
        {loadedTarget!==target
          ? error?<button className="secondary" onClick={()=>void refresh(target)}>Försök igen</button>:<p role="status">Hämtar veckan …</p>
          : <>
        {isPreview&&state.shortage&&(view==='week'||view==='settings')&&
          <div className="alert" role="status"><span>För få recept att välja mellan</span><button className="text-button" onClick={()=>setShortage(state.shortage)}>Läs mer</button></div>}
        {view==='week'&&<div className="week-view">
          <div className="vote-title"><h1>Veckan</h1><WeekNavigation state={state} onWeek={selectWeek}/></div>
          {state.status==='ready'
            ? <MenuView key={state.start} state={state} busy={busy} run={run} onRecipe={openRecipe} onVote={()=>selectWeek(nextPlanningWeek())}/>
            : <VoteView key={state.start+state.weekId} state={state} busy={busy} run={run} onMenu={()=>navigate('week')} onRecipe={openRecipe} onGenerate={()=>void generateNow()} onWeek={selectWeek}/>}
        </div>}
        {view==='history'&&<HistoryView/>}
        {view==='shop'&&<ShopView key={state.start+':'+state.proposals.filter(p=>p.recipe.externalUnavailable).length} state={state} busy={busy} run={run} onMenu={()=>navigate('week')} onWeek={selectWeek} notice={setNotice}/>}
        {view==='settings'&&<div className="settings-grid"><SettingsView onWeek={week=>navigate('week',{week})} state={state} busy={busy} run={run} theme={theme} setTheme={setTheme} notice={setNotice}/></div>}
        </>}
      </main>
    </div>
    {isPreview&&shortage&&<Modal title="För få recept att välja mellan" close={()=>setShortage(undefined)} showClose={false}>
      <h2>För få recept att välja mellan</h2>
      <ShortageMessage shortage={shortage} hasPrevious={state.proposals.length>0} hasMenu={state.meals.length>0}/>
      <div className="dialog-actions">
        <button className="secondary" onClick={()=>setShortage(undefined)}>Stäng</button>
        <button className="primary" onClick={()=>navigate('settings')}>Ändra inställningar</button>
      </div>
    </Modal>}
    {notice&&<div className="toast" role="status"><CircleCheck size={19}/>{notice}</div>}
    {recipe&&openProposal&&!openProposal.recipe.externalUnavailable&&<RecipeDialog key={recipe.id} p={openProposal} initial={recipe.portions} state={state} busy={busy} run={run} close={()=>setRecipe(undefined)}/>}
  </div>
}

createRoot(document.getElementById('root')!).render(<App/>)
if(import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load',()=>{void navigator.serviceWorker.register('./sw.js').catch(()=>undefined)})
}
