/** @jest-environment node */
import { NextRequest } from 'next/server'

const generateLink = jest.fn(), limit = jest.fn(), send = jest.fn()
jest.mock('@/lib/security', () => ({
  adminClient: () => ({ auth: { admin: { generateLink } } }), clientIp: () => '203.0.113.1', requireRateLimit: (b: unknown) => limit(b),
}))
jest.mock('@/lib/sendgrid', () => ({ sendPasswordResetEmail: (...a: unknown[]) => send(...a) }))
import { POST } from '@/app/api/forgot-password/route'

const token = 'd'.repeat(56)
const post = (body: unknown, headers: Record<string, string> = {}) =>
  POST(new NextRequest('https://ap.example/api/forgot-password', { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) }))
beforeEach(() => {
  jest.resetAllMocks(); limit.mockResolvedValue({})
  generateLink.mockResolvedValue({ data: { properties: { hashed_token: token } }, error: null })
})
const same = async (r: Response) => { expect(r.status).toBe(200); expect(await r.json()).toEqual({ success: true }) }

it('emails the account its own link to the page that never uses the token up', async () => {
  await same(await post({ email: ' Agent@Example.test ' }))
  expect(generateLink).toHaveBeenCalledWith({ type: 'recovery', email: 'agent@example.test' })
  const [to, link] = send.mock.calls[0] as [string, string], url = new URL(link)
  expect(to).toBe('agent@example.test')
  expect(url.origin + url.pathname).toBe('https://agents.hartfeltrealestate.com/auth/confirm')
  expect(Object.fromEntries(url.searchParams)).toEqual({ token_hash: token, type: 'recovery' })
})
it('the caller cannot choose where the link goes', async () => {
  await post({ email: 'a@example.test', redirectTo: 'https://evil.example' }, { host: 'evil.example', 'x-forwarded-host': 'evil.example' })
  expect(send.mock.calls[0][1]).toMatch(/^https:\/\/agents\.hartfeltrealestate\.com\//)
})
it('answers the same for unknown addresses, mail failures, limits and bad input', async () => {
  generateLink.mockResolvedValueOnce({ data: { properties: null }, error: { status: 404 } })
  await same(await post({ email: 'nobody@example.test' })); expect(send).not.toHaveBeenCalled()
  send.mockRejectedValueOnce(new Error('down')); await same(await post({ email: 'a@example.test' }))
  await same(await post('not json')); await same(await post({}))
  generateLink.mockClear(); limit.mockResolvedValue({ response: new Response(null, { status: 429 }) })
  await same(await post({ email: 'a@example.test' })); expect(generateLink).not.toHaveBeenCalled()
})
it('limits by address and by caller', async () => {
  await post({ email: 'a@example.test' })
  expect(limit.mock.calls.map(([b]) => b.name)).toEqual(['forgot-ip', 'forgot-email'])
})
