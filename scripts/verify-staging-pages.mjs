import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const path = process.argv[2]
const read = file => readFileSync(join(path, file), 'utf8')
const manifest = JSON.parse(read('manifest.webmanifest'))
assert.equal(manifest.id, '/matvalet/staging/')
assert.equal(manifest.scope, './')
assert.equal(manifest.start_url, './')
assert.match(read('sw.js'), /cacheName = "staging-matvalet-/)
assert.match(read('index.html'), /connect-src https:\/\/xwuuwqkiqlntxjepmawg\.supabase\.co;/)
const scripts = readdirSync(join(path, 'assets')).filter(name => name.endsWith('.js')).map(name => read('assets/' + name)).join('\n')
const projects = new Set(scripts.match(/https:\/\/[a-z]{20}\.supabase\.co/g))
assert.deepEqual([...projects], ['https://xwuuwqkiqlntxjepmawg.supabase.co'])
assert.match(scripts, /staging-matvalet-auth/)
assert.ok(!/Granska planeringskatalogen|Byt testhushåll|sb_secret_[a-zA-Z0-9_-]{20,}/.test(scripts), 'Unexpected preview UI or credential in staging build')
