/** @jest-environment jsdom */
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const updateUser = jest.fn(), push = jest.fn()
jest.mock('next/navigation', () => ({ useRouter: () => ({ push }) }))
jest.mock('@/lib/supabase', () => ({ supabase: { auth: {
  onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }),
  getSession: async () => ({ data: { session: null } }),
  updateUser: (...a: unknown[]) => updateUser(...a),
} } }))
import ResetPasswordPage from '@/app/reset-password/page'

const answer = (status: number, body: object) => {
  global.fetch = jest.fn().mockResolvedValue({ ok: status < 400, status, json: async () => body }) as never
}
async function submit(container: HTMLElement) {
  await waitFor(() => expect(screen.getByRole('button', { name: 'Update Password' })).toBeTruthy())
  container.querySelectorAll('input').forEach((i) => fireEvent.change(i, { target: { value: 'correct horse battery' } }))
  fireEvent.click(screen.getByRole('button', { name: 'Update Password' }))
}
beforeEach(() => { updateUser.mockReset(); window.history.pushState({}, '', '/reset-password?setup=1') })

it('opening the page sends nothing; submitting saves through the server', async () => {
  answer(200, { ok: true })
  const { container } = render(<ResetPasswordPage />)
  await waitFor(() => expect(container.querySelector('form')).toBeTruthy())
  expect(global.fetch).not.toHaveBeenCalled()
  await submit(container)
  await screen.findByText(/Password updated successfully/)
  expect((global.fetch as jest.Mock).mock.calls[0][0]).toBe('/api/setup-password')
  expect(updateUser).not.toHaveBeenCalled()
})

it('a used link offers sign-in and a new link', async () => {
  answer(410, { code: 'link_dead', error: 'This link has expired or was already used.' })
  const { container } = render(<ResetPasswordPage />)
  await submit(container)
  await screen.findByText(/expired or was already used/)
  expect(screen.getByRole('link', { name: 'sign in' }).getAttribute('href')).toBe('/login')
  expect(screen.getByRole('link', { name: 'request a new link' }).getAttribute('href')).toBe('/forgot-password')
})

it('a refused password can be corrected in place', async () => {
  answer(422, { error: 'That password is too easy to guess. Choose a different one.' })
  const { container } = render(<ResetPasswordPage />)
  await submit(container)
  await screen.findByText(/too easy to guess/)
  expect(screen.queryByRole('link', { name: 'request a new link' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Update Password' })).toBeTruthy()
})

it('without a setup link the page still waits for a reset session', async () => {
  window.history.pushState({}, '', '/reset-password')
  const { container } = render(<ResetPasswordPage />)
  expect(screen.getByText(/Verifying your reset link/)).toBeTruthy()
  expect(container.querySelector('form')).toBeNull()
})
