import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { adminClient, clientIp, requireRateLimit } from '@/lib/security'
import { claimSetupToken, settleSetupToken } from '@/lib/auth/setup-claim'
import { dropSetupToken, holdSetupToken, readSetupToken, SETUP_COOKIE } from '@/lib/auth/setup-token'

// Public by design: the caller is choosing a first password and has no session.
// The single-use token in the cookie is the authorization.
export const PUBLIC_ROUTE = true
export const dynamic = 'force-dynamic'
export const maxDuration = 30 // shorter than CLAIM_SECONDS

const MIN = 12
const MAX_BYTES = 72 // the login service rejects longer passwords

const reply = (status: number, body: Record<string, unknown>) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
const tryAgain = () => reply(503, { error: 'Your password was not saved. Your link still works, so please try again.' })
function dead() {
  const res = reply(410, { error: 'This link has expired or was already used.', code: 'link_dead' })
  dropSetupToken(res)
  return res
}
const isTemporary = (e: { status?: number }) => !e.status || e.status >= 500 || e.status === 429

export async function POST(request: NextRequest) {
  // Only our own page may submit. Everything up to verifyOtp leaves the token untouched.
  const origin = request.headers.get('origin')
  if (!origin || request.headers.get('host') !== hostOf(origin)) return reply(403, { error: 'Forbidden' })
  const limited = await requireRateLimit(
    { name: 'setup-password-ip', identifier: clientIp(request.headers), limit: 10, window: '1 m' }, request)
  if (limited.response) return limited.response

  const body = await request.json().catch(() => null)
  const password = typeof body?.password === 'string' ? body.password : ''
  if (password.length < MIN) return reply(400, { error: `Password must be at least ${MIN} characters` })
  if (Buffer.byteLength(password) > MAX_BYTES) return reply(400, { error: 'Password is too long. Use 72 characters or fewer.' })

  const held = readSetupToken(request.cookies.get(SETUP_COOKIE)?.value)
  if (!held) return dead()

  // Atomic: of any number of simultaneous submissions, one gets past this line.
  const claim = await claimSetupToken(held.token_hash)
  if (claim === 'used') return dead()
  if (claim === 'busy') return reply(409, { error: 'Your password is already being saved. Wait a moment, then try signing in.' })
  if (claim === 'unavailable') return tryAgain()

  try {
    const auth = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { auth: { persistSession: false, autoRefreshToken: false } }).auth
    const { data, error } = await auth.verifyOtp(held)
    await settleSetupToken(held.token_hash, error && isTemporary(error) ? 'free' : 'used')
    if (error) return isTemporary(error) ? tryAgain() : dead()
    const email = data.user?.email
    const saved = await auth.updateUser({ password }).catch(() => ({ error: { status: 0, code: undefined, message: '' } }))
    if (!saved.error) {
      await auth.signOut({ scope: 'global' }).catch(() => undefined)
      const res = reply(200, { ok: true })
      dropSetupToken(res)
      return res
    }
    // The password was refused after the token was accepted. Hold a fresh token for the same
    // account, so a refusal never costs the agent their link, and end the session just opened.
    await auth.signOut({ scope: 'local' }).catch(() => undefined)
    const svc = adminClient('setup-link-reissue', { context: 'POST /api/setup-password' })
    const fresh = email ? await svc.auth.admin.generateLink({ type: 'recovery', email }) : null
    const token = fresh?.data?.properties?.hashed_token
    if (!token) return dead()
    const code = (saved.error as { code?: string }).code
    const res = code === 'weak_password' || code === 'same_password'
      ? reply(422, { error: code === 'same_password' ? 'Choose a password you have not used here before.' : 'That password is too easy to guess. Choose a different one.' })
      : tryAgain()
    holdSetupToken(res, 'recovery', token)
    return res
  } catch {
    console.error('[security:setup-password] unexpected failure')
    await settleSetupToken(held.token_hash, 'free')
    return tryAgain()
  }
}

function hostOf(origin: string): string | null {
  try { return new URL(origin).host } catch { return null }
}
