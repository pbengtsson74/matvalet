import type {Snapshot} from './api'
import {groceries, type Recipe} from '../supabase/functions/_shared/domain.ts'

export function nextRecipeExpiry(state:Snapshot) {
  return Math.min(...state.proposals.flatMap(({recipe})=>
    recipe.external?[Date.parse(recipe.external.expiresAt) || 0]:[]))
}

function unavailable(recipe:Recipe, now:number) {
  if(recipe.externalUnavailable) return true
  if(!recipe.external) return false
  const expires=Date.parse(recipe.external.expiresAt)
  return !Number.isFinite(expires)||expires<=now
}

export function retainSnapshot(state:Snapshot, now=Date.now()):Snapshot {
  if(!state.proposals.some(({recipe})=>unavailable(recipe,now))) return state
  const proposals=state.proposals.map(proposal=>{
    if(!unavailable(proposal.recipe,now)) return proposal
    const {name,dishGroup}=proposal.recipe
    return {...proposal,recipe:{
      name,dishGroup,externalUnavailable:true,description:'',ingredients:[],steps:[],tags:[],
      minutes:0,portions:1,price:0,lunchbox:null,category:'',
    }}
  })
  const blocked=new Set(proposals.filter(p=>p.recipe.externalUnavailable).map(p=>p.id))
  const votes=Object.fromEntries(Object.entries(state.votes).filter(([,id])=>!blocked.has(id)))
  // Aggregated rows cannot identify their original quantities once the server
  // has already stripped a recipe. Rebuild them from available meals only.
  const previous=new Map(state.items.filter(item=>!item.manual).map(item=>[item.key,item]))
  const items=groceries(state.meals,proposals,state.items.filter(item=>item.manual)).map(item=>{
    if(item.manual) return item
    const saved=previous.get(item.key)
    if(saved?.amount!==item.amount||saved.unit!==item.unit) return item
    return {...item,checked:saved.checked,home:saved.home,deleted:saved.deleted,changed:saved.changed}
  })
  const members=Object.keys(votes).length===Object.keys(state.votes).length?state.members
    :state.members.map(member=>member.id===state.me?{...member,done:false}:member)
  return {...state,proposals,items,votes,members}
}

export function shoppingUsesExternalRecipes(state:Snapshot) {
  const external=state.proposals.filter(p=>p.recipe.external)
  const externalKeys=new Set(groceries(state.meals,external).map(item=>item.key))
  return state.items.some(item=>!item.manual&&!item.deleted&&externalKeys.has(item.key))
}
