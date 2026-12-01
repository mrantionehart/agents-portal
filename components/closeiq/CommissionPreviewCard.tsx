'use client'

// CloseIQ offer review — commission preview. Renders /api/closeiq
// ?entity=commission VERBATIM (no arithmetic here). When the figures are not
// from the agent's verified signed terms (`terms_source !==
// 'signed_terms'`), the card says so and the net is labelled an estimate.
import type { CommissionPreview } from '@/lib/closeiq/commission-preview'

export const ESTIMATE_LABEL = 'Estimate — not your verified terms'

const fmt = (n: number) =>
  `$${(Number.isFinite(n) ? n : 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`

function Box({ label, value, sub, highlight, testId }: { label: string; value: string; sub?: string; highlight?: boolean; testId?: string }) {
  return (
    <div className={`flex-1 min-w-[7rem] text-center p-3 rounded-lg ${highlight ? 'bg-[#D4AF37]/10 border border-[#D4AF37]/30' : 'bg-[#050507]'}`}>
      <p className="text-[10px] text-gray-400 uppercase tracking-wide">{label}</p>
      <p data-testid={testId} className={`text-lg font-bold mt-0.5 ${highlight ? 'text-[#D4AF37]' : 'text-white'}`}>{value}</p>
      {sub && <p className="text-[10px] text-gray-400">{sub}</p>}
    </div>
  )
}

export default function CommissionPreviewCard({ preview }: { preview: CommissionPreview }) {
  const verified = preview.terms_source === 'signed_terms'
  const brokeragePct = Math.round((100 - preview.agent_split_pct) * 100) / 100
  return (
    <div className="border border-[#1a1a2e] rounded-xl p-4" data-testid="closeiq-commission-preview">
      <div className="flex items-center justify-between mb-3 gap-2 flex-wrap">
        <p className="text-xs text-gray-400 font-medium">Commission Preview</p>
        {verified ? (
          <span data-testid="commission-terms-source" className="text-[10px] text-green-400">
            Your signed terms{preview.plan_version ? ` (${preview.plan_version})` : ''}
          </span>
        ) : (
          <span data-testid="commission-terms-source" className="text-[10px] font-semibold text-amber-300">
            {ESTIMATE_LABEL}
          </span>
        )}
      </div>
      <div className="flex items-center gap-3 flex-wrap">
        <Box label="Gross Commission" value={fmt(preview.gross_commission)} testId="commission-gross" />
        {preview.referral_fee > 0 && <Box label="Referral Fee" value={fmt(preview.referral_fee)} testId="commission-referral" />}
        <Box label="Brokerage Split" value={fmt(preview.brokerage_split)} sub={`${brokeragePct}% before cap`} testId="commission-brokerage" />
        {verified && <Box label="Transaction Fee" value={fmt(preview.transaction_fee)} testId="commission-fee" />}
        <Box
          label={verified ? 'Your Net' : 'Estimated Net'}
          value={fmt(preview.agent_net)}
          sub={verified ? undefined : 'Estimate'}
          highlight
          testId="commission-agent-net"
        />
      </div>
      {preview.notice && (
        <p data-testid="commission-notice" className="mt-3 text-xs text-amber-300">
          {preview.notice}
        </p>
      )}
    </div>
  )
}
