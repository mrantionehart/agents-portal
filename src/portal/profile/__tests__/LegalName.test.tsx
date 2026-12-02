/**
 * @jest-environment jsdom
 */
// ============================================================================
// LEGAL-IDENTITY-1 — Profile → Legal name, MOUNTED
// ============================================================================
// The REAL authFetch runs (only @supabase/ssr is faked, as in the CE and
// discrepancy suites), so the Vault requests are asserted exactly as they
// leave the browser: URL, method, the agent's own Bearer token and the
// multipart body — which carries no agent id or tenant id. The legal name is
// read-only; a request changes nothing until the Broker of Record approves.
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
import '@testing-library/jest-dom'

// eslint-disable-next-line @typescript-eslint/no-var-requires
const ssrMock = require('@supabase/ssr') as { __trigger: (e: string, s: unknown) => void }

import LegalName from '@/src/portal/profile/LegalName'
import { VAULT_API_URL } from '@/src/portal/profile/license-discrepancy-api'
import { LEGAL_NOT_ENABLED_MESSAGE } from '@/src/portal/profile/legal-name-api'

const URL_ = `${VAULT_API_URL}/license/legal-name`
type Call = { url: string; method: string; auth: string | null; form: Record<string, unknown> | null }
let calls: Call[] = []
let getBody: unknown
let postReply: { status: number; body: unknown }
const res = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body }) as unknown as Response

const ON_RECORD = { first_name: 'Avery', middle_name: 'Jane', last_name: 'Quill', suffix: null, source: 'onboarding' }

beforeEach(() => {
  calls = []
  postReply = { status: 201, body: { request: { id: 'r1' } } }
  getBody = { enabled: true, legal_name: ON_RECORD, can_request: true, requests: [] }
  ssrMock.__trigger('INITIAL_SESSION', { access_token: 'AGENT-TOKEN' })
  global.fetch = jest.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const body = init?.body
    calls.push({
      url: String(url),
      method,
      auth: new Headers(init?.headers).get('Authorization'),
      form: body instanceof FormData ? Object.fromEntries(body.entries()) : null,
    })
    return method === 'POST' ? res(postReply.status, postReply.body) : res(200, getBody)
  }) as unknown as typeof fetch
})

describe('legal name on record', () => {
  it('is shown read-only with the Broker of Record note', async () => {
    render(<LegalName />)
    const input = await screen.findByLabelText('Legal name on record')
    expect(input).toHaveValue('Avery Jane Quill')
    expect(input).toBeDisabled()
    expect(screen.getByTestId('legal-name')).toHaveTextContent('Legal name on record — changes are reviewed by your Broker of Record')
    expect(calls[0]).toMatchObject({ url: URL_, method: 'GET', auth: 'Bearer AGENT-TOKEN' })
  })

  it('none on record → "Not on record"', async () => {
    getBody = { enabled: true, legal_name: null, can_request: true, requests: [] }
    render(<LegalName />)
    expect(await screen.findByLabelText('Legal name on record')).toHaveValue('Not on record')
  })

  it('before the Vault migration: not enabled, no request button', async () => {
    getBody = { enabled: false, legal_name: null, can_request: false, requests: [] }
    render(<LegalName />)
    expect(await screen.findByTestId('legal-name-not-enabled')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Request legal name change' })).toBeNull()
  })

  it('a non-agent account sees no request button', async () => {
    getBody = { enabled: true, legal_name: ON_RECORD, can_request: false, requests: [] }
    render(<LegalName />)
    await screen.findByLabelText('Legal name on record')
    expect(screen.queryByRole('button', { name: 'Request legal name change' })).toBeNull()
  })
})

describe('Request legal name change', () => {
  it('opens a form, requires name + reason, posts multipart to Vault with the Bearer token, then shows pending', async () => {
    render(<LegalName />)
    fireEvent.click(await screen.findByRole('button', { name: 'Request legal name change' }))
    const form = await screen.findByTestId('legal-name-form')
    fireEvent.click(within(form).getByRole('button', { name: 'Send to Broker of Record' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Enter your legal first and last name')
    expect(calls.filter((c) => c.method === 'POST')).toEqual([])

    fireEvent.change(within(form).getByLabelText('Legal first name'), { target: { value: 'Avery' } })
    fireEvent.change(within(form).getByLabelText('Legal last name'), { target: { value: 'Wed' } })
    fireEvent.change(within(form).getByLabelText('Reason (e.g. marriage, court order)'), { target: { value: 'Marriage' } })
    getBody = {
      enabled: true, legal_name: ON_RECORD, can_request: true,
      requests: [{ id: 'r1', status: 'submitted', source: 'agent_request', new_first_name: 'Avery', new_middle_name: null, new_last_name: 'Wed', new_suffix: null, submitted_at: '2026-12-02', review_note: null }],
    }
    fireEvent.click(within(form).getByRole('button', { name: 'Send to Broker of Record' }))
    await waitFor(() => expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1))
    const post = calls.find((c) => c.method === 'POST')!
    expect(post).toEqual({ url: URL_, method: 'POST', auth: 'Bearer AGENT-TOKEN', form: { first_name: 'Avery', middle_name: '', last_name: 'Wed', suffix: '', reason: 'Marriage' } })
    expect(await screen.findByTestId('legal-name-pending')).toHaveTextContent('Change requested to Avery Wed — waiting for your Broker of Record')
    expect(screen.queryByRole('button', { name: 'Request legal name change' })).toBeNull()
    // Nothing changed on record.
    expect(screen.getByLabelText('Legal name on record')).toHaveValue('Avery Jane Quill')
  })

  it('Vault not migrated yet → says so, nothing sent', async () => {
    postReply = { status: 503, body: { error: 'legal_identity_not_enabled' } }
    render(<LegalName />)
    fireEvent.click(await screen.findByRole('button', { name: 'Request legal name change' }))
    const form = await screen.findByTestId('legal-name-form')
    fireEvent.change(within(form).getByLabelText('Legal first name'), { target: { value: 'Avery' } })
    fireEvent.change(within(form).getByLabelText('Legal last name'), { target: { value: 'Wed' } })
    fireEvent.change(within(form).getByLabelText('Reason (e.g. marriage, court order)'), { target: { value: 'Marriage' } })
    fireEvent.click(within(form).getByRole('button', { name: 'Send to Broker of Record' }))
    expect(await screen.findByRole('status')).toHaveTextContent(LEGAL_NOT_ENABLED_MESSAGE)
  })
})
