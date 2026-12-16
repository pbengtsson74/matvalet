import { readdir,readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { claim, makeDb, newUser, publish, query, read, rpc, type Claim } from './db.ts'

const db=await makeDb()
const staged=new URL('../supabase/staged/',import.meta.url)
for(const name of (await readdir(staged)).filter(file=>file.endsWith('.sql')).sort()) {
  await db.exec(await readFile(new URL(name,staged),'utf8'))
}
const refreshTokens=new Map<string,string>()
const users=new Map<string,{id:string;password:string}>()
createServer(async(req,res)=>{
  res.setHeader('content-type','application/json')
  res.setHeader('access-control-allow-origin','*')
  res.setHeader('access-control-allow-methods','GET,POST,OPTIONS')
  res.setHeader('access-control-allow-headers',req.headers['access-control-request-headers']??'*')
  const respond=(status:number,result:unknown)=>{res.statusCode=status;res.end(JSON.stringify(result))}
  if(req.method==='OPTIONS') return respond(204,{})
  const url=new URL(req.url??'/','http://localhost')
  if(url.pathname==='/health') return respond(200,{})
  const parts:Buffer[]=[]
  for await(const part of req) parts.push(part)
  const body=parts.length?JSON.parse(Buffer.concat(parts).toString()):{}
  const encoded = req.headers.authorization?.slice(7)??''
  let actor:string|undefined
  try {actor=JSON.parse(Buffer.from(encoded.split('.')[1],'base64url').toString()).sub} catch { /* anonymous request */ }
  const account=Array.from(users.values()).find(u=>u.id===actor)
  try {
    if(url.pathname==='/auth/v1/signup'||url.pathname==='/auth/v1/token'){
      if(url.pathname==='/auth/v1/signup'){
        const id=await newUser(db,body.email)
        users.set(body.email,{id,password:body.password})
      }
      const refresh=url.searchParams.get('grant_type')==='refresh_token'
      const email=refresh?refreshTokens.get(body.refresh_token):body.email
      const user=users.get(email??'')
      if(!user||(!refresh&&user.password!==body.password)) return respond(400,{code:'refresh_token_not_found',msg:'Invalid credentials'})
      const refreshToken=crypto.randomUUID()
      if(refresh) refreshTokens.delete(body.refresh_token)
      refreshTokens.set(refreshToken,email)
      const expiresAt=Math.floor(Date.now()/1000)+3600
      const token='eyJhbGciOiJIUzI1NiJ9.'+Buffer.from(JSON.stringify({sub:user.id,exp:expiresAt,role:'authenticated'})).toString('base64url')+'.mock'
      return respond(200,{access_token:token,token_type:'bearer',refresh_token:refreshToken,expires_in:3600,expires_at:expiresAt,user:{id:user.id,email,aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{}}})
    }
    if(!account||!actor)return respond(401,{code:'PGRST301',message:'Logga in'})
    if(url.pathname==='/auth/v1/logout') return respond(204,{})
    if(url.pathname==='/rest/v1/rpc/mat_snapshot') return respond(200,await read(db,actor,body.requested??undefined))
    if(url.pathname==='/rest/v1/rpc/mat_dinner_history') return respond(200,await query(db,'authenticated',actor,'select public.mat_dinner_history() value'))
    if(url.pathname==='/rest/v1/rpc/mat_archived_plan') return respond(200,await query(db,'authenticated',actor,'select public.mat_archived_plan($1) value',[body.revision]))
    if(url.pathname==='/rest/v1/rpc/mat_command') {
      // Preserve mock bootstrap for the original browser test accounts. App operations use the current RPC.
      const result=['create','invite','join'].includes(body.action)
        ? await db.transaction(async tx=>{
          await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[actor])
          return (await tx.query<{value:unknown}>('select public.mat_command_legacy($1,$2) value',[body.action,body.data])).rows[0].value
        })
        : await rpc(db,actor,body.action,body.data)
      return respond(200,result)
    }
    if(url.pathname==='/functions/v1/generate'){
      if(body.mode) return respond(200,{sent:0})
      const c=body.requested
        ?await query<Claim|null>(db,'service_role',null,
          'select public.mat_claim_week_plan($1,$2,false,$3,false,$4,$5,$6,$7) value',
          [actor,body.manual===true,body.requested,body.change?.day??null,body.change?.slot??null,
            body.change?.exclusions??null,body.change?.replan?.confirmed===true?body.change.replan.ackPurchased:null])
        :await claim(db,actor,body.manual===true)
      if(c)await publish(db,c)
      return respond(200,{status:c?'open':'unchanged'})
    }
    if(url.pathname==='/test/archive'){
      await db.query("update public.weeks set start_on=date_trunc('week',now() at time zone 'Europe/Stockholm')::date-7 where family=(select family from public.members where user_id=$1)",[actor])
      return respond(200,{})
    }
    return respond(404,{})
  } catch (error) {
    return respond(400,{code:'P0001',message:error instanceof Error?error.message:'Test error'})
  }
}).listen(54329,'127.0.0.1')
