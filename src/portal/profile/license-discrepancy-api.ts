// ============================================================================
// LICENSE-READONLY-1 · report "my licence details look wrong" to Vault
// ============================================================================
// Calls Vault directly with the agent's own Bearer token via authFetch (the
// same Vault-direct pattern as the CE client). Vault takes identity and tenant
// from the token and stamps what the profile held when the report was made;
// nothing here sends an agent id, a tenant id, or "corrected" values. A report
// changes nothing on the profile — the Broker of Record reviews it.
// ============================================================================
import { authFetch } from '@/lib/supabase'

export const VAULT_API_URL = (
  process.env.NEXT_PUBLIC_VAULT_API_URL ?? 'https://vault.hartfeltrealestate.com/api'
).replace(/\/$/, '')

export const DISCREPANCY_FIELDS = [
  { value: 'license_number', label: 'Licence number' },
  { value: 'license_state', label: 'Licence state' },
  { value: 'license_expiration_date', label: 'Expiration date' },
  { value: 'license_status', label: 'Licence status' },
] as const

export const NOT_ENABLED_MESSAGE =
  'Licence discrepancy reports are not available yet. Nothing was sent — please contact your Broker of Record directly.'
export const NETWORK_MESSAGE = 'Could not reach HartFelt Vault. Check your connection and try again. Nothing was sent.'

export interface DiscrepancyResult {
  ok: boolean
  message?: string
}

export async function reportLicenseDiscrepancy(fields: string[], message: string): Promise<DiscrepancyResult> {
  let res: Response
  try {
    res = await authFetch(`${VAULT_API_URL}/license/discrepancy`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields, message }),
    })
  } catch {
    return { ok: false, message: NETWORK_MESSAGE }
  }
  if (res.ok) return { ok: true }
  const body = (await res.json().catch(() => ({}))) as { error?: string; details?: string[] }
  if (res.status === 503 && body.error === 'license_discrepancy_not_enabled') return { ok: false, message: NOT_ENABLED_MESSAGE }
  if (res.status === 401) return { ok: false, message: 'Your session has expired. Please sign in again.' }
  if (res.status === 403) return { ok: false, message: 'Licence discrepancy reports are for agent accounts.' }
  if (res.status === 429) return { ok: false, message: body.error ?? 'Too many reports today.' }
  if (body.details?.length) return { ok: false, message: body.details.join('; ') }
  return { ok: false, message: body.error ?? `Could not send the report (${res.status}).` }
}
