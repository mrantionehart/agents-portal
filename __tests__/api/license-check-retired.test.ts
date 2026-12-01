/**
 * @jest-environment node
 */
/**
 * LICENSE-CHECK-RETIRE-1 (2026-12-01) — POST /api/licenses/check is retired.
 * It used to rewrite profiles.license_status from dates (overwriting Vault's
 * registry-verified `verified_active`), insert license_notifications and
 * in-app notifications, send pushes and SendGrid emails. Now, after the
 * unchanged auth + tenant gates, it reports the in-scope count and does
 * NOTHING else — for agents, brokers, any body.
 */
type Row = Record<string, any>
const A = 'tenant-a'
const B = 'tenant-b'
const PROFILES: Row[] = [
  { id: 'agent-a1', role: 'agent', tenant_id: A, is_active: true, full_name: 'A1', email: 'a1@x.test', license_status: 'verified_active', license_expiration_date: '2026-12-05', ce_hours_required: 14, ce_hours_completed: 2, ce_renewal_date: '2026-12-10' },
  { id: 'broker-a', role: 'broker', tenant_id: A, is_active: true, full_name: 'BA', email: 'ba@x.test' },
  { id: 'agent-b1', role: 'agent', tenant_id: B, is_active: true, full_name: 'B1', email: 'b1@x.test', license_status: 'verified_active', license_expiration_date: '2026-12-03' },
]
let db: Record<string, Row[]> = {}
const writes: string[] = []
const TOKENS: Record<string, string> = Object.fromEntries(PROFILES.map((p) => [`tok-${p.id}`, p.id]))

function makeDb() {
  return {
    auth: {
      getUser: jest.fn(async (token?: string) => {
        const id = token ? TOKENS[token] : undefined
        return id ? { data: { user: { id } }, error: null } : { data: { user: null }, error: { message: 'invalid' } }
      }),
    },
    rpc: jest.fn(async () => (writes.push('rpc'), { data: null, error: null })),
    from(table: string) {
      const filters: [string, string, any][] = []
      let op = 'select'
      const rows = () => (db[table] || []).filter((r) => filters.every(([o, f, v]) => (o === 'eq' ? r[f] === v : o === 'in' ? (v as any[]).includes(r[f]) : o === 'is' ? (r[f] ?? null) === v : true)))
      const w = (o: string) => () => ((op = o), writes.push(`${table}:${o}`), chain)
      const chain: any = {
        select: () => chain, order: () => chain, limit: () => chain, gte: () => chain, or: () => chain, not: () => chain,
        eq: (f: string, v: any) => (filters.push(['eq', f, v]), chain),
        in: (f: string, v: any) => (filters.push(['in', f, v]), chain),
        is: (f: string, v: any) => (filters.push(['is', f, v]), chain),
        update: w('update'), insert: w('insert'), upsert: w('upsert'), delete: w('delete'),
        single: async () => { const r = rows(); return r.length === 1 ? { data: r[0], error: null } : { data: null, error: { message: 'no rows' } } },
        maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
        then: (res: any, rej: any) => Promise.resolve({ data: op === 'select' ? rows() : null, error: null }).then(res, rej),
      }
      return chain
    },
  }
}

const mockPush = jest.fn(async (..._a: any[]) => ({}))
const mockSend = jest.fn((..._a: any[]) => undefined)
jest.mock('@supabase/supabase-js', () => ({ createClient: jest.fn(() => makeDb()) }))
jest.mock('@supabase/ssr', () => ({ createServerClient: jest.fn(() => ({ ...makeDb(), auth: { getUser: jest.fn(async () => ({ data: { user: null }, error: null })) } })) }))
jest.mock('next/headers', () => ({ cookies: () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }))
jest.mock('@/lib/security', () => {
  const actual = jest.requireActual('@/lib/security')
  return { ...actual, adminClient: () => makeDb() }
})
jest.mock('@/lib/push-notifications', () => ({ sendExpoPushToUsers: (...a: any[]) => mockPush(...a) }))
jest.mock('@sendgrid/mail', () => ({ __esModule: true, default: { setApiKey: jest.fn(), send: (...a: any[]) => mockSend(...a) } }))

import { NextRequest } from 'next/server'
import * as licenses from '@/app/api/licenses/check/route'

const post = (token: string | null, body: Row) =>
  new NextRequest('http://localhost/api/licenses/check', { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) })

beforeEach(() => {
  db = { profiles: PROFILES.map((p) => ({ ...p })), license_notifications: [], notifications: [] }
  writes.length = 0
  mockPush.mockClear()
  mockSend.mockClear()
})

describe('LICENSE-CHECK-RETIRE-1 · POST /api/licenses/check writes, notifies, pushes and emails NOTHING', () => {
  it.each([
    ['agent scanning themselves', 'tok-agent-a1', {}, 1],
    ['broker scanning own tenant', 'tok-broker-a', {}, 1],
    ['broker naming an own-tenant agent', 'tok-broker-a', { agent_id: 'agent-a1' }, 1],
    ['broker naming another tenant’s agent', 'tok-broker-a', { agent_id: 'agent-b1' }, 0],
  ])('%s → 200 retired, scanned=%#', async (_l, token, body, scanned) => {
    const res = await licenses.POST(post(token, body))
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ retired: true, scanned, alerts_created: 0 })
    expect(writes).toEqual([]) // no profile update, no license_notifications/notifications insert, no rpc
    expect(mockPush).not.toHaveBeenCalled()
    expect(mockSend).not.toHaveBeenCalled()
  })

  it('registry-verified statuses are untouched even for a licence expiring in days', async () => {
    await licenses.POST(post('tok-broker-a', {}))
    expect(db.profiles.find((p) => p.id === 'agent-a1')!.license_status).toBe('verified_active')
    expect(db.license_notifications).toEqual([])
    expect(db.notifications).toEqual([])
  })

  it('auth and tenant gates are unchanged: anonymous 401; an agent naming another agent 403', async () => {
    expect((await licenses.POST(post(null, {}))).status).toBe(401)
    expect((await licenses.POST(post('tok-agent-a1', { agent_id: 'agent-b1' }))).status).toBe(403)
    expect(writes).toEqual([])
  })

  it('[source guard] no license_status write, notification insert, push or email remains in the route', () => {
    const src = require('fs').readFileSync(require('path').join(process.cwd(), 'app/api/licenses/check/route.ts'), 'utf8')
    expect(src).not.toMatch(/license_status\s*:/)
    expect(src).not.toMatch(/\.update\(|\.upsert\(|\.insert\(/)
    expect(src).not.toMatch(/sgMail|sendExpoPushToUsers|@sendgrid\/mail/)
  })
})
