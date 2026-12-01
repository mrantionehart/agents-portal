// CloseIQ commission preview — signed terms drive agent_net; no terms → a
// labelled `unverified_estimate`. Synthetic terms only.
import {
  calcCommissionPreview,
  previewTermsFromVault,
  ESTIMATE_NOTICE,
  CAP_PAID_UNAVAILABLE_NOTICE,
  type PreviewTerms,
} from '@/lib/closeiq/commission-preview'

const FOUNDING: PreviewTerms = {
  planVersion: 'v-test',
  agentSplitPct: 75,
  annualCap: 25000,
  capPaidToDate: 0,
  postCapAgentPct: 100,
  transactionFee: 295,
}
const STANDARD: PreviewTerms = { ...FOUNDING, agentSplitPct: 70, annualCap: 30000 }

// $10,000 gross = $250,000 offer at 4%.
const at10k = (terms: PreviewTerms | null, extra: { referralPct?: number } = {}) =>
  calcCommissionPreview({ offerPrice: 250000, commissionPct: 4, terms, ...extra })

describe('calcCommissionPreview — signed terms', () => {
  it('founding 75/25, $25k cap, 0 paid → agent 7,205', () => {
    const p = at10k(FOUNDING)
    expect(p).toMatchObject({
      gross_commission: 10000,
      brokerage_split: 2500,
      transaction_fee: 295,
      agent_net: 7205,
      terms_source: 'signed_terms',
      cap_remaining_before: 25000,
      cap_remaining_after: 22500,
      notice: null,
    })
  })

  it('founding crossing the cap with 24,000 paid → brokerage 1,000, agent 8,705 (100% post-cap)', () => {
    const p = at10k({ ...FOUNDING, capPaidToDate: 24000 })
    expect(p).toMatchObject({ brokerage_split: 1000, agent_net: 8705, cap_remaining_before: 1000, cap_remaining_after: 0 })
  })

  it('already capped → brokerage 0, agent gets gross less fee', () => {
    expect(at10k({ ...FOUNDING, capPaidToDate: 25000 })).toMatchObject({ brokerage_split: 0, agent_net: 9705 })
  })

  it('post-cap % below 100 leaves a post-cap brokerage share that does not count toward the cap', () => {
    // 1,000 remaining reached after 4,000 gross; remaining 6,000 at 90/10 → 600.
    const p = at10k({ ...FOUNDING, capPaidToDate: 24000, postCapAgentPct: 90 })
    expect(p).toMatchObject({ brokerage_split: 1600, agent_net: 8105, cap_remaining_after: 0 })
  })

  it('standard 70/30, $30k cap → $10,000 gross → 6,705', () => {
    expect(at10k(STANDARD)).toMatchObject({ brokerage_split: 3000, agent_net: 6705, terms_source: 'signed_terms' })
  })

  it('fee larger than the agent share → net floored at 0', () => {
    // $300 gross; agent share 225 < 295 fee.
    const p = calcCommissionPreview({ offerPrice: 10000, commissionPct: 3, terms: FOUNDING })
    expect(p.gross_commission).toBe(300)
    expect(p.agent_net).toBe(0)
  })

  it('outside referral comes off gross before the split', () => {
    // 10,000 gross, 25% referral → 7,500; 25% brokerage 1,875; agent 5,625 − 295.
    expect(at10k(FOUNDING, { referralPct: 25 })).toMatchObject({ referral_fee: 2500, brokerage_split: 1875, agent_net: 5330 })
  })

  it('cap paid unknown → assumes none paid and says so', () => {
    const p = at10k({ ...FOUNDING, capPaidToDate: null })
    expect(p.agent_net).toBe(7205)
    expect(p.notice).toBe(CAP_PAID_UNAVAILABLE_NOTICE)
  })
})

describe('calcCommissionPreview — no verified terms', () => {
  it('returns a labelled unverified_estimate, never signed_terms', () => {
    const p = at10k(null)
    expect(p.terms_source).toBe('unverified_estimate')
    expect(p.notice).toBe(ESTIMATE_NOTICE)
    expect(p.notice).toMatch(/Estimate — not your verified terms/)
    expect(p.plan_version).toBeNull()
  })
})

describe('previewTermsFromVault', () => {
  const verified = {
    terms_verified: true,
    signed_terms: { planVersion: 'v-test', agentSplitPct: 75, annualThreshold: 25000, postThresholdAgentPct: 100, transactionFee: 295, leaseFee: null, effectiveFrom: '2026-01-01' },
    cap: { verified_contributions: 24000, actual_unavailable: false },
  }

  it('maps verified signed terms and verified cap contributions', () => {
    expect(previewTermsFromVault(verified)).toEqual({
      planVersion: 'v-test', agentSplitPct: 75, annualCap: 25000, capPaidToDate: 24000, postCapAgentPct: 100, transactionFee: 295,
    })
  })

  it('cap read failed → capPaidToDate null (not the projected figure)', () => {
    expect(previewTermsFromVault({ ...verified, cap: { verified_contributions: null, projected_contributions: 9999, actual_unavailable: true } })?.capPaidToDate).toBeNull()
  })

  it.each([
    ['unverified', { ...verified, terms_verified: false }],
    ['flag missing', { signed_terms: verified.signed_terms }],
    ['no signed terms', { terms_verified: true, signed_terms: null }],
    ['missing fee', { terms_verified: true, signed_terms: { ...verified.signed_terms, transactionFee: undefined } }],
    ['null payload', null],
  ])('%s → null', (_label, payload) => {
    expect(previewTermsFromVault(payload)).toBeNull()
  })
})
