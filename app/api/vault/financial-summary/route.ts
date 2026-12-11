import { NextRequest, NextResponse } from 'next/server'
import { VAULT_API_URL } from '@/lib/vault-client'
import { requireAuth } from '@/lib/security/withAuth'

export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'no-store' }

// GET /api/vault/financial-summary?year=YYYY — FIN-CENTER-1.
//
// Same shape as the sibling `vault/compensation` proxy: gate here, forward the
// caller's Authorization header, return Vault's body AND status verbatim.
// Vault's /api/agents/me/financial-summary is scoped to the CALLER (no id
// parameter) and reads only recorded rows; this hop computes nothing.
export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth.response) return auth.response

    const authHeader = request.headers.get('authorization') || ''
    const raw = request.nextUrl.searchParams.get('year')
    // Only a plain four-digit year is forwarded; anything else is dropped so
    // Vault applies its own default (the current calendar year).
    const year = raw && /^\d{4}$/.test(raw) ? `?year=${raw}` : ''

    const response = await fetch(`${VAULT_API_URL}/agents/me/financial-summary${year}`, {
      headers: { Authorization: authHeader, 'Content-Type': 'application/json' },
      cache: 'no-store',
    })

    const data = await response.json()
    return NextResponse.json(data, { status: response.status, headers: NO_STORE })
  } catch (error) {
    console.error('Error fetching financial summary from Vault:', error)
    return NextResponse.json(
      { error: 'Failed to fetch financial summary' },
      { status: 500, headers: NO_STORE }
    )
  }
}
