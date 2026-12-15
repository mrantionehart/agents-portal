/**
 * MDC-1 — My Memberships & MLS, mounted (jest + RTL, synthetic data).
 * Entry point visible, nonmember election submits as a declaration (no block,
 * no termination language), uploads go to the evidence forwarder with the
 * record id and never an agent/tenant id, a disclosure is acknowledged, a
 * refused caller sees nothing, and flag-off makes no request at all.
 */
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'

let mockFlag = true
jest.mock('../membership-flag', () => ({ membershipSectionEnabled: () => mockFlag }))

import MembershipsSection from '../MembershipsSection'

const VIEW = {
  memberships: [{ id: 'm1', association_name: 'Synthetic Association', declared_status: 'active', is_primary: true, verified_status: null, declared_renewal_date: '2027-01-31', renewal_date: null, renewal_date_verified: false, record_state: 'agent_submitted' }],
  mls_subscriptions: [{ id: 's1', mls_provider: 'Synthetic MLS', declared_status: 'active', verified_status: 'active', renewal_date: '2027-03-01' }],
  documentation_requests: [{ id: 'r1', description: 'Upload your renewal receipt', due_date: '2026-12-15' }],
  disclosures: [{ id: 'd1', disclosure_text: 'Synthetic disclosure text.', outcome: 'amount_pending_verification', amount_cents: null, agent_acknowledged_at: null }],
  policies: [{ key: 'membership_optional', title: 'Association membership is optional', summary: 'Synthetic summary' }],
  statuses: { brokerage_affiliation: 'affiliated', association_membership: 'nonmember', mls_access: 'active' },
  addendum: { title: 'Association Membership & Financial Responsibility Addendum', version: '2026-11-17-draft', released: false, executed: false },
  reimbursement_notices: [
    { id: 'n1', issuing_association: 'Synthetic Association', amount_cents: 61500, fiscal_period: '2027', rule_basis: 'Bylaws Art. X §3', calculation_method: '1 x DR dues',
      reimbursement_stage: 'noticed', objection_deadline: '2026-12-03T04:59:59.999Z' },
  ],
}

const fetchMock = jest.fn()
beforeEach(() => {
  mockFlag = true
  fetchMock.mockReset()
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === '/api/profile/memberships' && (!init || !init.method || init.method === 'GET')) return { ok: true, json: async () => VIEW }
    return { ok: true, json: async () => ({ ok: true }) }
  })
  ;(global as any).fetch = fetchMock
})

const posts = () => fetchMock.mock.calls.filter(([, i]) => i?.method === 'POST')

describe('MembershipsSection', () => {
  it('renders the section with the agent’s own records, requests, disclosure and policies', async () => {
    render(<MembershipsSection />)
    expect(await screen.findByRole('region', { name: 'My Memberships & MLS' })).toBeInTheDocument()
    expect(screen.getByText('MY MEMBERSHIPS & MLS')).toBeInTheDocument()
    expect(screen.getByText('Synthetic Association')).toBeInTheDocument()
    expect(screen.getByText('Submitted by you — awaiting review')).toBeInTheDocument()
    expect(screen.getByText(/your entry, not verified/)).toBeInTheDocument()
    expect(screen.getByText('Synthetic MLS')).toBeInTheDocument()
    expect(screen.getByText(/Upload your renewal receipt/)).toBeInTheDocument()
    expect(screen.getByText(/amount not yet known/)).toBeInTheDocument()
    expect(screen.getByText(/Association membership is optional/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Submit declaration/ })).toBeEnabled()
  })

  it('nonmember election submits a declaration only — no block, no termination language', async () => {
    render(<MembershipsSection />)
    fireEvent.click(await screen.findByLabelText('I am not currently a REALTOR® association member.'))
    expect(within(screen.getByRole('group', { name: 'Declare or report a change' })).queryByText(/terminat|deduct|blocked/i)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Submit declaration/ }))
    await waitFor(() => expect(posts()).toHaveLength(1))
    const [url, init] = posts()[0]
    expect(url).toBe('/api/profile/memberships')
    expect(JSON.parse(init.body)).toEqual({ kind: 'membership', declared_status: 'nonmember', association_name: null })
    expect(await screen.findByRole('status')).toHaveTextContent('Declaration submitted for review.')
  })

  it('member declaration carries declaration fields only', async () => {
    render(<MembershipsSection />)
    fireEvent.change(await screen.findByLabelText('Association'), { target: { value: 'Synthetic Association' } })
    fireEvent.change(screen.getByLabelText('Membership number'), { target: { value: 'X-1' } })
    fireEvent.click(screen.getByRole('button', { name: /Submit declaration/ }))
    await waitFor(() => expect(posts()).toHaveLength(1))
    const body = JSON.parse(posts()[0][1].body)
    expect(body).toEqual({ kind: 'membership', declared_status: 'active', association_name: 'Synthetic Association', is_primary: true, membership_number: 'X-1', declared_renewal_date: null })
  })

  it('uploads evidence against the membership id, never an agent or tenant id', async () => {
    render(<MembershipsSection />)
    const input = await screen.findByLabelText('Upload evidence for Synthetic Association')
    const file = new File(['%PDF'], 'receipt.pdf', { type: 'application/pdf' })
    fireEvent.change(input, { target: { files: [file] } })
    await waitFor(() => expect(posts()).toHaveLength(1))
    const [url, init] = posts()[0]
    expect(url).toBe('/api/profile/memberships/evidence')
    const fd = init.body as FormData
    expect(fd.get('kind')).toBe('membership_confirmation')
    expect(fd.get('membership_id')).toBe('m1')
    expect(fd.get('agent_id')).toBeNull()
    expect(fd.get('tenant_id')).toBeNull()
  })

  it('acknowledges a disclosure', async () => {
    render(<MembershipsSection />)
    const card = await screen.findByTestId('ap-disclosure-d1')
    fireEvent.click(within(card).getByRole('button', { name: 'I acknowledge this disclosure' }))
    await waitFor(() => expect(posts()[0][0]).toBe('/api/profile/memberships/disclosures/d1/acknowledge'))
  })

  it('hides itself when Vault refuses the caller', async () => {
    fetchMock.mockImplementation(async () => ({ ok: false, status: 403, json: async () => ({}) }))
    const { container } = render(<MembershipsSection />)
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(container).toBeEmptyDOMElement()
  })

  it('flag off: renders nothing and makes no request', () => {
    mockFlag = false
    const { container } = render(<MembershipsSection />)
    expect(container).toBeEmptyDOMElement()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('shows three separate statuses and the addendum status (consolidated)', async () => {
    render(<MembershipsSection />)
    const dl = await screen.findByLabelText('Your statuses')
    expect(within(dl).getByText('Affiliated')).toBeInTheDocument()
    expect(within(dl).getByText('Not a member')).toBeInTheDocument()
    expect(screen.getByTestId('ap-addendum-status')).toHaveTextContent(/not executed/)
  })

  it('"intend to join" is recorded as a pending declaration', async () => {
    render(<MembershipsSection />)
    fireEvent.click(await screen.findByLabelText('I intend to obtain or maintain qualifying REALTOR® membership'))
    fireEvent.click(screen.getByRole('button', { name: /Submit declaration/ }))
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(JSON.parse(posts()[0][1].body)).toEqual({ kind: 'membership', declared_status: 'pending', association_name: null })
  })

  it('the agent can object in writing to a reimbursement notice', async () => {
    render(<MembershipsSection />)
    const card = await screen.findByTestId('ap-reimbursement-n1')
    expect(within(card).getByText(/Nothing is deducted from your commissions/)).toBeInTheDocument()
    const btn = within(card).getByRole('button', { name: 'Submit objection' })
    expect(btn).toBeDisabled()
    fireEvent.change(within(card).getByLabelText('Objection to Synthetic Association notice'), { target: { value: 'I paid the association directly.' } })
    fireEvent.click(btn)
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(posts()[0][0]).toBe('/api/profile/memberships/reimbursements/n1/object')
    expect(JSON.parse(posts()[0][1].body)).toEqual({ objection: 'I paid the association directly.' })
  })

  // Production QA 2026-11-19: on the dark-themed profile page this WHITE card
  // inherited light text, so unstyled labels (association name, the four
  // declaration options, their legend) and typed input text were invisible.
  // jsdom applies no stylesheet, so this pins the colour CONTRACT; the visual
  // was verified in the production browser.
  it('white card on a dark page: the section forces dark text, and every text input sets its own background and text colour', async () => {
    render(<MembershipsSection />)
    const section = await screen.findByRole('region', { name: 'My Memberships & MLS' })
    expect(section.className).toMatch(/\bbg-white\b/)
    expect(section.className).toMatch(/\btext-gray-900\b/)
    const fields = section.querySelectorAll('input:not([type=file]):not([type=radio]):not([type=checkbox]), textarea')
    expect(fields.length).toBeGreaterThan(0)
    fields.forEach((el) => {
      expect(el.className).toMatch(/\bbg-white\b/)
      expect(el.className).toMatch(/\btext-gray-900\b/)
    })
  })

  // R7d — the agent sees the exact stored notice and final demand, the payments
  // and credits recorded by the Broker of Record and the balance, and can upload
  // a document about the notice on that case only.
  it('R7d: a determined case shows the stored notice, the final demand, payments and balance; upload targets the case', async () => {
    const R7D = {
      ...VIEW,
      reimbursement_notices: [{
        id: 'n9', issuing_association: 'MIAMI REALTORS', amount_cents: 61500, fiscal_period: '2027', rule_basis: 'Bylaws Art. X §2(B)', calculation_method: '1 x DR dues',
        reimbursement_stage: 'determined', determination: 'reduced', determined_amount_cents: 30000, determination_reason: 'Partial credit for proof of payment', payment_due_at: '2027-01-30T00:00:00Z',
        itemized_notice: { body_text: 'ITEMIZED REIMBURSEMENT NOTICE\nSynthetic text' },
        final_demand: { body_text: 'FINAL REIMBURSEMENT DEMAND\nAmount due: $250.00' },
        payments: [{ entry_kind: 'credit_prior_recovery', amount_cents: 5000, effective_on: '2026-12-01' }, { entry_kind: 'payment_received', amount_cents: 20000, effective_on: '2027-01-05' }],
        balance: { paid_cents: 20000, credited_cents: 5000, waived_cents: 0, applied_cents: 25000, outstanding_cents: 5000 },
      }],
    }
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/profile/memberships' && (!init || !init.method || init.method === 'GET')) return { ok: true, json: async () => R7D }
      return { ok: true, json: async () => ({ ok: true }) }
    })
    render(<MembershipsSection />)
    const box = await screen.findByTestId('ap-reimbursement-n9')
    expect(within(box).getByTestId('ap-balance-n9')).toHaveTextContent('outstanding $50.00')
    expect(within(box).getByRole('list', { name: 'Payments and credits' })).toHaveTextContent('2027-01-05 · payment received · $200.00')
    expect(within(box).getByTestId('ap-notice-text-n9')).toHaveTextContent('ITEMIZED REIMBURSEMENT NOTICE')
    expect(within(box).getByTestId('ap-demand-text-n9')).toHaveTextContent('Amount due: $250.00')
    const input = within(box).getByLabelText('Upload a document about the MIAMI REALTORS notice')
    fireEvent.change(input, { target: { files: [new File(['%PDF'], 'paid.pdf', { type: 'application/pdf' })] } })
    await waitFor(() => expect(posts()).toHaveLength(1))
    const fd = posts()[0][1].body as FormData
    expect(fd.get('kind')).toBe('reimbursement_agent_response')
    expect(fd.get('financial_item_id')).toBe('n9')
    expect(fd.get('agent_id')).toBeNull()
  })
})

it('keeps objections available and sends a receipt only on explicit acknowledgment of the displayed document', async () => {
  const doc = { id: 'd1', body_sha256: 'a'.repeat(64), body_text: 'Fictional itemized notice.' }
  fetchMock.mockImplementation(async () => ({ ok: true, json: async () => ({
    ...VIEW, reimbursement_notices: [{ ...VIEW.reimbursement_notices[0], receipt_state: 'pending', objection_deadline: null, itemized_notice: doc }],
  }) }))
  render(<MembershipsSection />)
  await screen.findByText(/Your objection window is open/)
  fireEvent.click(screen.getByText('Read the itemized notice'))
  expect(posts()).toHaveLength(0)
  expect(screen.getByText('Submit objection')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /I acknowledge receipt of this specific notice/ }))
  await waitFor(() => expect(posts()).toHaveLength(1))
  expect(JSON.parse(posts()[0][1].body)).toEqual({ action: 'portal', document_id: doc.id, sha256: doc.body_sha256 })
})
