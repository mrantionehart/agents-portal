// ============================================================================
// CloseIQ commission preview — the agent's net on a prospective offer.
// ============================================================================
// Used to hardcode a 70/30 split for every agent, ignore post-cap %, and skip
// the transaction fee, then call the result `agent_net`. Now:
//   • verified signed terms (Vault /api/agents/me/compensation with
//     terms_verified === true — the same read the CompensationTerms card and
//     the commission calculator use) drive the figure: `terms_source:
//     'signed_terms'`;
//   • otherwise the figure is an illustrative estimate, `terms_source:
//     'unverified_estimate'`, and every UI that renders it must say so.
//
// Order: gross → outside referral (only when given) → agent split → cap
// proration (only the brokerage split counts toward the cap; after the cap the
// agent gets the signed post-cap %) → transaction fee off the agent's share →
// agent net floored at $0.
// ============================================================================

export type TermsSource = 'signed_terms' | 'unverified_estimate'

/** The parts of the agent's verified signed terms the preview needs. */
export interface PreviewTerms {
  planVersion: string | null
  agentSplitPct: number
  /** Annual brokerage-share cap; null means the signed terms carry no cap. */
  annualCap: number | null
  /** Verified brokerage-share contributions this cap year; null when Vault could not read them. */
  capPaidToDate: number | null
  postCapAgentPct: number
  /** Signed sales fee, already net of any broker-authorized reduction (Vault SignedPlanTerms). */
  transactionFee: number
}

export interface CommissionPreview {
  offer_price: number
  commission_pct: number
  gross_commission: number
  referral_fee: number
  brokerage_split: number
  transaction_fee: number
  agent_net: number
  terms_source: TermsSource
  plan_version: string | null
  agent_split_pct: number
  annual_cap: number | null
  cap_paid_to_date: number | null
  cap_remaining_before: number | null
  cap_remaining_after: number | null
  /** Human-readable caveat; always present for an estimate. */
  notice: string | null
}

/** Illustrative split used only for an `unverified_estimate`. Never the agent's terms. */
export const ESTIMATE_AGENT_SPLIT_PCT = 70

export const ESTIMATE_NOTICE =
  'Estimate — not your verified terms. Illustrative 70/30 split with no cap or transaction fee applied; your signed compensation agreement has not been verified.'

export const CAP_PAID_UNAVAILABLE_NOTICE =
  'Your verified cap contributions could not be read, so none are assumed; the brokerage share shown may be higher than you will actually pay.'

const cents = (n: number) => Math.round(n * 100) / 100
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/**
 * Map Vault's /api/agents/me/compensation payload to PreviewTerms. Returns
 * null unless Vault says the terms are verified AND the signed figures the
 * preview needs are all present — never a default in their place.
 */
export function previewTermsFromVault(payload: unknown): PreviewTerms | null {
  const p = payload as any
  if (!p || p.terms_verified !== true) return null
  const s = p.signed_terms
  if (!s || !finite(s.agentSplitPct) || !finite(s.postThresholdAgentPct) || !finite(s.transactionFee)) return null
  const annualCap = finite(s.annualThreshold) && s.annualThreshold > 0 ? s.annualThreshold : null
  const paid = p.cap && !p.cap.actual_unavailable && finite(p.cap.verified_contributions) ? p.cap.verified_contributions : null
  return {
    planVersion: typeof s.planVersion === 'string' ? s.planVersion : null,
    agentSplitPct: s.agentSplitPct,
    annualCap,
    capPaidToDate: paid,
    postCapAgentPct: s.postThresholdAgentPct,
    transactionFee: s.transactionFee,
  }
}

export function calcCommissionPreview(input: {
  offerPrice: number
  commissionPct?: number
  /** Outside referral as % of gross. Omitted/0 → step skipped. */
  referralPct?: number
  terms: PreviewTerms | null
}): CommissionPreview {
  const offerPrice = finite(input.offerPrice) ? input.offerPrice : 0
  const commissionPct = finite(input.commissionPct) ? input.commissionPct : 3
  const referralPct = finite(input.referralPct) && input.referralPct > 0 ? input.referralPct : 0
  const t = input.terms

  // 1. gross
  const gross = offerPrice * (commissionPct / 100)
  // 2. outside referral
  const referralFee = gross * (referralPct / 100)
  const afterReferral = gross - referralFee

  if (!t) {
    // Illustrative only — no cap, no fee, labelled as an estimate.
    const brokerage = afterReferral * (1 - ESTIMATE_AGENT_SPLIT_PCT / 100)
    return {
      offer_price: offerPrice,
      commission_pct: commissionPct,
      gross_commission: cents(gross),
      referral_fee: cents(referralFee),
      brokerage_split: cents(brokerage),
      transaction_fee: 0,
      agent_net: cents(Math.max(0, afterReferral - brokerage)),
      terms_source: 'unverified_estimate',
      plan_version: null,
      agent_split_pct: ESTIMATE_AGENT_SPLIT_PCT,
      annual_cap: null,
      cap_paid_to_date: null,
      cap_remaining_before: null,
      cap_remaining_after: null,
      notice: ESTIMATE_NOTICE,
    }
  }

  // 3. agent split
  const brokeragePct = Math.max(0, 100 - t.agentSplitPct) / 100
  const postCapBrokeragePct = Math.max(0, 100 - t.postCapAgentPct) / 100
  let brokerage = afterReferral * brokeragePct
  let capRemainingBefore: number | null = null
  let capRemainingAfter: number | null = null

  // 4. cap proration — only the pre-cap brokerage split counts toward the cap.
  if (t.annualCap != null) {
    const paid = t.capPaidToDate ?? 0
    capRemainingBefore = Math.max(0, t.annualCap - paid)
    if (brokeragePct > 0 && brokerage > capRemainingBefore) {
      const grossToReachCap = capRemainingBefore / brokeragePct
      const postCapGross = afterReferral - grossToReachCap
      brokerage = capRemainingBefore + postCapGross * postCapBrokeragePct
      capRemainingAfter = 0
    } else {
      capRemainingAfter = capRemainingBefore - brokerage
    }
  }

  const agentShare = afterReferral - brokerage
  // 5. transaction fee off the agent's share; 6. floor at $0.
  const agentNet = Math.max(0, agentShare - t.transactionFee)

  return {
    offer_price: offerPrice,
    commission_pct: commissionPct,
    gross_commission: cents(gross),
    referral_fee: cents(referralFee),
    brokerage_split: cents(brokerage),
    transaction_fee: cents(t.transactionFee),
    agent_net: cents(agentNet),
    terms_source: 'signed_terms',
    plan_version: t.planVersion,
    agent_split_pct: t.agentSplitPct,
    annual_cap: t.annualCap,
    cap_paid_to_date: t.capPaidToDate,
    cap_remaining_before: capRemainingBefore == null ? null : cents(capRemainingBefore),
    cap_remaining_after: capRemainingAfter == null ? null : cents(capRemainingAfter),
    notice: t.annualCap != null && t.capPaidToDate == null ? CAP_PAID_UNAVAILABLE_NOTICE : null,
  }
}
