/**
 * @jest-environment jsdom
 */
// LICENSE-READONLY-1 — the MOUNTED profile page: a registry-verified licence is
// read-only and Save never sends license_number; an unverified one is editable
// and sent. (/api/profile refuses a changed verified number with 409 anyway.)
import React from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import '@testing-library/jest-dom'

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn() }) }))
jest.mock('../../providers', () => {
  const u = { id: 'u1', email: 'a@b.co' }
  return { useAuth: () => ({ user: u, loading: false }) }
})
const state: { profile: Record<string, unknown>; bodies: unknown[] } = { profile: {}, bodies: [] }
jest.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: state.profile, error: null }) }) }) }),
  },
  authFetch: jest.fn(async (_url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body))
    state.bodies.push(body)
    return { ok: true, status: 200, json: async () => ({ success: true, profile: { ...state.profile, ...body } }) }
  }),
}))
jest.mock('@/src/portal/profile/ProfileBirthdaySection', () => ({ __esModule: true, default: function B() { return <div /> } }))
jest.mock('@/src/portal/marketing-profile/MarketingProfileSection', () => ({ __esModule: true, default: function M() { return <div /> } }))
jest.mock('@/src/portal/profile/MembershipsSection', () => ({ __esModule: true, default: function MS() { return <div /> } }))

import ProfilePage from '../page'

beforeEach(() => { state.bodies = [] })

it('verified licence: read-only on the page, and Save sends no license_number', async () => {
  state.profile = { id: 'u1', role: 'agent', full_name: 'Agent A', phone: '555', bio: '', license_number: 'SL1234567', license_state: 'FL', license_status: 'verified_active', license_expiration_date: '2027-03-31' }
  render(<ProfilePage />)
  expect(await screen.findByLabelText('License Number')).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Report a discrepancy' })).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: /Save Profile/ }))
  await waitFor(() => expect(state.bodies).toHaveLength(1))
  expect(state.bodies[0]).toEqual({ full_name: 'Agent A', phone: '555', bio: '' })
})

it('unverified licence: editable, and Save sends the entered number', async () => {
  state.profile = { id: 'u1', role: 'new_agent', full_name: 'Agent N', phone: '', bio: '', license_number: null, license_status: 'missing' }
  render(<ProfilePage />)
  const input = await screen.findByLabelText('License Number')
  expect(input).toBeEnabled()
  fireEvent.change(input, { target: { value: 'SL7654321' } })
  fireEvent.click(screen.getByRole('button', { name: /Save Profile/ }))
  await waitFor(() => expect(state.bodies).toHaveLength(1))
  expect(state.bodies[0]).toMatchObject({ license_number: 'SL7654321' })
})

it('office manager: no licence field at all (unchanged)', async () => {
  state.profile = { id: 'u1', role: 'office_manager', full_name: 'OM', phone: '', bio: '', license_number: null, license_status: 'unknown' }
  render(<ProfilePage />)
  await screen.findByRole('button', { name: /Save Profile/ })
  expect(screen.queryByLabelText('License Number')).toBeNull()
})
