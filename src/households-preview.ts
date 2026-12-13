import { exampleKeyForHousehold, scheduleKeyForHousehold, previewHousehold, previewViewer as viewer, previewViewerKey as viewerKey, storagePrefix } from './runtime'

export interface PendingInvite {id:string;email:string;kind:'member'|'household';expires:string}
interface DemoHousehold {inactive?:boolean;name:string;admin:string;adminId?:string;guest?:{id:string;name:string;email:string}}
export interface SystemOverview {
  households:{id:string;name:string;members:number;active:boolean;protected:boolean;people:{id:string;name:string;role:'admin'|'member'}[]}[]
  activeMembers:number
  invitations:{id:string;email:string;expires:string;status:'pending'|'accepted'|'revoked'|'expired'}[]
}
interface DemoInvite extends PendingInvite {token:string;household:number|null;used?:boolean;revoked?:boolean}

export const systemLifecycleActions=['systemDeactivate','systemReactivate','systemDelete','systemRemoveMember'] as const
type LifecycleAction=typeof systemLifecycleActions[number]
export function isSystemLifecycle(action:string):action is LifecycleAction {
  return systemLifecycleActions.some(value=>value===action)
}
interface Registry {nextHousehold?:number;audit?:{at:string;actor:string;action:string;targetId:string}[];homes:Record<number,DemoHousehold>;invites:DemoInvite[]}

const registryKey=storagePrefix+'-household-simulation'
const seed=():Registry=>({
  homes:{
    1:{name:'Bengtssons',admin:'Du',guest:{id:'guest',name:'Familjemedlem',email:'medlem@example.test'}},
    2:{name:'Testhushåll 2',admin:'Du',guest:{id:'guest',name:'Familjemedlem',email:'medlem2@example.test'}},
  },invites:[],
})

function read():Registry {
  const saved=localStorage.getItem(registryKey)
  try {return saved?JSON.parse(saved) as Registry:seed()} catch {return seed()}
}
function save(value:Registry) {localStorage.setItem(registryKey,JSON.stringify(value))}
function inviteStatus(invite:DemoInvite):SystemOverview['invitations'][number]['status'] {
  if(invite.revoked) return 'revoked'
  if(invite.used) return 'accepted'
  if(invite.kind==='household'&&invite.household!==null) return 'revoked'
  return Date.parse(invite.expires)>Date.now()?'pending':'expired'
}
const live=(invite:DemoInvite)=>inviteStatus(invite)==='pending'
const countMembers=(household:DemoHousehold)=>1+Number(!!household.guest)
const activeHomes=(state:Registry)=>Object.values(state.homes).filter(home=>!home.inactive)
const activeCount=(state:Registry)=>activeHomes(state).reduce((total,home)=>total+countMembers(home),0)
function checkCapacity(state:Registry) {
  if(Object.keys(state.homes).length>=15) throw new Error('Matvalet har nått lagringsgränsen på femton hushåll.')
  if(activeHomes(state).length>=10) throw new Error('Matvalet har nått gränsen på tio hushåll.')
}

function removePreviewMember(state:Registry,home:DemoHousehold,household:number,memberId:unknown,confirmed:unknown) {
  if(!home.guest||memberId!==home.guest.id||confirmed!==true) throw new Error('Endast en vanlig medlem i det här hushållet kan tas bort. Bekräfta borttagningen.')
  const email=home.guest.email
  for(const invite of state.invites) if(invite.household===household&&invite.email===email&&live(invite)) invite.revoked=true
  localStorage.removeItem(scheduleKeyForHousehold(household)+'-notices-'+home.guest.id)
  delete home.guest
}

function clearPreviewHousehold(household:number) {
  const schedule=scheduleKeyForHousehold(household)
  for(const key of Object.keys(localStorage)) if(key===schedule||key.startsWith(schedule+'-notices-')) localStorage.removeItem(key)
  localStorage.removeItem(exampleKeyForHousehold(household))
}

export function previewHouseholdInactive() {return !!previewHome()?.inactive}

const createPreviewToken=()=>Array.from(crypto.getRandomValues(new Uint8Array(24)),byte=>byte.toString(16).padStart(2,'0')).join('')
const validEmail=(email:string)=>email.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)

export function previewIsSystemAdmin() {
  return previewHousehold===1&&!viewer()&&previewIsAdmin()
}


export function previewHome() {return read().homes[previewHousehold]}
export function previewViewerActive() {
  const seat=viewer()
  const home=previewHome()
  return !!home&&!home.inactive&&(seat?seat.household===previewHousehold&&(home.adminId===seat.id||home.guest?.id===seat.id):!home.adminId)
}
export function previewIsAdmin() {
  const seat=viewer()
  const home=previewHome()
  return !!home&&!home.inactive&&(seat?seat.household===previewHousehold&&home.adminId===seat.id:!home.adminId)
}
export function dropPreviewViewer() {sessionStorage.removeItem(viewerKey)}
export function previewPendingInvites():PendingInvite[] {
  return read().invites.filter(invite=>invite.kind==='member'&&invite.household===previewHousehold&&live(invite))
    .map(({id,email,kind,expires})=>({id,email,kind,expires}))
}

function transact<T>(callback:(state:Registry)=>T):Promise<T> {
  const run=()=>{
    const state=read()
    const result=callback(state)
    save(state)
    return result
  }
  return navigator.locks?navigator.locks.request(registryKey,run):Promise.resolve().then(run)
}
export async function previewSystemCommand(action:string,data:Record<string,unknown>,removeMemberData?:(household:number)=>void) {
  if(!previewIsSystemAdmin()) throw new Error('Bara systemadministratören kan göra det.')
  if(action==='systemOverview'){
    const state=read()
    return {system:{
      households:Object.entries(state.homes).map(([id,home])=>{
        let name=home.admin
        try {name=JSON.parse(localStorage.getItem(exampleKeyForHousehold(Number(id)))??'null')?.name??name} catch { /* use the registry name */ }
        return {id,name:home.name,members:countMembers(home),active:!home.inactive,protected:id==='1',
          people:[{id:home.adminId??'you',name,role:'admin' as const},
            ...(home.guest?[{id:home.guest.id,name:home.guest.name,role:'member' as const}]:[])]}
      }),
      activeMembers:activeCount(state),
      invitations:state.invites.filter(invite=>invite.kind==='household').reverse().map(invite=>({
        id:invite.id,email:invite.email,expires:invite.expires,status:inviteStatus(invite),
      })),
    }}
  }
  return transact(state=>{
    if(isSystemLifecycle(action)){
      const household=Number(data.householdId)
      const home=state.homes[household]
      if(!home) throw new Error('Hushållet kunde inte hittas.')
      if(household===1) throw new Error('Systemadministratörens eget hushåll hanteras via de vanliga hushållsinställningarna.')
      if(action==='systemReactivate'){
        if(!home.inactive) throw new Error('Hushållet är redan aktivt.')
        if(activeHomes(state).length>=10||activeCount(state)+countMembers(home)>20) throw new Error('Återaktivering skulle överskrida den aktiva kapaciteten.')
        delete home.inactive
      } else if(action==='systemDeactivate'){
        if(home.inactive||data.confirmed!==true) throw new Error('Bekräfta inaktiveringen av det aktiva hushållet.')
        home.inactive=true
        for(const row of state.invites) if(row.household===household&&live(row)) row.revoked=true
      } else if(action==='systemDelete'){
        if(!home.inactive||data.confirmation!==home.name) throw new Error('Inaktivera hushållet och skriv dess exakta namn för att radera det.')
        state.nextHousehold??=Math.max(...Object.keys(state.homes).map(Number))+1
        delete state.homes[household]
        state.invites=state.invites.filter(row=>row.household!==household)
        clearPreviewHousehold(household)
      } else {
        removePreviewMember(state,home,household,data.memberId,data.confirmed)
        removeMemberData?.(household)
      }
      state.audit=[...(state.audit??[]),{at:new Date().toISOString(),actor:'preview-owner',action,
        targetId:action==='systemRemoveMember'?String(data.memberId):String(household)}].slice(-1000)
      return {}
    }
    if(action==='systemRevoke'){
      const invite=state.invites.find(row=>row.kind==='household'&&row.id===data.inviteId&&live(row))
      if(!invite) throw new Error('Inbjudan är inte längre aktiv.')
      invite.revoked=true
      return {}
    }
    if(action!=='systemInvite') throw new Error('Okänd systemåtgärd.')
    checkCapacity(state)
    if(activeCount(state)>=20) throw new Error('Matvalet har nått gränsen på tjugo aktiva medlemmar.')
    const email=String(data.email??'').trim().toLowerCase()
    if(!validEmail(email)) throw new Error('Kontrollera e-postadressen.')
    for(const invite of state.invites) if(invite.kind==='household'&&invite.email===email&&live(invite)) invite.revoked=true
    const token=createPreviewToken()
    const id=crypto.randomUUID()
    state.invites.push({token,id,email,kind:'household',household:null,expires:new Date(Date.now()+72*36e5).toISOString()})
    return {token,inviteId:id}
  })
}

export async function previewHouseholdCommand(action:string,data:Record<string,unknown>) {
  return transact(state=>{
    const home=state.homes[previewHousehold]
    if(!home||!previewIsAdmin()) throw new Error('Bara hushållets administratör kan hantera inbjudningar.')
    if(action==='renameHousehold'){
      const name=typeof data.name==='string'?data.name.trim():''
      if(!name||name.length>50) throw new Error('Ange ett hushållsnamn med 1–50 tecken.')
      home.name=name
      return {}
    }
    if(action==='householdInvite'){
      const email=String(data.email??'').trim().toLowerCase()
      const kind=data.kind
      if(kind!=='member') throw new Error('Använd Systemadministration för att bjuda in ett nytt hushåll.')
      if(!validEmail(email)) throw new Error('Kontrollera e-postadressen.')
      if(home.guest) throw new Error('Hushållet har redan två medlemmar.')
      if(activeCount(state)>=20) throw new Error('Matvalet har nått gränsen på tjugo aktiva medlemmar.')
      const token=createPreviewToken()
      const id=crypto.randomUUID()
      state.invites=state.invites.filter(i=>i.household!==previewHousehold||i.email!==email||i.kind!==kind||i.used)
      state.invites.push({token,id,email,kind,household:previewHousehold,expires:new Date(Date.now()+72*36e5).toISOString()})
      return {token,inviteId:id}
    }
    if(action==='revokeHouseholdInvite'){
      const invite=state.invites.find(i=>i.id===data.inviteId&&i.kind==='member'&&i.household===previewHousehold&&live(i))
      if(!invite) throw new Error('Inbjudan är inte längre aktiv.')
      invite.revoked=true
    } else if(action==='removeHouseholdMember'){
      removePreviewMember(state,home,previewHousehold,data.memberId,data.confirmed)
    } else throw new Error('Okänd hushållsåtgärd.')
    return {}
  })
}

export interface InvitationDetails {kind:PendingInvite['kind'];email:string;family:string}

export function previewInvitation(token:string):InvitationDetails|undefined {
  const state=read()
  const invite=state.invites.find(invite=>invite.token===token&&live(invite))
  if(invite?.kind==='household') return {kind:invite.kind,email:invite.email,family:''}
  const home=invite?.household!=null?state.homes[invite.household]:undefined
  if(invite&&home&&!home.inactive) return {kind:invite.kind,email:invite.email,family:home.name}
}

export async function acceptPreviewInvite(token:string,name:string,family:string) {
  return transact(state=>{
    const invite=state.invites.find(i=>i.token===token&&live(i)&&(i.household===null||(state.homes[i.household]&&!state.homes[i.household].inactive)))
    if(!invite) throw new Error('Inbjudan är ogiltig eller har gått ut.')
    if(!name.trim()||name.trim().length>40) throw new Error('Ange ett visningsnamn med 1–40 tecken.')
    if(activeCount(state)>=20) throw new Error('Matvalet har nått gränsen på tjugo aktiva medlemmar.')
    if(invite.kind==='member'&&invite.household!==null){
      const household=invite.household
      const home=state.homes[household]
      if(home.guest) throw new Error('Hushållet har redan två medlemmar.')
      const id=crypto.randomUUID()
      home.guest={id,name:name.trim(),email:invite.email}
      sessionStorage.setItem(viewerKey,JSON.stringify({household,id}))
      invite.used=true
      return household
    }
    checkCapacity(state)
    if(!family.trim()||family.trim().length>50) throw new Error('Ange ett hushållsnamn med 1–50 tecken.')
    const household=state.nextHousehold??Math.max(...Object.keys(state.homes).map(Number))+1
    state.nextHousehold=household+1
    const id=crypto.randomUUID()
    state.homes[household]={name:family.trim(),admin:name.trim(),adminId:id}
    sessionStorage.setItem(viewerKey,JSON.stringify({household,id}))
    invite.used=true
    invite.household=household
    return household
  })
}
