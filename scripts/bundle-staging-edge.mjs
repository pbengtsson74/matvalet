import { rolldown } from 'rolldown'
import { readFileSync } from 'node:fs'

const entry = new URL('../supabase/functions/generate/index.ts', import.meta.url)
const { imports } = JSON.parse(readFileSync(new URL('./deno.json', entry), 'utf8'))
const bundle = await rolldown({
  input: entry.pathname,
  platform: 'neutral',
  plugins: [{
    name: 'supabase-staging-edge',
    resolveId(id) {
      if (id in imports) return { id: imports[id], external: true }
      if (id.startsWith('npm:')) return { id, external: true }
    },
  }],
})
await bundle.write({
  file: process.argv[2],
  format: 'esm',
  banner: `// @ts-nocheck
if (new URL(Deno.env.get('SUPABASE_URL') ?? '').hostname !== 'xwuuwqkiqlntxjepmawg.supabase.co') throw new Error('Den här funktionen får bara köras i matvalet-staging.');`,
})
await bundle.close()
