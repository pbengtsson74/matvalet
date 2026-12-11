#!/usr/bin/env bash
set -euo pipefail

site=${1:?Provide the Pages output directory}
preview_source=${2:?Provide the checkout of pages-preview-assets}
test -f "$site/index.html"
test ! -e "$site/preview"
mkdir "$site/preview"
git -C "$preview_source" archive HEAD | tar -xf - -C "$site/preview"

node --input-type=module - "$site/preview" <<'JS'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const path = process.argv[2]
const manifest = JSON.parse(readFileSync(join(path, 'manifest.webmanifest'), 'utf8'))
assert.equal(manifest.id, '/matvalet/preview/')
assert.equal(manifest.scope, './')
assert.equal(manifest.start_url, './')
assert.match(readFileSync(join(path, 'index.html'), 'utf8'), /connect-src 'none'/)
assert.match(readFileSync(join(path, 'sw.js'), 'utf8'), /cacheName = "bengtssons-preview-/)
for (const filename of readdirSync(join(path, 'assets')).filter(name => name.endsWith('.js'))) {
  const script = readFileSync(join(path, 'assets', filename), 'utf8')
  assert.doesNotMatch(script, /supabase\.co|sb_publishable_|matvalet-example-v1|matvalet-theme/)
}
JS
