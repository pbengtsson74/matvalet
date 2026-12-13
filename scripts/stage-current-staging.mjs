import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import assert from 'node:assert/strict'

const output = process.argv[2]
assert.ok(output, 'Staging behöver en målkatalog.')
const snapshot = JSON.parse(readFileSync('.github/pages/staging-snapshot.json', 'utf8'))
assert.equal(snapshot.origin, 'https://pbengtsson74.github.io/matvalet/staging/')
for (const required of ['index.html','manifest.webmanifest','sw.js']) assert.ok(snapshot.files[required])
for (const [path, expected] of Object.entries(snapshot.files)) {
  assert.match(path, /^(?:(?:assets|food)\/)?[a-zA-Z0-9][a-zA-Z0-9._-]*$/)
  const data = execFileSync('curl', ['--fail','--silent','--show-error','--max-time','20',new URL(path,snapshot.origin).href])
  assert.equal(createHash('sha256').update(data).digest('hex'),expected,'Publicerad staging har ändrats: '+path)
  const target=join(output,path)
  mkdirSync(dirname(target),{recursive:true})
  writeFileSync(target,data)
}
execFileSync(process.execPath,['scripts/verify-staging-pages.mjs',output],{stdio:'inherit'})
console.log('Publicerad staging verifierad och bevarad.')
