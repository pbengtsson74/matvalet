import { createClient } from '@supabase/supabase-js'
import { corsHeaders } from '@supabase/supabase-js/cors'

const project = new URL(Deno.env.get('SUPABASE_URL')!)
const appByProject: Readonly<Record<string, string | undefined>> = {
  'xwuuwqkiqlntxjepmawg.supabase.co': 'https://pbengtsson74.github.io/matvalet/staging/',
  'dazdyggyimbwgibmdjio.supabase.co': 'https://pbengtsson74.github.io/matvalet/',
}
const app = appByProject[project.hostname]
if (!app) throw new Error('Unsupported Matvalet project')
const origin = new URL(app).origin
const service = createClient(project.href, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
})

Deno.serve(async request => {
  const headers = { ...corsHeaders, 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, OPTIONS', Vary: 'Origin' }
  const reply = (status: number) => Response.json({ accepted: status === 202 }, { status, headers })
  if (request.headers.get('origin') !== origin) return reply(403)
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (request.method !== 'POST') return reply(405)
  const body: unknown = await request.json().catch(() => null)
  if (!body || typeof body !== 'object') return reply(400)
  const { action, code, name, family, password } = body as Record<string, unknown>
  if (typeof code !== 'string' || !/^[a-f0-9]{48}$/.test(code)) return reply(400)
  if (action !== 'inspect' && action !== 'register') return reply(400)
  const { data: invitation, error } = await service.rpc('mat_invitation_registration', { code })
  if (error) return reply(503)
  if (!invitation) return reply(404)
  if (action === 'inspect') return Response.json(invitation, { headers: {...headers,'Cache-Control':'no-store'} })
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 40 ||
    typeof password !== 'string' || password.length < 8 || new TextEncoder().encode(password).length > 72 ||
    (invitation.kind === 'household' && (typeof family !== 'string' || !family.trim() || family.trim().length > 50))) return reply(400)

  // GoTrue creates the password credential. The deferred trigger redeems the invitation
  // in the same transaction. An existing account is never updated by this endpoint.
  const { error: accountError } = await service.auth.admin.createUser({
    email: invitation.email, password, email_confirm: true,
    app_metadata: { matvalet_enrollment: { token:code, name:name.trim(), family:typeof family==='string'?family.trim():undefined } },
  })
  if (accountError) return reply(409)
  return reply(202)
})
