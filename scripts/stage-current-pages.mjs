import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import assert from 'node:assert/strict'

const output = process.argv[2]
const snapshot = JSON.parse(readFileSync('.github/pages/production-snapshot.json', 'utf8'))
assert.equal(snapshot.origin, 'https://pbengtsson74.github.io/matvalet/')
assert.equal(typeof output, 'string')

const readPublicFile = path => execFileSync('curl', [
  '--fail', '--silent', '--show-error', '--max-time', '20', new URL(path, snapshot.origin).href,
])
for (const [path, expected] of Object.entries(snapshot.files)) {
  assert.match(path, /^(?:(?:assets|food)\/)?[a-zA-Z0-9][a-zA-Z0-9._-]*$/)
  const data = readPublicFile(path)
  assert.equal(createHash('sha256').update(data).digest('hex'), expected, 'Production changed: ' + path)
  const target = join(output, path)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, data)
}
assert.deepEqual(readPublicFile('./'), readFileSync(join(output, 'index.html')))
console.log('Production files match the published snapshot.')
