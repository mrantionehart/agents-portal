// ============================================================================
// Agent Portal — Service-role intent wrapper (Sprint 8B Phase 3)
// ============================================================================
// Every legitimate use of SUPABASE_SERVICE_ROLE_KEY in the Agent Portal
// flows through this single chokepoint. The wrapper does NOT change behavior
// — it returns the same `createClient(URL, SERVICE_ROLE_KEY)` instance the
// route would have built on its own. What it adds is:
//
//   1. Centralized env-var validation. If URL or key is missing, the call
//      throws immediately with a clear message instead of silently
//      constructing a half-broken client.
//
//   2. A structured `[security:service-role]` log line per call. Each line
//      carries the declared `reason` from a narrow union type, plus optional
//      caller context (`userId`, `role`, `context`). Ops can grep
//      Vercel logs by reason to validate that every service-role call site
//      is intentional and accounted for.
//
//   3. Compile-time intent enforcement. The `ServiceRoleReason` union forces
//      every caller to pick a known reason. Adding a new SR call site
//      requires either picking an existing reason or extending the union —
//      both visible in code review.
//
// The wrapper is the only place in the runtime bundle that should reference
// `process.env.SUPABASE_SERVICE_ROLE_KEY`. The repo also contains operator
// CLI scripts (delete-all-agents.js, migrate.js, run-migration*.js) that
// reference the key — those are deploy-excluded via .vercelignore and are
// not part of the runtime surface.
// ============================================================================

import { createClient, type SupabaseClient } from '@supabase/supabase-js'

/**
 * The narrow set of reasons for which a service-role client may be
 * created. Adding to this list is a deliberate act — it should be
 * paired with an audit trail entry in the relevant Sprint 8B report.
 */
export type ServiceRoleReason =
  // Signed external webhooks (no user JWT exists)
  | 'webhook-docusign-envelope'
  | 'webhook-onboarding-idempotency'
  // Token-gated public access (custom JWT, no Supabase auth user)
  | 'token-gated-deal-session'
  // Compliance writer paths — INSERT into RLS-only tables
  | 'compliance-upload-notification-fanout'
  // Reads one document row + its transaction + the caller's profile, then mints
  // a short-lived signed URL. Service role is required because the bucket is
  // private and the authorization rule (owner, or same-tenant broker/admin)
  // is enforced in code — see app/api/compliance/document/[id]/route.ts.
  | 'compliance-document-download'
  // (compliance-review-broker-action retired — D-3 Track D: PF-DVL
  // confirmed document_verification_log has wide-open "Allow all for
  // service role" policy (USING true); Track C had already landed
  // broker UPDATE on documents; compliance/review now runs under
  // user JWT.)
  // (compliance-scan-broker-action retired — D-3 Track E: PF-CA
  // surfaced critical anon CRUD exposure on compliance_alerts;
  // migration 20260605 enabled RLS + revoked anon/authenticated full
  // grants + added broker/admin SELECT/INSERT/UPDATE policies. Route
  // schema-drift bug (alert INSERT 'message' -> 'description') fixed
  // in same commit. compliance/scan now runs under user JWT.)
  // (compliance-transactions-broker-list retired — D-3 Track C: documents
  // table got documents_agent_own_transaction_select; full coverage now
  // verified for the compliance/transactions read path.)
  // CloseIQ broker / agent actions
  // (closeiq-broker-offer-approval retired — Phase 4B: full RLS coverage via
  // migration 025; closeiq main route now runs under user JWT.)
  // (closeiq-doc-insert + closeiq-template-management retired — D-3 Track B:
  // documents storage bucket policies backfilled; closeiq/bundle, contract,
  // and templates routes now run under user JWT.)
  // Broker cross-user surfaces
  // (broker-pipeline-view + leaderboard-broker-wins + transactions-broker-create
  // retired — Phase 4B: full RLS coverage verified in production for
  // transactions, commissions, manual_wins, profiles. Routes converted to
  // userClient(request).)
  | 'calendar-broker-mgmt'
  // System / cron paths
  | 'license-check-system-scan'
  | 'push-token-lookup'
  // Notification fan-out from agent-triggered routes
  | 'broker-fan-out'
  // HR-CERT-SECURITY D1 — the HartFelt Ready module-quiz result row.
  // Graded and written server-side; `authenticated` loses INSERT on
  // training_quiz_results so a client can never author its own pass.
  | 'training-quiz-result-write'
  // ONBOARD-002 — the caller's OWN pcert-l01 attestation + Volume 1 passes,
  // for the post-login landing page. `authenticated` has no SELECT on
  // training_lesson_attestations. Read-only, scoped to the caller's id.
  | 'onboarding-landing-read'
  // Setup links — when the login service refuses the chosen password after
  // accepting the single-use token, mint a replacement for that same account.
  | 'setup-link-reissue'
  // Anonymous "forgot password": creates the link we email to the account's own address
  | 'password-reset-link'
  // SEC.3A — cross-table tenant resolution for new_leads containment.
  // RLS on new_leads is USING(true); we use service role to look up
  // posted_by → profiles.tenant_id and filter rows in the application.
  | 'sec3a-new-leads-tenant-scope'
  // R2B — deal-portal feedback read for the agents-portal detail page.
  // Vault's feedback GET is cookie-only (same-origin dashboard caller);
  // agents-portal hits Vault cross-origin and uses Bearer instead, so
  // we re-implement Vault's role+owner+tenant gates here on service
  // role, then read deal_portal_feedback for the gated portal_id.
  // Read-only. Aggregation shape mirrors Vault response exactly.
  | 'r2b-deal-portal-feedback-read'
  // R3B — client_intakes read for the agents-portal /clients Leads tab.
  // Vault's /api/intakes GET is cookie-only (same-origin dashboard
  // caller); agents-portal hits Vault cross-origin, so we re-implement
  // the SEC.3A agent_id → profiles.tenant_id scope here on service
  // role and read client_intakes for the gated tenant. Read-only;
  // no PATCH/POST. Shape mirrors Vault's { intakes: [...] } envelope.
  | 'r3b-intakes-tenant-scope'

/**
 * Optional caller context. Pass whichever fields are available at the
 * call site — none are required. Webhooks and the token-gated public
 * page won't have a userId; `context` can describe the route or trigger.
 */
export type ServiceRoleCaller = {
  /** Authenticated user id, if any. */
  userId?: string
  /** Caller role at the time of the call, if known. */
  role?: string
  /** Free-form context — route name, cron source, trigger event. */
  context?: string
}

/**
 * Build a service-role-backed Supabase client.
 *
 * Throws if the URL or key env vars are missing — the wrapper deliberately
 * refuses to construct a half-configured client. Logs a structured
 * `[security:service-role]` info line for ops visibility.
 *
 * Caller context fields are emitted only when present (no `undefined`
 * fields in the log). Secrets are never logged.
 */
export function adminClient(
  reason: ServiceRoleReason,
  caller?: ServiceRoleCaller
): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!url || !key) {
    // Fail loud — silently returning a non-service-role client would be a
    // privilege downgrade that masks an env misconfiguration.
    throw new Error(
      `[security:service-role] missing env vars — reason=${reason} ` +
        `hasUrl=${!!url} hasKey=${!!key}`
    )
  }

  const fields: Record<string, string> = { reason }
  if (caller?.userId) fields.userId = caller.userId
  if (caller?.role) fields.role = caller.role
  if (caller?.context) fields.context = caller.context

  console.info('[security:service-role] adminClient', fields)

  return createClient(url, key)
}
