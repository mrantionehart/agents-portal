/**
 * @jest-environment jsdom
 */
// ============================================================================
// AGENT-CE-1 — the entry point: Settings hub → Continuing Education card
// ============================================================================
// Mounts the REAL Settings hub (an async server component, awaited) with the
// server Supabase client faked to return the caller's role. An agent sees the
// card and its link; a broker and a signed-out visitor do not.
// ============================================================================

let session: unknown = null
let role: string | null = 'agent'

jest.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }))
jest.mock('@supabase/ssr', () => ({
  createServerClient: () => ({
    auth: { getSession: async () => ({ data: { session } }) },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { full_name: 'Ann Agent', email: 'a@x.test', role } }) }) }),
    }),
  }),
}))
jest.mock('@/src/portal/settings/ConnectedAccountsCard', () => () => null)
jest.mock('@/src/portal/settings/CommissionPayoutsCard', () => () => null)
jest.mock('@/src/portal/support/ContactSupport', () => () => null)

import { render, screen, within } from '@testing-library/react'
import SettingsHubPage from '@/app/(portal)/settings/page'

beforeEach(() => {
  session = { user: { id: 'ag1', email: 'a@x.test' } }
  role = 'agent'
})

it.each([['agent'], ['new_agent']])('%s: the Continuing Education card links to /settings/continuing-education', async (r) => {
  role = r
  render(await SettingsHubPage())
  const card = screen.getByTestId('settings-ce-card')
  expect(within(card).getByRole('heading', { name: 'Continuing Education' })).toBeVisible()
  expect(within(card).getByRole('link', { name: /Open continuing education/ })).toHaveAttribute('href', '/settings/continuing-education')
})

it.each([['broker'], ['office_manager'], ['admin']])('%s: no CE card (Vault refuses non-agents)', async (r) => {
  role = r
  render(await SettingsHubPage())
  expect(screen.queryByTestId('settings-ce-card')).toBeNull()
})

it('signed-out visitor: no CE card', async () => {
  session = null
  render(await SettingsHubPage())
  expect(screen.queryByTestId('settings-ce-card')).toBeNull()
})
