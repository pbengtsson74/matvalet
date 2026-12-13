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
  const { code } = await request.json().catch(() => ({})) ?? {}
  if (typeof code !== 'string' || !/^[a-f0-9]{48}$/.test(code)) return reply(400)
  const { data: email, error } = await service.rpc('mat_claim_invitation_email', { code })
  if (error) return reply(503)
  if (typeof email !== 'string') return reply(202)
  const { error: mailError } = await service.auth.admin.inviteUserByEmail(email, {
    redirectTo: app, data: { matvalet_invitation: code },
  })
  // Existing accounts use the ordinary sign-in flow. Do not disclose whether an address has an account.
  if (mailError && ['over_email_send_rate_limit', 'unexpected_failure'].includes(mailError.code ?? '')) return reply(503)
  return reply(202)
})
