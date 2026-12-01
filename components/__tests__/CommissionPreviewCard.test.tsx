// CloseIQ offer review — the commission preview card labels anything that is
// not from verified signed terms as an estimate. Synthetic figures only.
import { render, screen } from '@testing-library/react'
import CommissionPreviewCard, { ESTIMATE_LABEL } from '@/components/closeiq/CommissionPreviewCard'
import { calcCommissionPreview, type PreviewTerms } from '@/lib/closeiq/commission-preview'

const FOUNDING: PreviewTerms = {
  planVersion: 'v-test',
  agentSplitPct: 75,
  annualCap: 25000,
  capPaidToDate: 0,
  postCapAgentPct: 100,
  transactionFee: 295,
}

describe('CommissionPreviewCard', () => {
  it('no verified terms → shows the estimate label and an "Estimated Net"', () => {
    render(<CommissionPreviewCard preview={calcCommissionPreview({ offerPrice: 250000, commissionPct: 4, terms: null })} />)
    expect(screen.getByTestId('commission-terms-source')).toHaveTextContent(ESTIMATE_LABEL)
    expect(screen.getByText('Estimated Net')).toBeInTheDocument()
    expect(screen.queryByText('Your Net')).not.toBeInTheDocument()
    expect(screen.queryByTestId('commission-fee')).not.toBeInTheDocument()
    expect(screen.getByTestId('commission-notice')).toHaveTextContent('Estimate — not your verified terms')
  })

  it('verified signed terms → "Your Net" with the fee, no estimate label', () => {
    render(<CommissionPreviewCard preview={calcCommissionPreview({ offerPrice: 250000, commissionPct: 4, terms: FOUNDING })} />)
    expect(screen.getByTestId('commission-terms-source')).toHaveTextContent('Your signed terms (v-test)')
    expect(screen.queryByText(ESTIMATE_LABEL)).not.toBeInTheDocument()
    expect(screen.getByText('Your Net')).toBeInTheDocument()
    expect(screen.getByTestId('commission-gross')).toHaveTextContent('$10,000')
    expect(screen.getByTestId('commission-brokerage')).toHaveTextContent('$2,500')
    expect(screen.getByTestId('commission-fee')).toHaveTextContent('$295')
    expect(screen.getByTestId('commission-agent-net')).toHaveTextContent('$7,205')
  })

  it('crossing the cap renders the prorated figures', () => {
    render(<CommissionPreviewCard preview={calcCommissionPreview({ offerPrice: 250000, commissionPct: 4, terms: { ...FOUNDING, capPaidToDate: 24000 } })} />)
    expect(screen.getByTestId('commission-brokerage')).toHaveTextContent('$1,000')
    expect(screen.getByTestId('commission-agent-net')).toHaveTextContent('$8,705')
  })
})
