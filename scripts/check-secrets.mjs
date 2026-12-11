import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const signatures = [
  ['privat nyckel', /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/],
  ['Google API-nyckel', /AIza[\w-]{35}/],
  ['Supabase servernyckel', /sb_secret_[\w-]{16,}/],
  ['Supabase service role JWT', /eyJ[\w-]+\.eyJ[\w-]{25,}\.[\w-]{32,}/],
  ['GitHub-token', /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})\b/],
  ['Cloudflare-token', /CLOUDFLARE_AI_TOKEN\s*[:=]\s*['"]?[A-Za-z0-9_-]{30,}\b/i],
  ['Supabase personal access token', /\bsbp_[a-f0-9]{40}\b/i],
]
function files(path) {
  const ignored = new Set(['.git','node_modules','dist','test-results','playwright-report'])
  return readdirSync(path,{withFileTypes:true}).flatMap(entry=>{
    if(ignored.has(entry.name)) return []
    const child=join(path,entry.name)
    return entry.isDirectory()?files(child):entry.isFile()?[child]:[]
  })
}
for(const file of [...files('.'),...(process.argv.includes('--dist')?files('dist'):[])]){
  if(/\.(png|webp|ico|woff2?)$/.test(file)) continue
  const content=readFileSync(file,'utf8')
  for(const [name,pattern] of signatures){
    if(pattern.test(content)){
      console.error(file+': misstänkt '+name)
      process.exitCode=1
    }
  }
}
