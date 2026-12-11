/**
 * @jest-environment jsdom
 */
// ============================================================================
// FIN-CENTER-1 — Financial Center renders Vault's recorded figures
// ============================================================================
// Mounts the real component (and the real /financial page) with authFetch
// mocked at the network seam. Asserts what the agent sees and does: every
// section, the Download press → download proxy → navigation to the returned
// signed URL, superseded marking, outstanding balance, W-9 label, the year
// selector refetch, and the error states.
// ============================================================================

import React from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import '@testing-library/jest-dom'

const authFetchMock = jest.fn()
jest.mock('@/lib/supabase', () => ({
  authFetch: (...a: unknown[]) => authFetchMock(...a),
  supabase: { auth: {} },
}))

import FinancialCenter from '../FinancialCenter'
import FinancialPage from '@/app/(portal)/financial/page'
import type { FinancialDocument, FinancialSummary } from '../types'

const NOW = new Date('2026-06-15T16:00:00Z')
const DOC_CURRENT = '11111111-1111-4111-8111-111111111111'
const DOC_OLD = '22222222-2222-4222-8222-222222222222'
const DOC_ANNUAL = '33333333-3333-4333-8333-333333333333'

const SUMMARY: FinancialSummary = {
  year: 2026,
  earnings: { paid_cents: 1234567, payment_count: 3 },
  payouts: {
    confirmed: [
      { ledger_id: 'l1', commission_id: 'c1', paid_on: '2026-03-14', amount_cents: 800000, method: 'wire', reference: 'WIRE-77', property: '1 Ocean Dr', status: 'paid' },
      { ledger_id: 'l2', commission_id: 'c2', paid_on: '2026-02-01', amount_cents: 50000, method: 'check', reference: 'CHK-12', property: '2 Bay Rd', status: 'returned' },
    ],
    pending: [
      { commission_id: 'p1', property: '9 Palm Ave', net_cents: 250000, status: 'broker_approved', approved_at: '2026-06-01T12:00:00Z' },
      { commission_id: 'p2', property: '10 Palm Ave', net_cents: null, status: 'pending_calculation', approved_at: null },
    ],
  },
  commissions: [],
  transaction_fees: {
    year_total_cents: 59000,
    items: [
      { commission_id: 'c1', property: '1 Ocean Dr', paid_at: '2026-03-14T15:00:00Z', fee_cents: 29500 },
      { commission_id: 'c3', property: '3 Lake St', paid_at: '2026-04-02T15:00:00Z', fee_cents: 29500 },
    ],
  },
  technology_fees: {
    invoices: [
      { billing_id: 'b1', month: '2026-05-01', status: 'overdue', total_cents: 9900, waived: false, received_at: null, received_cents: null },
      { billing_id: 'b2', month: '2026-01-01', status: 'pending', total_cents: 9900, waived: true, received_at: null, received_cents: null },
    ],
    outstanding_cents: 9900,
    waiver_end_date: '2026-03-31',
    waiver_active: false,
  },
  payment_setup: { w9_status: 'needs_update', w9_updated_at: null, payout_method: 'check_or_wire' },
}

const DOCS: FinancialDocument[] = [
  { id: DOC_CURRENT, doc_type: 'commission_statement', stage: 'final', title: 'Commission statement — 1 Ocean Dr', period_year: 2026, amount_cents: 800000, issued_at: '2026-03-15T14:00:00Z', version: 2, superseded: false, source_table: 'commissions', source_id: 'c1' },
  { id: DOC_OLD, doc_type: 'commission_statement', stage: 'final', title: 'Commission statement — 1 Ocean Dr (v1)', period_year: 2026, amount_cents: 790000, issued_at: '2026-03-14T14:00:00Z', version: 1, superseded: true, source_table: 'commissions', source_id: 'c1' },
  { id: DOC_ANNUAL, doc_type: 'annual_summary', stage: null, title: '2025 annual summary', period_year: 2026, amount_cents: null, issued_at: '2026-01-10T14:00:00Z', version: 1, superseded: false, source_table: null, source_id: null },
]

const COMP = {
  plan: {
    tier: 'standard', tierLabel: 'Standard', agentSplitPct: 80, brokerageSplitPct: 20, transactionFee: 295, annualCap: 25000,
    waiver: { monthsTotal: null, lastWaivedMonth: null, source: 'none', activeThisMonth: false, billingStartsMonth: null },
  },
  capProgress: null,
  cap: {
    cap_year: 2026, annual_cap: 25000, verified_contributions: 5000, remaining_annual_cap: 20000, projected_contributions: 6000,
    projected_not_yet_credited: 1000, cap_reached_actual: false, awaiting_verification_count: 0, awaiting_verification_amount: 0,
    last_verified_at: null, actual_unavailable: false,
  },
  terms_verified: true,
}

const resp = (status: number, body: unknown) =>
  ({ status, ok: status >= 200 && status < 300, json: async () => body }) as unknown as Response

type Routes = Partial<Record<'summary' | 'docs' | 'comp' | 'download', Response | (() => Response)>>
function route(r: Routes = {}) {
  authFetchMock.mockImplementation(async (url: string) => {
    const pick = (k: keyof Routes, d: Response) => {
      const v = r[k]
      return v === undefined ? d : typeof v === 'function' ? v() : v
    }
    if (url.startsWith('/api/vault/financial-summary')) return pick('summary', resp(200, { summary: SUMMARY }))
    if (url.endsWith('/download')) return pick('download', resp(200, { url: 'https://signed.test/doc.pdf?token=abc', expires_in: 120 }))
    if (url.startsWith('/api/vault/financial-documents')) return pick('docs', resp(200, { documents: DOCS }))
    if (url === '/api/vault/compensation') return pick('comp', resp(200, COMP))
    throw new Error(`unexpected ${url}`)
  })
}

beforeEach(() => {
  authFetchMock.mockReset()
  route()
})

const section = (id: string) => screen.getByTestId(`fin-section-${id}`)

describe('Financial Center — sections from a mocked Vault summary', () => {
  it('the /financial page mounts the Financial Center', async () => {
    render(<FinancialPage />)
    expect(await screen.findByRole('heading', { name: 'Financial Center' })).toBeInTheDocument()
    await screen.findByTestId('fin-paid-earnings')
  })

  it('requests the current brokerage year from the proxies on mount', async () => {
    render(<FinancialCenter now={NOW} navigate={jest.fn()} />)
    await screen.findByTestId('fin-paid-earnings')
    const urls = authFetchMock.mock.calls.map((c) => c[0])
    expect(urls).toContain('/api/vault/financial-summary?year=2026')
    expect(urls).toContain('/api/vault/financial-documents?year=2026')
    expect(urls).toContain('/api/vault/compensation')
  })

  it('Overview: paid earnings, payment count and pending payouts', async () => {
    render(<FinancialCenter now={NOW} navigate={jest.fn()} />)
    expect(await screen.findByTestId('fin-paid-earnings')).toHaveTextContent('$12,345.67')
    const ov = section('overview')
    expect(ov).toHaveTextContent('3 payments')
    expect(screen.getByTestId('fin-pending-amount')).toHaveTextContent('$2,500.00')
    expect(ov).toHaveTextContent('2 pending · 1 not yet calculated (not included)')
  })

  it('never labels these recorded figures an estimate', async () => {
    render(<FinancialCenter now={NOW} navigate={jest.fn()} />)
    await screen.findByTestId('fin-paid-earnings')
    for (const id of ['overview', 'payouts', 'documents', 'transaction-fees', 'technology-fees', 'payment-setup']) {
      expect(section(id).textContent ?? '').not.toMatch(/estimate|unverified/i)
    }
  })

  it('Annual cap progress reuses the CompensationTerms cap block', async () => {
    render(<FinancialCenter now={NOW} navigate={jest.fn()} />)
    const cap = section('cap')
    await waitFor(() => expect(within(cap).getByTestId('cap-block')).toBeInTheDocument())
    expect(within(cap).getByTestId('cap-verified')).toHaveTextContent('$5,000')
    expect(within(cap).getByTestId('cap-remaining')).toHaveTextContent('$20,000')
  })

  it('Payouts: pending and confirmed with date, method, reference; returned shown distinctly', async () => {
    render(<FinancialCenter now={NOW} navigate={jest.fn()} />)
    await screen.findByTestId('fin-paid-earnings')
    expect(screen.getByTestId('fin-pending-p1')).toHaveTextContent('9 Palm Ave')
    expect(screen.getByTestId('fin-pending-p2')).toHaveTextContent('Not yet calculated')
    const paid = screen.getByTestId('fin-payout-l1')
    expect(paid).toHaveTextContent('3/14/2026')
    expect(paid).toHaveTextContent('Wire')
    expect(paid).toHaveTextContent('WIRE-77')
    expect(paid).toHaveTextContent('$8,000.00')
    expect(screen.getByTestId('fin-payout-status-l1')).toHaveTextContent('Paid')
    expect(screen.getByTestId('fin-payout-status-l2')).toHaveTextContent('Returned')
    expect(screen.getByTestId('fin-payout-l2').className).toMatch(/text-\[#71717A\]/)
    expect(section('payouts')).toHaveTextContent('not counted in paid earnings')
  })

  it('Documents: grouped, superseded marked, annual summary labelled not a 1099', async () => {
    render(<FinancialCenter now={NOW} navigate={jest.fn()} />)
    const docs = section('documents')
    await within(docs).findByText('Commission statements')
    expect(screen.getByTestId(`fin-doc-superseded-${DOC_OLD}`)).toHaveTextContent('Superseded')
    expect(screen.queryByTestId(`fin-doc-superseded-${DOC_CURRENT}`)).not.toBeInTheDocument()
    expect(within(docs).getByText('Annual summaries')).toBeInTheDocument()
    expect(within(docs).getByText('Not an IRS Form 1099.')).toBeInTheDocument()
    expect(within(docs).getAllByRole('button', { name: /^Download/ })).toHaveLength(3)
  })

  it('Transaction fees: year total and list', async () => {
    render(<FinancialCenter now={NOW} navigate={jest.fn()} />)
    expect(await screen.findByTestId('fin-txfee-total')).toHaveTextContent('$590.00')
    expect(section('transaction-fees')).toHaveTextContent('3 Lake St')
  })

  it('Technology fees: outstanding balance, waiver end date, invoice status', async () => {
    render(<FinancialCenter now={NOW} navigate={jest.fn()} />)
    expect(await screen.findByTestId('fin-tech-outstanding')).toHaveTextContent('$99.00')
    const waiver = screen.getByTestId('fin-tech-waiver')
    expect(waiver).toHaveTextContent('Ended')
    expect(section('technology-fees')).toHaveTextContent('Ended 3/31/2026')
    expect(screen.getByTestId('fin-invoice-b1')).toHaveTextContent('Overdue')
    expect(screen.getByTestId('fin-invoice-b1')).toHaveTextContent('May 2026')
    expect(screen.getByTestId('fin-invoice-b2')).toHaveTextContent('Waived')
  })

  it('Payment setup: W-9 label and payout method', async () => {
    render(<FinancialCenter now={NOW} navigate={jest.fn()} />)
    expect(await screen.findByTestId('fin-w9-status')).toHaveTextContent('Needs update')
    expect(screen.getByTestId('fin-payout-method')).toHaveTextContent('Check or wire')
  })

  it.each([
    ['not_recorded', 'Not recorded'],
    ['not_received', 'Not received'],
    ['received', 'Received'],
    ['verified', 'Verified'],
  ])('W-9 %s → %s', async (status, label) => {
    route({ summary: resp(200, { summary: { ...SUMMARY, payment_setup: { ...SUMMARY.payment_setup, w9_status: status } } }) })
    render(<FinancialCenter now={NOW} navigate={jest.fn()} />)
    expect(await screen.findByTestId('fin-w9-status')).toHaveTextContent(label)
  })

  it('year selector offers this year and two prior, and refetches on change', async () => {
    render(<FinancialCenter now={NOW} navigate={jest.fn()} />)
    await screen.findByTestId('fin-paid-earnings')
    const select = screen.getByRole('combobox', { name: 'Year' })
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['2026', '2025', '2024'])
    fireEvent.change(select, { target: { value: '2024' } })
    await waitFor(() =>
      expect(authFetchMock.mock.calls.map((c) => c[0])).toEqual(
        expect.arrayContaining(['/api/vault/financial-summary?year=2024', '/api/vault/financial-documents?year=2024']),
      ),
    )
  })
})

describe('Financial Center — Download', () => {
  it('calls the download proxy for that document and navigates to the returned URL', async () => {
    const navigate = jest.fn()
    render(<FinancialCenter now={NOW} navigate={navigate} />)
    const row = await screen.findByTestId(`fin-doc-${DOC_CURRENT}`)
    fireEvent.click(within(row).getByRole('button', { name: /^Download/ }))
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('https://signed.test/doc.pdf?token=abc'))
    expect(authFetchMock).toHaveBeenCalledWith(`/api/vault/financial-documents/${DOC_CURRENT}/download`)
  })

  it('a superseded version is still downloadable and announced as superseded', async () => {
    const navigate = jest.fn()
    render(<FinancialCenter now={NOW} navigate={navigate} />)
    const btn = await screen.findByRole('button', { name: /Download .*\(superseded\)/ })
    fireEvent.click(btn)
    await waitFor(() => expect(navigate).toHaveBeenCalled())
    expect(authFetchMock).toHaveBeenCalledWith(`/api/vault/financial-documents/${DOC_OLD}/download`)
  })

  it('a 404 from the proxy shows an error and does not navigate', async () => {
    route({ download: resp(404, { error: 'Not found' }) })
    const navigate = jest.fn()
    render(<FinancialCenter now={NOW} navigate={navigate} />)
    const row = await screen.findByTestId(`fin-doc-${DOC_CURRENT}`)
    fireEvent.click(within(row).getByRole('button', { name: /^Download/ }))
    expect(await screen.findByTestId('fin-download-error')).toHaveTextContent('no longer available')
    expect(navigate).not.toHaveBeenCalled()
  })
})

describe('Financial Center — loading, empty and error states', () => {
  it('shows a loading state before Vault answers', () => {
    authFetchMock.mockImplementation(() => new Promise(() => {}))
    render(<FinancialCenter now={NOW} navigate={jest.fn()} />)
    expect(screen.getByText('Loading your financial summary…')).toBeInTheDocument()
  })

  it('summary error (e.g. Vault not yet deployed) shows a visible error with Retry, not zeros', async () => {
    route({ summary: resp(404, { error: 'Not found' }) })
    render(<FinancialCenter now={NOW} navigate={jest.fn()} />)
    const err = await screen.findByTestId('fin-summary-error')
    expect(err).toHaveTextContent('Vault returned 404')
    expect(screen.queryByTestId('fin-paid-earnings')).not.toBeInTheDocument()
    route()
    fireEvent.click(within(err).getByRole('button', { name: 'Retry' }))
    expect(await screen.findByTestId('fin-paid-earnings')).toHaveTextContent('$12,345.67')
  })

  it('401 says the session may have expired', async () => {
    route({ summary: resp(401, {}), docs: resp(401, {}) })
    render(<FinancialCenter now={NOW} navigate={jest.fn()} />)
    expect(await screen.findByTestId('fin-summary-error')).toHaveTextContent('session may have expired')
    expect(await screen.findByTestId('fin-docs-error')).toHaveTextContent('session may have expired')
  })

  it('documents error is shown in the Documents section', async () => {
    route({ docs: resp(500, {}) })
    render(<FinancialCenter now={NOW} navigate={jest.fn()} />)
    expect(await screen.findByTestId('fin-docs-error')).toHaveTextContent('Vault returned 500')
  })

  it('empty year: no documents / payouts / fees messages', async () => {
    const empty: FinancialSummary = {
      ...SUMMARY,
      earnings: { paid_cents: 0, payment_count: 0 },
      payouts: { confirmed: [], pending: [] },
      transaction_fees: { year_total_cents: 0, items: [] },
      technology_fees: { invoices: [], outstanding_cents: 0, waiver_end_date: null, waiver_active: false },
    }
    route({ summary: resp(200, { summary: empty }), docs: resp(200, { documents: [] }) })
    render(<FinancialCenter now={NOW} navigate={jest.fn()} />)
    expect(await screen.findByText('No documents have been issued for 2026 yet.')).toBeInTheDocument()
    expect(screen.getByText('No payouts are pending.')).toBeInTheDocument()
    expect(screen.getByText('No payments recorded for 2026.')).toBeInTheDocument()
    expect(screen.getByText('No transaction fees recorded for 2026.')).toBeInTheDocument()
    expect(screen.getByText('No technology fee invoices.')).toBeInTheDocument()
    expect(screen.getByTestId('fin-paid-earnings')).toHaveTextContent('$0.00')
  })
})
