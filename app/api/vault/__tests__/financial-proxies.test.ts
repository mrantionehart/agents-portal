/**
 * @jest-environment node
 */
// ============================================================================
// FIN-CENTER-1 — financial-summary / financial-documents / download proxies
// ============================================================================
// The shared gate (requireAuth) is stubbed so these tests isolate what each
// hop adds: it refuses without a session, forwards the caller's own
// Authorization header, relays Vault's status (404 included) and body, marks
// the response no-store, and never splices a non-UUID into the Vault path.
// ============================================================================

import { NextRequest, NextResponse } from 'next/server'

const requireAuthMock = jest.fn()
jest.mock('@/lib/security/withAuth', () => ({
  requireAuth: (...a: unknown[]) => requireAuthMock(...a),
}))
jest.mock('@/lib/vault-client', () => ({ VAULT_API_URL: 'https://vault.test/api' }))

import { GET as summaryGET } from '@/app/api/vault/financial-summary/route'
import { GET as docsGET } from '@/app/api/vault/financial-documents/route'
import { GET as downloadGET } from '@/app/api/vault/financial-documents/[id]/download/route'

const DOC_ID = '0b6f6c0e-5d2a-4a3e-9a51-2f1c7e1b9a11'
const fetchMock = jest.fn()

const req = (path: string, token?: string) =>
  new NextRequest(`https://portal.test${path}`, {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  })

const vaultResp = (status: number, body: unknown) =>
  ({ status, ok: status < 400, json: async () => body }) as unknown as Response

beforeEach(() => {
  requireAuthMock.mockReset()
  requireAuthMock.mockImplementation(async (r: NextRequest) =>
    r.headers.get('authorization')
      ? { user: { id: 'agent-1' } }
      : { response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) },
  )
  fetchMock.mockReset()
  global.fetch = fetchMock as unknown as typeof fetch
})

describe('GET /api/vault/financial-summary', () => {
  it('401s without a session and never calls Vault', async () => {
    const res = await summaryGET(req('/api/vault/financial-summary?year=2026'))
    expect(res.status).toBe(401)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("forwards the caller's bearer and the year to Vault's caller-scoped endpoint", async () => {
    fetchMock.mockResolvedValueOnce(vaultResp(200, { summary: { year: 2025 } }))
    const res = await summaryGET(req('/api/vault/financial-summary?year=2025', 'tok-a'))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ summary: { year: 2025 } })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://vault.test/api/agents/me/financial-summary?year=2025')
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok-a')
    expect(res.headers.get('cache-control')).toBe('no-store')
  })

  it('drops a malformed year rather than forwarding it', async () => {
    fetchMock.mockResolvedValueOnce(vaultResp(200, { summary: {} }))
    await summaryGET(req('/api/vault/financial-summary?year=2025%26agent_id%3Dx', 'tok-a'))
    expect(fetchMock.mock.calls[0][0]).toBe('https://vault.test/api/agents/me/financial-summary')
  })

  it("relays Vault's error status verbatim", async () => {
    fetchMock.mockResolvedValueOnce(vaultResp(404, { error: 'Not found' }))
    const res = await summaryGET(req('/api/vault/financial-summary', 'tok-a'))
    expect(res.status).toBe(404)
  })

  it('500s (no-store) when Vault is unreachable', async () => {
    fetchMock.mockRejectedValueOnce(new Error('down'))
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {})
    const res = await summaryGET(req('/api/vault/financial-summary', 'tok-a'))
    spy.mockRestore()
    expect(res.status).toBe(500)
    expect(res.headers.get('cache-control')).toBe('no-store')
  })
})

describe('GET /api/vault/financial-documents', () => {
  it('401s without a session', async () => {
    const res = await docsGET(req('/api/vault/financial-documents'))
    expect(res.status).toBe(401)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('forwards bearer + year and never forwards an agent_id', async () => {
    fetchMock.mockResolvedValueOnce(vaultResp(200, { documents: [] }))
    const res = await docsGET(req(`/api/vault/financial-documents?year=2026&agent_id=${DOC_ID}`, 'tok-a'))
    expect(res.status).toBe(200)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://vault.test/api/financial-documents?year=2026')
    expect(url).not.toContain('agent_id')
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok-a')
    expect(res.headers.get('cache-control')).toBe('no-store')
  })
})

describe('GET /api/vault/financial-documents/[id]/download', () => {
  const call = (id: string, token?: string) =>
    downloadGET(req(`/api/vault/financial-documents/${encodeURIComponent(id)}/download`, token), {
      params: Promise.resolve({ id }),
    })

  it('401s without a session', async () => {
    const res = await call(DOC_ID)
    expect(res.status).toBe(401)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each(['not-a-uuid', '../../agents/me/compensation', `${DOC_ID}/x`, ''])(
    '404s a non-UUID id (%s) without calling Vault',
    async (id) => {
      const res = await call(id, 'tok-a')
      expect(res.status).toBe(404)
      expect(fetchMock).not.toHaveBeenCalled()
    },
  )

  it("forwards the caller's bearer and relays { url, expires_in }", async () => {
    fetchMock.mockResolvedValueOnce(vaultResp(200, { url: 'https://signed.test/x?token=t', expires_in: 120 }))
    const res = await call(DOC_ID, 'tok-a')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ url: 'https://signed.test/x?token=t', expires_in: 120 })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe(`https://vault.test/api/financial-documents/${DOC_ID}/download`)
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok-a')
    expect(res.headers.get('cache-control')).toBe('no-store')
  })

  it("passes Vault's 404 (someone else's document) through", async () => {
    fetchMock.mockResolvedValueOnce(vaultResp(404, { error: 'Not found' }))
    const res = await call(DOC_ID, 'tok-a')
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'Not found' })
  })
})
