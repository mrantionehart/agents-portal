/**
 * @jest-environment jsdom
 */
// ============================================================================
// FIN-CENTER-1 — Commissions summary cards are THIS calendar year, by paid_at
// ============================================================================
// The cards were all-time sums while Settings → Earnings called them "YTD".
// They now count only commissions PAID in the brokerage's current calendar
// year (America/New_York) and say so: "This year (YYYY)". The table below
// still lists every commission.
// ============================================================================

import React from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import '@testing-library/jest-dom'

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
}))
jest.mock('../../providers', () => {
  const u = { id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', email: 'a@x.co' }
  return { useAuth: () => ({ user: u, loading: false, signOut: jest.fn() }) }
})
const authFetchMock = jest.fn()
jest.mock('@/lib/supabase', () => ({
  authFetch: (...args: unknown[]) => authFetchMock(...args),
  supabase: { auth: {} },
}))

import CommissionsPage from '../page'
import { brokerageYear, paidInYear } from '@/lib/brokerageYear'

const resp = (status: number, body: unknown) =>
  ({ status, ok: status >= 200 && status < 300, json: async () => body }) as unknown as Response

const Y = brokerageYear()

const ROWS = [
  // Paid this year — counted.
  { id: 'a', gross_commission: 10000, net_commission: 7000, commission_status: 'paid', paid_at: `${Y}-03-10T15:00:00Z`, transactions: { property_address: 'A St' } },
  // Paid LAST year — previously summed into the "YTD" card; must not be now.
  { id: 'b', gross_commission: 40000, net_commission: 30000, commission_status: 'paid', paid_at: `${Y - 1}-07-01T15:00:00Z`, transactions: { property_address: 'B St' } },
  // Approved, unpaid — not a paid figure.
  { id: 'c', gross_commission: 5000, net_commission: 3500, commission_status: 'broker_approved', paid_at: null, transactions: { property_address: 'C St' } },
]

beforeEach(() => {
  authFetchMock.mockReset()
  authFetchMock.mockImplementation((url: string) =>
    Promise.resolve(
      url === '/api/vault/compensation' ? resp(200, { plan: null, capProgress: null }) : resp(200, { commissions: ROWS }),
    ),
  )
})

describe('CommissionsPage — "This year" totals (FIN-CENTER-1)', () => {
  it('labels both cards with the current year', async () => {
    render(<CommissionsPage />)
    expect(await screen.findByText(`Gross Commissions Paid — This year (${Y})`)).toBeInTheDocument()
    expect(screen.getByText(`Your Amount Paid — This year (${Y})`)).toBeInTheDocument()
    expect(screen.queryByText('Total Gross Commissions')).not.toBeInTheDocument()
  })

  it('sums only commissions paid this calendar year', async () => {
    render(<CommissionsPage />)
    const grossCard = (await screen.findByText(`Gross Commissions Paid — This year (${Y})`)).parentElement!
    const netCard = screen.getByText(`Your Amount Paid — This year (${Y})`).parentElement!
    expect(grossCard).toHaveTextContent('$10,000')
    expect(grossCard).not.toHaveTextContent('$55,000')
    expect(netCard).toHaveTextContent('$7,000')
    expect(netCard).not.toHaveTextContent('$40,500')
  })

  it('still lists every commission in the table', async () => {
    render(<CommissionsPage />)
    await waitFor(() => expect(screen.getByText('A St')).toBeInTheDocument())
    expect(screen.getByText('B St')).toBeInTheDocument()
    expect(screen.getByText('C St')).toBeInTheDocument()
  })
})

describe('paidInYear — brokerage (America/New_York) calendar year', () => {
  it('a payment at 9 pm Eastern on Dec 31 belongs to that year, not the next', () => {
    expect(paidInYear('2026-01-01T02:00:00Z', 2025)).toBe(true)
    expect(paidInYear('2026-01-01T02:00:00Z', 2026)).toBe(false)
  })
  it('null / invalid paid_at is never counted', () => {
    expect(paidInYear(null, Y)).toBe(false)
    expect(paidInYear('not a date', Y)).toBe(false)
  })
})
