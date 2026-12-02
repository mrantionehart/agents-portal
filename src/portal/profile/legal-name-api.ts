// ============================================================================
// LEGAL-IDENTITY-1 · the agent's legal name on record, and change requests
// ============================================================================
// Calls Vault directly with the agent's own Bearer token via authFetch (the
// same Vault-direct pattern as the CE and discrepancy clients). Vault takes
// identity and tenant from the token. A request changes nothing on the
// profile: the designated Broker of Record approves or rejects it in Vault.
// ============================================================================
import { authFetch } from '@/lib/supabase'
import { VAULT_API_URL } from './license-discrepancy-api'

export interface LegalNameRecord {
  first_name: string
  middle_name: string | null
  last_name: string
  suffix: string | null
  source: string
}
export interface LegalNameRequest {
  id: string
  status: 'submitted' | 'approved' | 'rejected'
  source: string
  new_first_name: string
  new_middle_name: string | null
  new_last_name: string
  new_suffix: string | null
  submitted_at: string
  review_note: string | null
}
export interface LegalNameState {
  enabled: boolean
  legal_name: LegalNameRecord | null
  can_request: boolean
  requests: LegalNameRequest[]
}
export interface LegalNameForm {
  first_name: string
  middle_name: string
  last_name: string
  suffix: string
  reason: string
}

export const LEGAL_NETWORK_MESSAGE = 'Could not reach HartFelt Vault. Check your connection and try again. Nothing was sent.'
export const LEGAL_NOT_ENABLED_MESSAGE =
  'Legal name change requests are not available yet. Nothing was sent — please contact your Broker of Record directly.'

export const formatName = (p: Array<string | null | undefined>) => p.filter((x) => !!x && x.trim()).join(' ')

export async function loadLegalName(): Promise<LegalNameState | null> {
  try {
    const res = await authFetch(`${VAULT_API_URL}/license/legal-name`)
    if (!res.ok) return null
    const b = (await res.json()) as Partial<LegalNameState>
    return {
      enabled: b.enabled === true,
      legal_name: b.legal_name ?? null,
      can_request: b.can_request === true,
      requests: Array.isArray(b.requests) ? b.requests : [],
    }
  } catch {
    return null
  }
}

export async function requestLegalNameChange(v: LegalNameForm, document: File | null): Promise<{ ok: boolean; message?: string }> {
  const fd = new FormData()
  for (const [k, val] of Object.entries(v)) fd.set(k, val)
  if (document) fd.set('document', document)
  let res: Response
  try {
    res = await authFetch(`${VAULT_API_URL}/license/legal-name`, { method: 'POST', body: fd }, 60_000)
  } catch {
    return { ok: false, message: LEGAL_NETWORK_MESSAGE }
  }
  if (res.ok) return { ok: true }
  const body = (await res.json().catch(() => ({}))) as { error?: string; details?: string[] }
  if (res.status === 503 && body.error === 'legal_identity_not_enabled') return { ok: false, message: LEGAL_NOT_ENABLED_MESSAGE }
  if (res.status === 401) return { ok: false, message: 'Your session has expired. Please sign in again.' }
  if (res.status === 403) return { ok: false, message: 'Legal name change requests are for agent accounts.' }
  if (body.details?.length) return { ok: false, message: body.details.join('; ') }
  return { ok: false, message: body.error ?? `Could not send the request (${res.status}).` }
}
