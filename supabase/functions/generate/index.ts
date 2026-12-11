import { createClient } from '@supabase/supabase-js'
import { corsHeaders } from '@supabase/supabase-js/cors'
import { fallback } from '../_shared/recipes.ts'
import { generateWithAI, type Claim } from '../_shared/ai.ts'

const allowedOrigin = Deno.env.get('MATVALET_ORIGIN')
const url = Deno.env.get('SUPABASE_URL')!
const service = createClient(url,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}})
const account = Deno.env.get('CLOUDFLARE_ACCOUNT_ID') ?? ''
const token = Deno.env.get('CLOUDFLARE_AI_TOKEN') ?? ''

Deno.serve(async request=>{
  const origin = request.headers.get('origin')
  const cors = {...corsHeaders,'Access-Control-Allow-Origin':allowedOrigin ?? '*','Access-Control-Allow-Methods':'POST, OPTIONS','Vary':'Origin'}
  const reply = (status: number, body: unknown) => Response.json(body,{status,headers:cors})
  if (allowedOrigin && origin && origin!==allowedOrigin) return reply(403,{error:'Okänd webbplats.'})
  if (request.method==='OPTIONS') return new Response(null,{status:204,headers:cors})
  if (request.method!=='POST') return reply(405,{error:'Ogiltig metod.'})
  const authorization = request.headers.get('authorization')
  if (!authorization?.startsWith('Bearer ')) return reply(401,{error:'Logga in för att fortsätta.'})
  const {data:{user},error:authError} = await service.auth.getUser(authorization.slice(7))
  if (authError || !user) return reply(401,{error:'Logga in för att fortsätta.'})
  const body = await request.json().catch(()=>({}))
  const {data,error} = await service.rpc('mat_claim',{actor:user.id,manual:body?.manual===true,has_ai:/^[a-f0-9]{32}$/i.test(account)&&!!token})
  if (error) return reply(403,{error:'Du har inte behörighet att skapa förslag.'})
  if (!data) return reply(200,{status:'unchanged'})
  const claim = data as Claim
  let source = 'reserve'
  let recipes
  try {
    if (claim.useAI) {
      try { recipes = await generateWithAI(claim,{account,token}); source='ai' } catch { /* use the curated collection */ }
    }
    recipes ??= fallback(claim.settings,claim.prefs,claim.history,claim.start)
  } catch {
    const message = 'Det finns för få recept som matchar inställningarna. Kontrollera matdagar, tillagningstid och matpreferenser.'
    await service.rpc('mat_publish',{lease_id:claim.lease,origin:'reserve',config:claim.settings,recipes_json:[],failure:message})
    return reply(200,{status:'waiting',error:message})
  }
  const published = await service.rpc('mat_publish',{lease_id:claim.lease,origin:source,config:claim.settings,recipes_json:recipes})
  if (published.error) {
    await service.rpc('mat_publish',{lease_id:claim.lease,origin:source,config:claim.settings,recipes_json:[],failure:'Recepten gick inte att spara. Försök igen.'})
    return reply(500,{error:'Recepten gick inte att spara.'})
  }
  return reply(200,{status:published.data?'open':'unchanged',source})
})
