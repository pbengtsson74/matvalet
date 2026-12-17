import { classifyRestrictions } from '../_shared/catalog/catalog.ts'
import { finalizedGroups, planRecipes, RecipeSelectionError } from '../_shared/catalog/planner.ts'
import { noticeMessage } from '../_shared/schedule.ts'
import type { Recipe } from '../_shared/domain.ts'
import { collectPrices } from '../_shared/primat.ts'
import type { PriceBook } from '../_shared/pricing.ts'
import { createClient } from '@supabase/supabase-js'
import { corsHeaders } from '@supabase/supabase-js/cors'
import { fallback } from '../_shared/recipes.ts'
import type { Claim } from '../_shared/claim.ts'
import { receptApiCacheHours, receptApiClient, ReceptApiError, receptApiRetention } from '../_shared/receptapi.ts'

const url = Deno.env.get('SUPABASE_URL')!
const stagingCatalogOnly = new URL(url).hostname === 'xwuuwqkiqlntxjepmawg.supabase.co'
const allowedOrigin = stagingCatalogOnly ? 'https://pbengtsson74.github.io' : Deno.env.get('MATVALET_ORIGIN')
const service = createClient(url,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}})
const primat = !stagingCatalogOnly && Deno.env.get('MATVALET_PRIMAT_ENABLED')==='true' ? Deno.env.get('PRIMAT_API_KEY')??'' : ''

const cronSecret = Deno.env.get('MATVALET_CRON_SECRET') ?? ''
const vapidPublic = Deno.env.get('MATVALET_VAPID_PUBLIC') ?? ''
const vapidPrivate = Deno.env.get('MATVALET_VAPID_PRIVATE') ?? ''
const vapidSubject = Deno.env.get('MATVALET_VAPID_SUBJECT') ?? ''
const retention = receptApiRetention(Deno.env.get('RECEPTAPI_RETENTION_DAYS'))
const cacheHours = receptApiCacheHours(Deno.env.get('RECEPTAPI_CACHE_HOURS'))
const receptKey = Deno.env.get('RECEPTAPI_KEY') ?? ''
const receptEnabled = !!retention && !!receptKey && Deno.env.get('RECEPTAPI_RETENTION_READY')==='true'
const receptApi = receptApiClient(receptKey,async pool=>(await service.rpc('mat_receptapi_reserve',{pool})).data===true)
async function maintainReceptApi() {
  const {error:cleanupError}=await service.rpc(
    'mat_receptapi_cleanup',{purge_all:!receptEnabled}
  )
  if(cleanupError) {
    console.error('ReceptAPI: initial cleanup failed')
    return
  }
  if(!receptEnabled) return

  const {data:since,error:beginError}=await service.rpc(
    'mat_receptapi_begin_maintenance'
  )
  if(beginError) {
    console.error('ReceptAPI: maintenance start failed')
    return
  }
  if(typeof since!=='string') return

  try {
    const removed=await receptApi.removed(since)
    const {error}=await service.rpc(
      'mat_receptapi_cleanup',{removed,complete:true}
    )
    if(error) {
      console.error('ReceptAPI: maintenance completion failed')
      return
    }
    const ready=await service.rpc('mat_receptapi_ready')
    if(ready.error||ready.data!==true) {
      console.error('ReceptAPI: readiness verification failed')
      return
    }
    console.info('ReceptAPI: maintenance completed')
  } catch(error) {
    if(error instanceof ReceptApiError) {
      console.error('ReceptAPI: HTTP or validation status',error.status)
      if(error.status===401) {
        const {error:purgeError}=await service.rpc(
          'mat_receptapi_cleanup',{purge_all:true}
        )
        if(purgeError) console.error('ReceptAPI: purge failed')
      }
    } else if(error instanceof Error) {
      const kind=['TimeoutError','AbortError','TypeError','SyntaxError']
        .includes(error.name)?error.name:'UnknownError'
      console.error('ReceptAPI: request failed',kind)
    } else {
      console.error('ReceptAPI: unknown failure')
    }
  }
}

async function externalRecipes(start:string) {
  const end = Date.parse(start)+7*86400000-3600000
  if(!Number.isFinite(end)||end>Date.now()+retention*86400000||!receptEnabled||(await service.rpc('mat_receptapi_ready')).data!==true) return []
  try {
    const recipes=await receptApi.recipes(retention,Math.random,async slug=>{
      const {error}=await service.rpc('mat_receptapi_cleanup',{removed:[slug]})
      if(error) throw new Error('Borttaget recept kunde inte rensas.')
    },cacheHours?{
      read:async term=>(await service.rpc('mat_receptapi_cache_read',{term})).data,
      write:async(term,recipes)=>{await service.rpc('mat_receptapi_cache_write',{term,recipes,hours:cacheHours})},
    }:undefined)
    return recipes.filter(recipe=>Date.parse(recipe.external?.expiresAt??'')>=end)
  } catch(error) {
    if(error instanceof ReceptApiError&&error.status===401) await service.rpc('mat_receptapi_cleanup',{purge_all:true})
    return []
  }
}

async function publish(claim:Claim) {
  const priceRefresh=primat&&!claim.mealLimits?(await service.rpc('mat_claim_price_refresh',{enabled:true})).data:null
  let prices:PriceBook=priceRefresh?.prices??{}
  if(priceRefresh?.lease) {
    try {
      prices=await collectPrices(primat,prices)
      await service.rpc('mat_publish_prices',{token:priceRefresh.lease,data:prices})
    } catch { /* Continue with the last known price book. */ }
  }
  const source = 'reserve'
  let reservePlan: (()=>Recipe[])|undefined
  let recipes:Recipe[]|undefined
  try {
    if(stagingCatalogOnly&&!claim.mealLimits) throw new Error('Katalogens planeringsregler saknas.')
    if(claim.mealLimits){
      const history=finalizedGroups(claim.catalogHistory??[]).groups
      const slots=claim.settings.days.flatMap(day=>Array.from({length:claim.settings.options},(_,slot)=>({day,slot})))
      const plan=(external:Recipe[]=[])=>planRecipes({settings:claim.settings,preferences:claim.prefs,history,favorites:new Set(),
        slots,kept:claim.catalogKept,limits:claim.mealLimits,external}).map(({recipe})=>({
        ...recipe,allergenKeys:classifyRestrictions(recipe).keys,
      }))
      const external=await externalRecipes(claim.start)
      reservePlan=()=>plan()
      try { recipes=plan(external) }
      catch(error) { if(!external.length) throw error; recipes=reservePlan() }
    }
    recipes ??= fallback(claim.settings,claim.prefs,claim.history,claim.start,prices,claim.randomize)
  } catch (problem) {
    const message = problem instanceof RecipeSelectionError&&problem.shortage.cause.kind==='frequency'
      ?'Det finns för få recept som passar hushållets matpreferenser och närliggande matsedlar.'
      :'Det finns för få recept som matchar inställningarna. Kontrollera matdagar, tillagningstid och matpreferenser.'
    await service.rpc('mat_publish',{lease_id:claim.lease,origin:'reserve',config:claim.settings,recipes_json:[],failure:message})
    return {status:200,body:{status:'waiting',error:message}}
  }
  const store=(batch:Recipe[])=>{
    const options=claim.settings.options
    const ordered=claim.settings.budget?claim.settings.days.flatMap((_,index)=>batch
      .slice(index*options,(index+1)*options).sort((a,b)=>Number(b.price<=35)-Number(a.price<=35))):batch
    return service.rpc('mat_publish',{lease_id:claim.lease,origin:source,config:claim.settings,recipes_json:ordered})
  }
  let published = await store(recipes)
  if(published.error&&recipes.some(recipe=>recipe.external)&&reservePlan){
    try {recipes=reservePlan();published=await store(recipes)} catch { /* Report the original failure below. */ }
  }
  if (published.error) {
    const message=published.error.code==='P0001'?published.error.message:'Recepten gick inte att spara. Försök igen.'
    await service.rpc('mat_publish',{lease_id:claim.lease,origin:source,config:claim.settings,recipes_json:[],failure:message})
    return {status:409,body:{error:message}}
  }
  return {status:200,body:{status:published.data?'open':'unchanged',source:recipes.some(recipe=>recipe.external)?'receptapi':claim.mealLimits?'catalog':source}}
}

async function deliver(mode:string, actor?:string, endpoint?:string) {
  if(!vapidPublic||!vapidPrivate||!vapidSubject) return 0
  const {default:webPush}=await import('npm:web-push@3.6.7')
  const vapidDetails={subject:vapidSubject,publicKey:vapidPublic,privateKey:vapidPrivate}
  webPush.setVapidDetails(vapidSubject,vapidPublic,vapidPrivate)
  const app = new URL(Deno.env.get('MATVALET_APP_URL')!)
  const {data,error}=await service.rpc('mat_notice_delivery_targets',{mode,actor:actor??null,selected_endpoint:endpoint??null})
  if(error) throw new Error('Notiser kunde inte hämtas.')
  let sent=0
  if(!Array.isArray(data)) return sent
  for(let offset=0;offset<data.length;offset+=10) {
    const results=await Promise.all(data.slice(offset,offset+10).map(async row=>{
      const message = row.kind==='test'?{title:'Testnotis från Matvalet',body:'Notiser fungerar på den här enheten.',view:'vote'}:noticeMessage(row.kind,row.remaining,row.ready)
      const link=new URL(app)
      link.searchParams.set('week',row.start_on)
      link.hash=message.view
      try {
        const allowed=await service.rpc('mat_notice_delivery_allowed',{recipient:row.recipient,target_family:row.family,device:row.subscription})
        if(allowed.data!==true) return false
        await webPush.sendNotification(row.subscription,JSON.stringify({...message,url:link.href}),{vapidDetails,TTL:120,timeout:3500})
        return true
      } catch (error) {
        const code=(error as {statusCode?:number}).statusCode
        if(code===404||code===410) await service.rpc('mat_remove_push_device',{value:row.subscription})
        return false
      }
    }))
    sent+=results.filter(Boolean).length
  }
  return sent
}

Deno.serve(async request=>{
  const origin=request.headers.get('origin')
  const cors={...corsHeaders,'Access-Control-Allow-Origin':allowedOrigin??'*','Access-Control-Allow-Methods':'POST, OPTIONS','Vary':'Origin'}
  const reply=(status:number,body:unknown)=>Response.json(body,{status,headers:cors})
  if(allowedOrigin&&origin&&origin!==allowedOrigin) return reply(403,{error:'Okänd webbplats.'})
  if(request.method==='OPTIONS') return new Response(null,{status:204,headers:cors})
  if(request.method!=='POST') return reply(405,{error:'Ogiltig metod.'})
  const body=await request.json().catch(()=>({}))
  if(body?.mode==='tick'||body?.mode==='ready-cron') {
    if(!cronSecret||request.headers.get('x-matvalet-cron')!==cronSecret) return reply(401,{error:'Obehörigt anrop.'})
    if(body.mode==='tick') {
      try { await maintainReceptApi() } catch { /* Notification delivery is independent. */ }
    }
    try {return reply(200,{sent:await deliver(body.mode==='tick'?'tick':'ready')})}
    catch {return reply(503,{error:'Notiser kunde inte behandlas.'})}
  }
  const authorization=request.headers.get('authorization')
  if(!authorization?.startsWith('Bearer ')) return reply(401,{error:'Logga in för att fortsätta.'})
  const {data:{user},error:authError}=await service.auth.getUser(authorization.slice(7))
  if(authError||!user) return reply(401,{error:'Logga in för att fortsätta.'})
  const active=await service.rpc('mat_active_actor',{actor:user.id})
  if(active.data!==true) return reply(active.error?503:403,{error:active.error?'Medlemskapet kunde inte kontrolleras.':'Anslut till ett hushåll först.'})
  if(body?.mode==='config') return reply(200,{publicKey:vapidPrivate&&vapidSubject&&Deno.env.get('MATVALET_APP_URL')?vapidPublic:''})
  if(body?.mode==='ready'||body?.mode==='test') {
    if(body.mode==='test') {
      const allowed=await service.rpc('mat_claim_test_notice',{actor:user.id})
      if(!allowed.data) return reply(429,{error:'Vänta en minut innan nästa test.'})
    }
    try {
      const sent=await deliver(body.mode,user.id,typeof body.endpoint==='string'?body.endpoint:null)
      return reply(body.mode==='test'&&!sent?409:200,{sent})
    } catch {return reply(503,{error:'Notiser kunde inte behandlas.'})}
  }
  if(body?.manual!==true||body.change!==undefined) return reply(400,{error:'Veckans matförslag kan bara skapas en gång.'})
  const requested=body.requested??null
  if(requested!==null&&(typeof requested!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(requested))) return reply(400,{error:'Ogiltig planeringsvecka.'})
  const {data,error}=await service.rpc('mat_claim_for_week',{
    actor:user.id,manual:true,has_ai:false,requested,scheduled:false,
  })
  if(error) return reply(403,{error:error.code==='P0001'?error.message:'Du har inte behörighet att skapa förslag.'})
  if(!data) return reply(409,{error:'Veckans förslag kan inte skapas just nu. Kontrollera veckans status.'})
  const result=await publish(data as Claim)
  return reply(result.status,result.body)
})
