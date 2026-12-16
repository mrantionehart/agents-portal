/** @jest-environment node */
import { NextRequest } from 'next/server'

const verifyOtp = jest.fn(), updateUser = jest.fn(), signOut = jest.fn(), generateLink = jest.fn(), limit = jest.fn()
jest.mock('@supabase/supabase-js', () => ({ createClient: () => ({ auth: { verifyOtp, updateUser, signOut } }) }))
jest.mock('@/lib/security', () => ({
  adminClient: () => ({ auth: { admin: { generateLink } } }),
  clientIp: () => '203.0.113.1',
  requireRateLimit: () => limit(),
}))
const store = new Map<string, string>(); let storeDown = false
const redis = {
  set: jest.fn(async (k: string, v: string, o: { nx?: boolean }) => { if (storeDown) throw new Error('down'); if (o.nx && store.has(k)) return null; store.set(k, v); return 'OK' }),
  get: async (k: string) => store.get(k) ?? null, del: async (k: string) => store.delete(k),
}
jest.mock('@/lib/ratelimit', () => ({ getRedis: () => redis }))
import { POST } from '@/app/api/setup-password/route'

const token = 'b'.repeat(56)
const good = 'correct horse battery'
function post(password: unknown, { origin = 'https://ap.example', cookie = `ap-setup-token=recovery.${token}` } = {}) {
  const headers: Record<string, string> = { host: 'ap.example', 'content-type': 'application/json', cookie }
  if (origin) headers.origin = origin
  return POST(new NextRequest('https://ap.example/api/setup-password', { method: 'POST', headers, body: JSON.stringify({ password }) }))
}
const cookieOf = (r: Response) => r.headers.get('set-cookie') ?? ''

beforeEach(() => {
  jest.resetAllMocks(); store.clear(); storeDown = false
  redis.set.mockImplementation(async (k, v, o) => { if (storeDown) throw new Error('down'); if (o.nx && store.has(k)) return null; store.set(k, v); return 'OK' })
  limit.mockResolvedValue({})
  verifyOtp.mockResolvedValue({ data: { user: { email: 'agent@example.test' } }, error: null })
  updateUser.mockResolvedValue({ error: null })
  signOut.mockResolvedValue({ error: null })
  generateLink.mockResolvedValue({ data: { properties: { hashed_token: 'c'.repeat(56) } } })
})

it('uses the token once the password is saved, and leaves no session behind', async () => {
  const r = await post(good)
  expect(r.status).toBe(200)
  expect(verifyOtp).toHaveBeenCalledWith({ type: 'recovery', token_hash: token })
  expect(updateUser).toHaveBeenCalledWith({ password: good })
  expect(signOut).toHaveBeenCalledWith({ scope: 'global' })
  expect(cookieOf(r)).toContain('Max-Age=0')
  expect(generateLink).not.toHaveBeenCalled()
})

it.each([['short', 'short'], ['missing', undefined], ['not text', 42], ['too long', 'x'.repeat(73)]])(
  'a %s password never touches the token', async (_n, pw) => {
    const r = await post(pw)
    expect(r.status).toBe(400)
    expect(verifyOtp).not.toHaveBeenCalled()
    expect(cookieOf(r)).toBe('')
  })

it.each(['https://evil.example', '', 'null'])('refuses a submission from %j', async (origin) => {
  expect((await post(good, { origin })).status).toBe(403)
  expect(verifyOtp).not.toHaveBeenCalled()
})

it('refuses without a held token, and when rate limited', async () => {
  expect((await post(good, { cookie: 'x=1' })).status).toBe(410)
  limit.mockResolvedValue({ response: new Response(null, { status: 429 }) })
  expect((await post(good)).status).toBe(429)
  expect(verifyOtp).not.toHaveBeenCalled()
})

it('a used or expired token is refused and dropped', async () => {
  verifyOtp.mockResolvedValue({ data: {}, error: { status: 403, message: 'expired' } })
  const r = await post(good)
  expect(r.status).toBe(410)
  expect((await r.json()).code).toBe('link_dead')
  expect(updateUser).not.toHaveBeenCalled()
  expect(cookieOf(r)).toContain('Max-Age=0')
})

it('a login-service outage keeps the token', async () => {
  for (const status of [500, 429, undefined]) {
    verifyOtp.mockResolvedValue({ data: {}, error: { status } })
    const r = await post(good)
    expect(r.status).toBe(503)
    expect(cookieOf(r)).toBe('')
  }
})

it.each([['weak_password', 422], ['same_password', 422], ['unexpected_failure', 503]])(
  'when the password is refused (%s) the agent keeps a working link and no session', async (code, status) => {
    updateUser.mockResolvedValue({ error: { code, message: 'internal detail' } })
    const r = await post(good)
    expect(r.status).toBe(status)
    expect(JSON.stringify(await r.json())).not.toContain('internal detail')
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(generateLink).toHaveBeenCalledWith({ type: 'recovery', email: 'agent@example.test' })
    expect(cookieOf(r)).toContain(`recovery.${'c'.repeat(56)}`)
  })

it('of simultaneous submissions exactly one reaches the login service, and a replay is dead', async () => {
  const codes = (await Promise.all([1, 2, 3, 4, 5].map(() => post(good)))).map((r) => r.status).sort()
  expect(codes.filter((c) => c === 200)).toHaveLength(1)
  expect(verifyOtp).toHaveBeenCalledTimes(1)
  expect((await post(good)).status).toBe(410)
  expect(verifyOtp).toHaveBeenCalledTimes(1)
})

it('a temporary failure gives the link back at once', async () => {
  verifyOtp.mockResolvedValueOnce({ data: {}, error: { status: 500 } })
  expect((await post(good)).status).toBe(503)
  expect((await post(good)).status).toBe(200)
})

it('does not go on when the claim store is down, and keeps the link', async () => {
  storeDown = true
  const r = await post(good)
  expect(r.status).toBe(503); expect(cookieOf(r)).toBe(''); expect(verifyOtp).not.toHaveBeenCalled()
})

it('stores a fingerprint, never the token', async () => {
  await post(good)
  expect([...store.keys(), ...store.values()].join()).not.toContain(token)
})
