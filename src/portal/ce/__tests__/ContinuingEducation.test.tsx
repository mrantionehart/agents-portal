/**
 * @jest-environment jsdom
 */
// ============================================================================
// AGENT-CE-1 — Continuing Education screen, MOUNTED
// ============================================================================
// The REAL authFetch runs (only @supabase/ssr is faked, as in
// lib/__tests__/supabase.test.ts), so these tests see the request exactly as
// it leaves the browser: URL, method, Bearer token and multipart body.
// Jest, not vitest — AP runs `jest`.
// ============================================================================

jest.mock('@supabase/ssr', () => {
  const callbacks: Array<(event: string, session: unknown) => void> = []
  const auth = {
    getSession: jest.fn(async () => ({ data: { session: null }, error: null })),
    refreshSession: jest.fn(async () => ({ data: { session: null }, error: null })),
    onAuthStateChange: (cb: (event: string, session: unknown) => void) => {
      callbacks.push(cb)
      return { data: { subscription: { unsubscribe: () => undefined } } }
    },
  }
  return {
    createBrowserClient: () => ({ auth }),
    __trigger: (event: string, session: unknown) => {
      for (const cb of [...callbacks]) cb(event, session)
    },
  }
})

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'

// eslint-disable-next-line @typescript-eslint/no-var-requires
const ssrMock = require('@supabase/ssr') as { __trigger: (e: string, s: unknown) => void }

import ContinuingEducation from '@/src/portal/ce/ContinuingEducation'
import { NETWORK_MESSAGE, NOT_ENABLED_MESSAGE, VAULT_API_URL, type CeSubmission, type CeSummary } from '@/src/portal/ce/ce-api'

const SUMMARY_URL = `${VAULT_API_URL}/ce/summary`
const LIST_URL = `${VAULT_API_URL}/ce/submissions`

type Call = { url: string; method: string; auth: string | null; body: unknown }
let calls: Call[] = []
let summary: CeSummary
let submissions: CeSubmission[]
let postReply: { status: number; body: unknown } | 'network'
let listReply: { status: number; body: unknown } | 'network' | null

const res = (status: number, body: unknown) =>
  ({ ok: status < 400, status, json: async () => body }) as unknown as Response

const SUM = (over: Partial<CeSummary> = {}): CeSummary => ({
  status: 'none', verified: false, hours_completed: null, hours_required_recorded: 14,
  renewal_date: null, verified_at: null, verified_by_name: null, pending_submissions: 0, ...over,
})
const ROW = (over: Partial<CeSubmission> = {}): CeSubmission => ({
  id: 'r1', requirement_kind: 'ce_14', cycle_end_date: '2027-03-31', hours_reported: '14.0', completed_on: '2026-11-20',
  provider: 'FL School', course_title: 'Core Law', source: 'agent_reported', status: 'submitted',
  submitted_at: '2026-11-29T17:00:00Z', reviewed_at: null, review_note: null, has_certificate: false, ...over,
})

beforeEach(() => {
  calls = []
  summary = SUM()
  submissions = []
  postReply = { status: 201, body: { submission: ROW({ id: 'new' }) } }
  listReply = null
  ssrMock.__trigger('INITIAL_SESSION', { access_token: 'AGENT-TOKEN' })
  global.fetch = jest.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    const u = String(url)
    const method = init?.method ?? 'GET'
    calls.push({ url: u, method, auth: new Headers(init?.headers).get('Authorization'), body: init?.body ?? null })
    if (u === SUMMARY_URL) return res(200, { ce: summary })
    if (u === LIST_URL && method === 'GET') {
      if (listReply === 'network') throw new TypeError('Failed to fetch')
      return listReply ? res(listReply.status, listReply.body) : res(200, { submissions })
    }
    if (u === LIST_URL && method === 'POST') {
      if (postReply === 'network') throw new TypeError('Failed to fetch')
      return res(postReply.status, postReply.body)
    }
    return res(404, {})
  }) as unknown as typeof fetch
})

describe('recorded CE — three distinct states, never an automatic certification', () => {
  it('Not on record: no hours figure, no 0, no requirement presented', async () => {
    render(<ContinuingEducation />)
    expect(await screen.findByTestId('ce-record-label')).toHaveTextContent('Not on record')
    expect(screen.getByTestId('ce-record')).not.toHaveTextContent(/hours:\s*0/i)
    expect(screen.queryByTestId('ce-required')).toBeNull()
    expect(screen.getByText(/Submitting does not certify or verify anything/)).toBeInTheDocument()
    expect(document.body).not.toHaveTextContent(/certified|automatically/i)
  })

  it('Verified by Broker of Record on <date>, with hours and the required figure labelled "as recorded"', async () => {
    summary = SUM({ status: 'verified', verified: true, hours_completed: 14, renewal_date: '2027-03-31', verified_at: '2026-11-30T15:00:00Z', verified_by_name: 'Bor One' })
    render(<ContinuingEducation />)
    expect(await screen.findByTestId('ce-record-label')).toHaveTextContent('Verified by Broker of Record (Bor One) on 11/30/2026')
    expect(screen.getByText('Verified hours: 14')).toBeInTheDocument()
    expect(screen.getByTestId('ce-required')).toHaveTextContent('Required hours (as recorded): 14')
  })

  it('Agent-reported, pending review', async () => {
    summary = SUM({ status: 'pending', pending_submissions: 1 })
    render(<ContinuingEducation />)
    expect(await screen.findByTestId('ce-record-label')).toHaveTextContent('Agent-reported, pending review')
    expect(screen.queryByText(/Verified hours/)).toBeNull()
  })

  it('reads the summary and list from Vault with the agent\'s own Bearer token', async () => {
    render(<ContinuingEducation />)
    await screen.findByTestId('ce-record-label')
    expect(calls.map((c) => [c.url, c.method, c.auth])).toEqual(
      expect.arrayContaining([
        [SUMMARY_URL, 'GET', 'Bearer AGENT-TOKEN'],
        [LIST_URL, 'GET', 'Bearer AGENT-TOKEN'],
      ]),
    )
  })
})

describe('submit', () => {
  it('sends multipart with the certificate to Vault POST /api/ce/submissions with the agent token, then shows the result', async () => {
    render(<ContinuingEducation />)
    await screen.findByTestId('ce-record-label')
    fireEvent.change(screen.getByLabelText('Requirement'), { target: { value: 'post_licensing_45' } })
    fireEvent.change(screen.getByLabelText('Hours completed'), { target: { value: '45' } })
    fireEvent.change(screen.getByLabelText('Renewal (cycle end) date'), { target: { value: '2027-09-30' } })
    fireEvent.change(screen.getByLabelText('Completed on'), { target: { value: '2026-11-15' } })
    fireEvent.change(screen.getByLabelText('Course title'), { target: { value: 'Post-licensing' } })
    fireEvent.change(screen.getByLabelText('Provider / school'), { target: { value: 'FL School' } })
    const cert = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])], 'cert.pdf', { type: 'application/pdf' })
    fireEvent.change(screen.getByLabelText('Certificate'), { target: { files: [cert] } })
    submissions = [ROW({ id: 'new', requirement_kind: 'post_licensing_45', hours_reported: '45.0' })]
    fireEvent.click(screen.getByRole('button', { name: 'Submit for review' }))

    expect(await screen.findByTestId('ce-form-ok')).toHaveTextContent('not verified until then')
    const post = calls.find((c) => c.method === 'POST')!
    expect(post.url).toBe(LIST_URL)
    expect(post.auth).toBe('Bearer AGENT-TOKEN')
    expect(post.body).toBeInstanceOf(FormData)
    const fd = post.body as FormData
    expect(Object.fromEntries([...fd.entries()].filter(([k]) => k !== 'certificate'))).toEqual({
      requirement_kind: 'post_licensing_45', hours_reported: '45', cycle_end_date: '2027-09-30',
      completed_on: '2026-11-15', course_title: 'Post-licensing', provider: 'FL School',
    })
    expect((fd.get('certificate') as File).name).toBe('cert.pdf')
    for (const k of ['agent_id', 'tenant_id', 'status', 'source']) expect(fd.has(k)).toBe(false)
    // List reloaded and shows the new pending row.
    const rows = await screen.findAllByTestId('ce-submission-row')
    expect(within(rows[0]).getByTestId('ce-row-status')).toHaveTextContent('Pending Broker of Record review')
  })

  it('missing hours: refused client-side, nothing sent', async () => {
    render(<ContinuingEducation />)
    await screen.findByTestId('ce-record-label')
    fireEvent.click(screen.getByRole('button', { name: 'Submit for review' }))
    expect(await screen.findByTestId('ce-form-error')).toHaveTextContent('Enter the hours completed')
    expect(calls.some((c) => c.method === 'POST')).toBe(false)
  })

  it('503 ce_submissions_not_enabled shows a clear message', async () => {
    postReply = { status: 503, body: { error: 'ce_submissions_not_enabled' } }
    render(<ContinuingEducation />)
    await screen.findByTestId('ce-record-label')
    fireEvent.change(screen.getByLabelText('Hours completed'), { target: { value: '14' } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit for review' }))
    expect(await screen.findByTestId('ce-form-error')).toHaveTextContent(NOT_ENABLED_MESSAGE)
  })

  it('a network error shows a clear message', async () => {
    postReply = 'network'
    render(<ContinuingEducation />)
    await screen.findByTestId('ce-record-label')
    fireEvent.change(screen.getByLabelText('Hours completed'), { target: { value: '14' } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit for review' }))
    expect(await screen.findByTestId('ce-form-error')).toHaveTextContent(NETWORK_MESSAGE)
  })

  it('Vault validation details are shown', async () => {
    postReply = { status: 400, body: { error: 'Invalid submission', details: ['completed_on cannot be in the future'] } }
    render(<ContinuingEducation />)
    await screen.findByTestId('ce-record-label')
    fireEvent.change(screen.getByLabelText('Hours completed'), { target: { value: '14' } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit for review' }))
    expect(await screen.findByTestId('ce-form-error')).toHaveTextContent('completed_on cannot be in the future')
  })

  it('503 on load (schema not enabled) shows the clear message', async () => {
    listReply = { status: 503, body: { error: 'ce_submissions_not_enabled' } }
    render(<ContinuingEducation />)
    expect(await screen.findByTestId('ce-load-error')).toHaveTextContent(NOT_ENABLED_MESSAGE)
  })

  it('a network error on load shows the clear message', async () => {
    listReply = 'network'
    render(<ContinuingEducation />)
    expect(await screen.findByTestId('ce-load-error')).toHaveTextContent(NETWORK_MESSAGE)
  })
})

describe('own submissions + correct and resubmit', () => {
  it('status labels and the Broker of Record note; rejected row pre-fills the form and resubmits as NEW', async () => {
    submissions = [
      ROW({ id: 'p', status: 'submitted', requirement_kind: 'other', cycle_end_date: null, submitted_at: '2026-11-30T17:00:00Z' }),
      ROW({ id: 'v', status: 'verified', requirement_kind: 'post_licensing_45', reviewed_at: '2026-11-30T15:00:00Z', submitted_at: '2026-11-28T17:00:00Z' }),
      ROW({ id: 'x', status: 'rejected', hours_reported: '3.0', provider: 'Old School', course_title: 'Law 2023', reviewed_at: '2026-11-30T16:00:00Z', review_note: 'Certificate is for 2023', submitted_at: '2026-11-27T17:00:00Z' }),
    ]
    render(<ContinuingEducation />)
    const rows = await screen.findAllByTestId('ce-submission-row')
    expect(rows.map((r) => within(r).getByTestId('ce-row-status').textContent)).toEqual([
      'Pending Broker of Record review', 'Verified by Broker of Record', 'Rejected by Broker of Record',
    ])
    expect(within(rows[2]).getByTestId('ce-row-note')).toHaveTextContent("Broker of Record's note: Certificate is for 2023")
    expect(within(rows[0]).queryByRole('button', { name: 'Correct and resubmit' })).toBeNull()
    expect(within(rows[1]).queryByRole('button', { name: 'Correct and resubmit' })).toBeNull()

    fireEvent.click(within(rows[2]).getByRole('button', { name: 'Correct and resubmit' }))
    expect(screen.getByTestId('ce-correcting')).toHaveTextContent('the rejected one stays on record')
    expect(screen.getByLabelText('Requirement')).toHaveValue('ce_14')
    expect(screen.getByLabelText('Hours completed')).toHaveValue(3)
    expect(screen.getByLabelText('Renewal (cycle end) date')).toHaveValue('2027-03-31')
    expect(screen.getByLabelText('Course title')).toHaveValue('Law 2023')
    expect(screen.getByLabelText('Provider / school')).toHaveValue('Old School')

    fireEvent.change(screen.getByLabelText('Hours completed'), { target: { value: '14' } })
    fireEvent.change(screen.getByLabelText('Course title'), { target: { value: 'Law 2026' } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit correction' }))
    await screen.findByTestId('ce-form-ok')
    const post = calls.find((c) => c.method === 'POST')!
    expect(post.url).toBe(LIST_URL) // a NEW submission — no route touches the rejected row
    const fd = post.body as FormData
    expect(fd.get('hours_reported')).toBe('14')
    expect(fd.get('course_title')).toBe('Law 2026')
    expect(fd.get('cycle_end_date')).toBe('2027-03-31')
    expect(fd.has('id')).toBe(false)
  })

  it('a rejected row already corrected by a later submission for the same cycle says so instead of offering resubmit', async () => {
    submissions = [
      ROW({ id: 'new', status: 'submitted', submitted_at: '2026-12-01T10:00:00Z' }),
      ROW({ id: 'x', status: 'rejected', reviewed_at: '2026-11-30T16:00:00Z', review_note: 'Wrong year', submitted_at: '2026-11-27T17:00:00Z' }),
    ]
    render(<ContinuingEducation />)
    const rows = await screen.findAllByTestId('ce-submission-row')
    expect(within(rows[1]).getByTestId('ce-row-corrected')).toHaveTextContent('Corrected — resubmitted')
    expect(within(rows[1]).queryByRole('button', { name: 'Correct and resubmit' })).toBeNull()
  })
})
