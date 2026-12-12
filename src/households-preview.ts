import { previewHousehold, previewViewer as viewer, previewViewerKey as viewerKey, storagePrefix } from './runtime'

export interface PendingInvite {id:string;email:string;kind:'member'|'household';expires:string}
interface DemoHousehold {name:string;admin:string;adminId?:string;guest?:{id:string;name:string;email:string}}
interface DemoInvite extends PendingInvite {token:string;household:number;used?:boolean}
interface Registry {homes:Record<number,DemoHousehold>;invites:DemoInvite[]}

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
const live=(invite:DemoInvite)=>(invite.kind==='member'||invite.kind==='household')&&!invite.used&&Date.parse(invite.expires)>Date.now()

export function previewHome() {return read().homes[previewHousehold]}
export function previewViewerActive() {
  const seat=viewer()
  const home=previewHome()
  return !!home&&(seat?seat.household===previewHousehold&&(home.adminId===seat.id||home.guest?.id===seat.id):!home.adminId)
}
export function previewIsAdmin() {
  const seat=viewer()
  const home=previewHome()
  return !!home&&(seat?seat.household===previewHousehold&&home.adminId===seat.id:!home.adminId)
}
export function dropPreviewViewer() {sessionStorage.removeItem(viewerKey)}
export function previewPendingInvites():PendingInvite[] {
  return read().invites.filter(invite=>invite.household===previewHousehold&&live(invite))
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
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||kind!=='member'&&kind!=='household') throw new Error('Kontrollera e-postadressen.')
      if(kind==='member'&&home.guest) throw new Error('Hushållet har redan två medlemmar.')
      if(kind==='household'&&Object.keys(state.homes).length>=10) throw new Error('Matvalet har nått gränsen på tio hushåll.')
      const token=Array.from(crypto.getRandomValues(new Uint8Array(24)),byte=>byte.toString(16).padStart(2,'0')).join('')
      const id=crypto.randomUUID()
      state.invites=state.invites.filter(i=>i.household!==previewHousehold||i.email!==email||i.kind!==kind||i.used)
      state.invites.push({token,id,email,kind,household:previewHousehold,expires:new Date(Date.now()+72*36e5).toISOString()})
      return {token,inviteId:id}
    }
    if(action==='revokeHouseholdInvite'){
      const invite=state.invites.find(i=>i.id===data.inviteId&&i.household===previewHousehold&&live(i))
      if(!invite) throw new Error('Inbjudan är inte längre aktiv.')
      invite.used=true
    } else if(action==='removeHouseholdMember'){
      if(!home.guest||data.memberId!==home.guest.id||data.confirmed!==true) throw new Error('Bekräfta borttagningen av medlemmen.')
      const email=home.guest.email
      for(const invite of state.invites) if(invite.household===previewHousehold&&invite.email===email) invite.used=true
      delete home.guest
    } else throw new Error('Okänd hushållsåtgärd.')
    return {}
  })
}

export interface InvitationDetails {kind:PendingInvite['kind'];email:string;family:string}

export function previewInvitation(token:string):InvitationDetails|undefined {
  const state=read()
  const invite=state.invites.find(invite=>invite.token===token&&live(invite))
  const home=invite&&state.homes[invite.household]
  if(invite&&home) return {kind:invite.kind,email:invite.email,family:home.name}
}

export async function acceptPreviewInvite(token:string,name:string,family:string) {
  return transact(state=>{
    const invite=state.invites.find(i=>i.token===token&&live(i)&&state.homes[i.household])
    if(!invite) throw new Error('Inbjudan är ogiltig eller har gått ut.')
    if(!name.trim()||name.trim().length>40) throw new Error('Ange ett visningsnamn med 1–40 tecken.')
    let household=invite.household
    if(invite.kind==='member'){
      const home=state.homes[household]
      if(home.guest) throw new Error('Hushållet har redan två medlemmar.')
      const id=crypto.randomUUID()
      home.guest={id,name:name.trim(),email:invite.email}
      sessionStorage.setItem(viewerKey,JSON.stringify({household,id}))
    } else {
      if(Object.keys(state.homes).length>=10) throw new Error('Matvalet har nått gränsen på tio hushåll.')
      if(!family.trim()||family.trim().length>50) throw new Error('Ange ett hushållsnamn med 1–50 tecken.')
      household=Math.max(...Object.keys(state.homes).map(Number))+1
      const id=crypto.randomUUID()
      state.homes[household]={name:family.trim(),admin:name.trim(),adminId:id}
      sessionStorage.setItem(viewerKey,JSON.stringify({household,id}))
    }
    invite.used=true
    return household
  })
}
