// ============================================================================
// LICENSE-READONLY-1 — when may an agent change their licence number?
// ============================================================================
// Mirrors Vault src/lib/licensing/license-fields.ts (the system of record).
// The daily registry sweep looks a licence up by number + state. Until the
// registry has MATCHED it (status NULL / unknown / missing / placeholder /
// not_found) the agent may enter it; after that it is the registry's, and a
// wrong value is reported to the Broker of Record instead of edited.
// ============================================================================

const UNMATCHED_STATUSES = new Set(['unknown', 'missing', 'placeholder', 'not_found'])

export function isLicenseRegistryMatched(status: string | null | undefined): boolean {
  if (status === null || status === undefined) return false
  return !UNMATCHED_STATUSES.has(status)
}

/** Case and whitespace do not make a different licence number; '' equals none. */
export function sameLicenseNumber(a: string | null | undefined, b: string | null | undefined): boolean {
  const n = (v: string | null | undefined) => (v ?? '').replace(/\s/g, '').toUpperCase()
  return n(a) === n(b)
}
