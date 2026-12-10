import { NextRequest, NextResponse } from 'next/server'
import { VAULT_API_URL } from '@/lib/vault-client'
import { requireAuth } from '@/lib/security/withAuth'

export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'no-store' }

// GET /api/vault/financial-documents?year=YYYY — FIN-CENTER-1.
//
// Lists the CALLER's own financial documents (metadata only). Never forwards
// an agent_id: Vault would honour one for a broker, and the agent-facing
// Financial Center has no reason to ask for anyone else's documents.
export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth.response) return auth.response

    const authHeader = request.headers.get('authorization') || ''
    const raw = request.nextUrl.searchParams.get('year')
    const year = raw && /^\d{4}$/.test(raw) ? `?year=${raw}` : ''

    const response = await fetch(`${VAULT_API_URL}/financial-documents${year}`, {
      headers: { Authorization: authHeader, 'Content-Type': 'application/json' },
      cache: 'no-store',
    })

    const data = await response.json()
    return NextResponse.json(data, { status: response.status, headers: NO_STORE })
  } catch (error) {
    console.error('Error fetching financial documents from Vault:', error)
    return NextResponse.json(
      { error: 'Failed to fetch financial documents' },
      { status: 500, headers: NO_STORE }
    )
  }
}
