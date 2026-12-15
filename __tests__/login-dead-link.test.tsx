/** @jest-environment jsdom */
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import LoginPage from '@/app/login/page'

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }))

const at = (url: string) => window.history.pushState({}, '', url)

it('explains a used or expired link and offers a new one', async () => {
  at('/login?error=link_invalid_or_expired')
  render(<LoginPage />)
  expect((await screen.findByRole('alert')).textContent).toMatch(/expired or was already used/)
  expect(screen.getByRole('link', { name: 'request a new link' }).getAttribute('href')).toBe('/forgot-password')
  expect(screen.getByRole('button', { name: 'Sign In' })).toBeTruthy()
})

it.each(['/login', '/login?error=other'])('says nothing about links at %s', (url) => {
  at(url)
  render(<LoginPage />)
  expect(screen.queryByRole('alert')).toBeNull()
})

it('never writes the email address to the browser console', async () => {
  at('/login')
  const spies = (['log', 'warn', 'error', 'info'] as const).map((m) => jest.spyOn(console, m).mockImplementation(() => undefined))
  global.fetch = jest.fn().mockResolvedValue({ ok: false, json: async () => ({ error: 'Invalid email or password' }) }) as never
  const { container } = render(<LoginPage />)
  fireEvent.change(container.querySelector('input[type=email]')!, { target: { value: 'person@example.test' } })
  fireEvent.change(container.querySelector('input[type=password]')!, { target: { value: 'not-a-real-password' } })
  fireEvent.submit(container.querySelector('form')!)
  await waitFor(() => expect(screen.getByText('Invalid email or password')).toBeTruthy())
  expect(JSON.stringify(spies.flatMap((s) => s.mock.calls.map((c) => c.map(String))))).not.toContain('person@example.test')
  spies.forEach((s) => s.mockRestore())
})
