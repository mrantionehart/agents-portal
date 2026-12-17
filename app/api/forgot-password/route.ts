// ============================================================================
// POST /api/forgot-password  (Security Sprint 5A)
// ============================================================================
// Emails a single-use password link, with per-IP and per-email rate limits.
// Also used by the EASE app. Always returns { success: true } regardless of
// whether the email exists, the reset email succeeded, or the rate limit
// was tripped — no enumeration surface. Underlying outcomes are logged
// server-side under [security:forgot-password] for ops visibility.
// ============================================================================

import { NextRequest, NextResponse } from 'next/server'
import { normalizeEmail } from '@/lib/ratelimit'
import { adminClient, clientIp, requireRateLimit } from '@/lib/security'
import { sendPasswordResetEmail } from '@/lib/sendgrid'

// Intentionally-public endpoint — unauthenticated callers must reach it to
// initiate password reset. Always-success response shape prevents email
// enumeration regardless of rate-limit state. (Sprint 5D marker.)
export const PUBLIC_ROUTE = true

// Build a fresh NextResponse on every call — a shared module-level instance
// would have its body stream consumed after the first return and send empty
// bodies on subsequent requests.
const alwaysSuccess = () =>
  NextResponse.json({ success: true }, { status: 200 })

// Never from the request: a forged Host header must not choose where the link goes.
const portal = () => (process.env.AGENT_PORTAL_URL || 'https://agents.hartfeltrealestate.com').replace(/\/+$/, '')

// Known and unknown addresses must take the same time to answer.
const MIN_MS = process.env.NODE_ENV === 'test' ? 0 : 2000
const atLeast = (ms: number) => new Promise((done) => setTimeout(done, ms))

async function sendResetLink(email: string): Promise<void> {
  try {
    const { data, error } = await adminClient('password-reset-link', { context: 'POST /api/forgot-password' })
      .auth.admin.generateLink({ type: 'recovery', email })
    const token = data?.properties?.hashed_token
    if (error || !token) {
      console.warn('[security:forgot-password] no link created', { status: (error as { status?: number } | null)?.status })
      return
    }
    await sendPasswordResetEmail(email, `${portal()}/auth/confirm?${new URLSearchParams({ token_hash: token, type: 'recovery' })}`)
    console.log('[security:forgot-password] reset email sent')
  } catch {
    console.error('[security:forgot-password] reset email not sent')
  }
}

export async function POST(request: NextRequest) {
  try {
    let body: any = {}
    try {
      body = await request.json()
    } catch {
      // Malformed JSON — still return success (no enumeration)
      console.warn('[security:forgot-password] malformed body')
      return alwaysSuccess()
    }

    const ip = clientIp(request.headers)
    const emailKey = normalizeEmail(body?.email)

    // ---- Rate limit (Sprint 5A; refactored Sprint 5D) ----
    // NB: trips return alwaysSuccess() — NOT the wrapper's 429 — to
    // preserve the no-enumeration contract. The wrapper response is
    // intentionally discarded; we still log the trip for ops visibility.
    const ipLimit = await requireRateLimit(
      { name: 'forgot-ip', identifier: ip, limit: 3, window: '1 h' },
      request
    )
    if (ipLimit.response) {
      console.warn('[security:forgot-password] ip limit hit')
      return alwaysSuccess()
    }

    if (emailKey) {
      const emailLimit = await requireRateLimit(
        { name: 'forgot-email', identifier: emailKey, limit: 3, window: '1 h' },
        request
      )
      if (emailLimit.response) {
        console.warn('[security:forgot-password] email limit hit')
        return alwaysSuccess()
      }
    } else {
      // No email provided — nothing to do, but don't leak that.
      return alwaysSuccess()
    }

    // ---- Initiate reset ----
    // We send the email ourselves. The login service's shared template appends the
    // token with "&", which only works for addresses that already contain a "?",
    // so the portal's links opened the sign-in page instead (found 2026-12-15).
    // This link is the onboarding one: opening it uses nothing, and only saving a
    // password does (app/auth/confirm, app/api/setup-password).
    await Promise.all([sendResetLink(emailKey), atLeast(MIN_MS)])

    return alwaysSuccess()
  } catch (err: any) {
    // Never leak internals; always return success.
    console.error(
      '[security:forgot-password] handler error',
      err?.message || String(err)
    )
    return alwaysSuccess()
  }
}
