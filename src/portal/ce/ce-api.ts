// ============================================================================
// AGENT-CE-1 · Vault continuing-education client (agent's own record)
// ============================================================================
// Calls Vault directly with the agent's own Bearer token via authFetch, the
// same pattern as the lead-claim and follow-ups clients. Vault decides
// identity, tenant and role from the token; nothing here sends an agent or
// tenant id. Submitting REPORTS hours — only the Broker of Record verifies.
// ============================================================================
import { authFetch } from '@/lib/supabase'

export const VAULT_API_URL = (
  process.env.NEXT_PUBLIC_VAULT_API_URL ?? 'https://vault.hartfeltrealestate.com/api'
).replace(/\/$/, '')

export const MAX_CERTIFICATE_BYTES = 10 * 1024 * 1024

export type CeSummaryStatus = 'verified' | 'pending' | 'recorded' | 'none'
export interface CeSummary {
  status: CeSummaryStatus
  verified: boolean
  hours_completed: number | null
  hours_required_recorded: number | null
  renewal_date: string | null
  verified_at: string | null
  verified_by_name: string | null
  pending_submissions: number
}

export type CeSubmissionStatus = 'submitted' | 'verified' | 'rejected'
export interface CeSubmission {
  id: string
  requirement_kind: string
  cycle_end_date: string | null
  hours_reported: number | string
  completed_on: string | null
  provider: string | null
  course_title: string | null
  source: string
  status: CeSubmissionStatus
  submitted_at: string
  reviewed_at: string | null
  review_note: string | null
  has_certificate: boolean
}

export interface CeFormValues {
  requirement_kind: string
  hours_reported: string
  cycle_end_date: string
  completed_on: string
  provider: string
  course_title: string
}

// Flat on purpose: this repo's TS settings do not narrow a discriminated union
// on a boolean literal (see lib/leads/vault-lead-claim-client.ts).
export interface CeResult<T> {
  ok: boolean
  data?: T
  message?: string
}

export const NOT_ENABLED_MESSAGE =
  'Continuing education submissions are not available yet. Nothing was sent — please try again later or contact your Broker of Record.'
export const NETWORK_MESSAGE =
  'Could not reach HartFelt Vault. Check your connection and try again. Nothing was recorded.'

async function failure(res: Response, fallback: string): Promise<CeResult<never>> {
  const body = (await res.json().catch(() => ({}))) as { error?: string; details?: string[] }
  if (res.status === 503 && body.error === 'ce_submissions_not_enabled') return { ok: false, message: NOT_ENABLED_MESSAGE }
  if (res.status === 401) return { ok: false, message: 'Your session has expired. Please sign in again.' }
  if (res.status === 403) return { ok: false, message: 'Continuing education here is for agent accounts only.' }
  if (body.details?.length) return { ok: false, message: `${body.error ?? 'Invalid submission'}: ${body.details.join('; ')}` }
  return { ok: false, message: body.error ?? `${fallback} (${res.status}).` }
}

export async function fetchCeSummary(): Promise<CeResult<CeSummary>> {
  let res: Response
  try {
    res = await authFetch(`${VAULT_API_URL}/ce/summary`)
  } catch {
    return { ok: false, message: NETWORK_MESSAGE }
  }
  if (!res.ok) return failure(res, 'Could not load your CE record')
  const body = (await res.json()) as { ce: CeSummary }
  return { ok: true, data: body.ce }
}

export async function fetchCeSubmissions(): Promise<CeResult<CeSubmission[]>> {
  let res: Response
  try {
    res = await authFetch(`${VAULT_API_URL}/ce/submissions`)
  } catch {
    return { ok: false, message: NETWORK_MESSAGE }
  }
  if (!res.ok) return failure(res, 'Could not load your submissions')
  const body = (await res.json()) as { submissions: CeSubmission[] }
  return { ok: true, data: body.submissions ?? [] }
}

/** multipart/form-data so a certificate can travel with the fields. No identity field is sent. */
export function buildCeFormData(v: CeFormValues, certificate: File | null): FormData {
  const fd = new FormData()
  fd.set('requirement_kind', v.requirement_kind)
  fd.set('hours_reported', v.hours_reported.trim())
  if (v.cycle_end_date) fd.set('cycle_end_date', v.cycle_end_date)
  if (v.completed_on) fd.set('completed_on', v.completed_on)
  if (v.provider.trim()) fd.set('provider', v.provider.trim())
  if (v.course_title.trim()) fd.set('course_title', v.course_title.trim())
  if (certificate) fd.set('certificate', certificate)
  return fd
}

export async function submitCe(v: CeFormValues, certificate: File | null): Promise<CeResult<CeSubmission>> {
  let res: Response
  try {
    // No Content-Type header: the browser sets the multipart boundary.
    res = await authFetch(`${VAULT_API_URL}/ce/submissions`, { method: 'POST', body: buildCeFormData(v, certificate) }, 60_000)
  } catch {
    return { ok: false, message: NETWORK_MESSAGE }
  }
  if (!res.ok) return failure(res, 'Could not record the submission')
  const body = (await res.json()) as { submission: CeSubmission }
  return { ok: true, data: body.submission }
}
