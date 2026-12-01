/**
 * @jest-environment jsdom
 */
// ============================================================================
// LICENSE-READONLY-1 — Profile → Licence, MOUNTED
// ============================================================================
// The REAL authFetch runs (only @supabase/ssr is faked, as in the CE suite),
// so the discrepancy request is asserted exactly as it leaves the browser:
// Vault URL, method, the agent's own Bearer token and the JSON body — which
// carries no agent id, tenant id or "corrected" values.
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

import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import '@testing-library/jest-dom'

// eslint-disable-next-line @typescript-eslint/no-var-requires
const ssrMock = require('@supabase/ssr') as { __trigger: (e: string, s: unknown) => void }

import LicenseDetails, { type LicenseProfile } from '@/src/portal/profile/LicenseDetails'
import { NOT_ENABLED_MESSAGE, VAULT_API_URL } from '@/src/portal/profile/license-discrepancy-api'

const URL_ = `${VAULT_API_URL}/license/discrepancy`
type Call = { url: string; method: string; auth: string | null; body: unknown }
let calls: Call[] = []
let reply: { status: number; body: unknown }
const res = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body }) as unknown as Response

beforeEach(() => {
  calls = []
  reply = { status: 201, body: { report: { id: 'r1' } } }
  ssrMock.__trigger('INITIAL_SESSION', { access_token: 'AGENT-TOKEN' })
  global.fetch = jest.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(url), method: init?.method ?? 'GET', auth: new Headers(init?.headers).get('Authorization'), body: init?.body ? JSON.parse(String(init.body)) : null })
    return res(reply.status, reply.body)
  }) as unknown as typeof fetch
})

const VERIFIED: LicenseProfile = { role: 'agent', license_number: 'SL1234567', license_state: 'FL', license_status: 'verified_active', license_expiration_date: '2027-03-31' }

describe('registry-verified licence', () => {
  it('shows number, state, status and expiration read-only — no editable licence input', () => {
    const onChange = jest.fn()
    render(<LicenseDetails profile={VERIFIED} value="SL1234567" onChange={onChange} />)
    const input = screen.getByLabelText('License Number')
    expect(input).toBeDisabled()
    expect(input).toHaveValue('SL1234567')
    fireEvent.change(input, { target: { value: 'SL0000000' } })
    expect(onChange).not.toHaveBeenCalled()
    const facts = screen.getByTestId('license-registry-facts')
    expect(facts).toHaveTextContent('State: FL')
    expect(facts).toHaveTextContent('Status: Active — verified with the state registry')
    expect(facts).toHaveTextContent('Expires: 2027-03-31')
    expect(facts).toHaveTextContent('cannot be edited here')
  })

  it('Report a discrepancy → sends the report to Vault with the agent token and confirms it', async () => {
    render(<LicenseDetails profile={VERIFIED} value="SL1234567" onChange={() => undefined} />)
    fireEvent.click(screen.getByRole('button', { name: 'Report a discrepancy' }))
    expect(screen.getByTestId('license-discrepancy-form')).toBeVisible()
    fireEvent.click(screen.getByLabelText('Expiration date'))
    fireEvent.change(screen.getByLabelText('Details for your Broker of Record'), { target: { value: 'I renewed on 10/12.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send to Broker of Record' }))

    expect(await screen.findByTestId('license-discrepancy-ok')).toHaveTextContent('Sent to your Broker of Record for review')
    expect(calls).toEqual([{ url: URL_, method: 'POST', auth: 'Bearer AGENT-TOKEN', body: { fields: ['license_expiration_date'], message: 'I renewed on 10/12.' } }])
    expect(screen.queryByTestId('license-discrepancy-form')).toBeNull()
  })

  it('refuses to send an empty report, without a request', async () => {
    render(<LicenseDetails profile={VERIFIED} value="" onChange={() => undefined} />)
    fireEvent.click(screen.getByRole('button', { name: 'Report a discrepancy' }))
    fireEvent.click(screen.getByRole('button', { name: 'Send to Broker of Record' }))
    expect(await screen.findByTestId('license-discrepancy-error')).toHaveTextContent('Choose what looks wrong')
    expect(calls).toEqual([])
  })

  it('says so when Vault has not enabled reports yet (503) — nothing claimed as sent', async () => {
    reply = { status: 503, body: { error: 'license_discrepancy_not_enabled' } }
    render(<LicenseDetails profile={VERIFIED} value="" onChange={() => undefined} />)
    fireEvent.click(screen.getByRole('button', { name: 'Report a discrepancy' }))
    fireEvent.click(screen.getByLabelText('Licence number'))
    fireEvent.change(screen.getByLabelText('Details for your Broker of Record'), { target: { value: 'Wrong number' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send to Broker of Record' }))
    expect(await screen.findByTestId('license-discrepancy-error')).toHaveTextContent(NOT_ENABLED_MESSAGE)
    expect(screen.queryByTestId('license-discrepancy-ok')).toBeNull()
  })
})

describe('licence not yet matched by the registry', () => {
  it('stays editable for onboarding and still offers a report', () => {
    const onChange = jest.fn()
    render(<LicenseDetails profile={{ role: 'new_agent', license_number: null, license_status: 'missing' }} value="" onChange={onChange} />)
    const input = screen.getByLabelText('License Number')
    expect(input).toBeEnabled()
    fireEvent.change(input, { target: { value: 'SL7654321' } })
    expect(onChange).toHaveBeenCalledWith('SL7654321')
    expect(screen.queryByTestId('license-registry-facts')).toBeNull()
    expect(screen.getByRole('button', { name: 'Report a discrepancy' })).toBeVisible()
  })
})

describe('non-agent roles', () => {
  it('a broker sees the read-only licence but no report button (reports are agent-only in Vault)', () => {
    render(<LicenseDetails profile={{ ...VERIFIED, role: 'broker' }} value="" onChange={() => undefined} />)
    expect(screen.getByLabelText('License Number')).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Report a discrepancy' })).toBeNull()
  })
})
