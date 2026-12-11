// ============================================================================
// FIN-CENTER-1 — the brokerage's calendar year
// ============================================================================
// Vault buckets payments by calendar year in America/New_York
// (financial-documents brokerageYear). The Portal selects "this year" the
// same way so a payment on Dec 31 at 9 pm Eastern is not shown as next year.
// Date selection only — no money arithmetic.
// ============================================================================

export const BROKERAGE_TZ = 'America/New_York'

/** The brokerage's calendar year for an instant (default: now). */
export function brokerageYear(now: Date = new Date()): number {
  return Number(new Intl.DateTimeFormat('en-CA', { timeZone: BROKERAGE_TZ, year: 'numeric' }).format(now))
}

/** True when a paid_at timestamp falls in `year` in the brokerage's zone. */
export function paidInYear(paidAt: string | null | undefined, year: number): boolean {
  if (!paidAt) return false
  const d = new Date(paidAt)
  if (Number.isNaN(d.getTime())) return false
  return brokerageYear(d) === year
}
