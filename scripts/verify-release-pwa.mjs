import http from 'node:http'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
import { chromium } from '@playwright/test'

const [before, after]=process.argv.slice(2)
const manifest=async base=>JSON.parse(await readFile(path.join(base,'manifest.webmanifest'),'utf8'))
const origin='http://127.0.0.1:4189/matvalet/'
const old=await manifest(before), current=await manifest(after)
assert.equal(old.name,'Bengtssons Matval')
assert.equal(current.name,'Matvalet')
assert.notDeepEqual(await readFile(path.join(before,'icon-192.png')),await readFile(path.join(after,'icon-192.png')))
for(const field of ['id','scope','start_url']) assert.equal(new URL(old[field],origin).href,new URL(current[field],origin).href)
let upgraded=false
const server=http.createServer(async(req,res)=>{
  const relative=new URL(req.url,origin).pathname.slice('/matvalet/'.length)||'index.html'
  try {
    const file=await readFile(path.join(upgraded?after:before,relative))
    const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json'}
    res.setHeader('content-type',types[path.extname(relative)]??'application/octet-stream')
    res.end(file)
  } catch {res.writeHead(404).end()}
})
await new Promise(resolve=>server.listen(4189,'127.0.0.1',resolve))
const browser=await chromium.launch({executablePath:process.env.MATVALET_CHROMIUM,args:['--no-sandbox']})
try {
  const ctx=await browser.newContext()
  const user={id:'8beeeb63-e7eb-49cb-8d42-48a5fcfeebe3',email:'syntetisk@example.invalid',aud:'authenticated',role:'authenticated'}
  const expires=Math.floor(Date.now()/1000)+3600
  const token=[{alg:'HS256',typ:'JWT'},{sub:user.id,exp:expires,role:user.role}].map(part=>Buffer.from(JSON.stringify(part)).toString('base64url')).join('.')+'.c3ludGhldGlj'
  const session={access_token:token,refresh_token:'synthetic-refresh',expires_at:expires,expires_in:3600,token_type:'bearer',user}
  const key='sb-dazdyggyimbwgibmdjio-auth-token'
  let snapshots=0
  await ctx.route('**/*',route=>{
    const url=new URL(route.request().url())
    if(url.origin===new URL(origin).origin) return route.continue()
    if(url.hostname!=='dazdyggyimbwgibmdjio.supabase.co') return route.abort()
    if(url.pathname==='/auth/v1/user') return route.fulfill({json:user})
    if(url.pathname==='/rest/v1/rpc/mat_snapshot'){
      snapshots++
      return route.fulfill({json:{family:null}})
    }
    return route.abort()
  })
  await ctx.addInitScript(({key,session})=>{
    if(location.hostname!=='127.0.0.1'||localStorage.getItem('release-upgrade-seeded')) return
    localStorage.setItem('release-upgrade-seeded','true')
    localStorage.setItem(key,JSON.stringify(session))
    localStorage.setItem('matvalet-theme','dark')
  },{key,session})
  let page=await ctx.newPage()
  await page.goto(origin)
  await page.evaluate(async()=>{await navigator.serviceWorker.ready; await caches.open('bengtssons-preview-preserved'); await caches.open('staging-matvalet-preserved')})
  const original=await page.evaluate(()=>caches.keys())
  assert(original.some(k=>k.startsWith('matvalet-')))
  await page.waitForFunction(()=>document.documentElement.dataset.theme==='dark')
  assert(snapshots>0)
  const previousSnapshots=snapshots
  upgraded=true
  await page.evaluate(async()=>{
    const reg=await navigator.serviceWorker.ready
    await reg.update()
    if(reg.waiting) return
    const worker=reg.installing
    if(worker&&worker.state!=='installed') await new Promise(resolve=>worker.addEventListener('statechange',()=>{if(worker.state==='installed'||worker.state==='activated') resolve()}))
  })
  await page.close()
  page=await ctx.newPage()
  await page.goto(origin)
  await page.waitForFunction(async keys=>{
    const names=await caches.keys()
    return names.includes('bengtssons-preview-preserved')&&names.some(name=>name.startsWith('matvalet-')&&!keys.includes(name))
      && !names.some(name=>name.startsWith('matvalet-')&&keys.includes(name))
  },original)
  await page.waitForFunction(()=>document.documentElement.dataset.theme==='dark')
  assert.deepEqual(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),key),session)
  assert((await page.evaluate(()=>caches.keys())).includes('staging-matvalet-preserved'))
  await page.waitForFunction(()=>Boolean(navigator.serviceWorker.controller))
  assert(snapshots>previousSnapshots)
  console.log('PWA identity, new branding, saved Auth session and theme, service worker migration, and isolated caches verified in Chromium.')
} finally { await browser.close(); server.close() }
