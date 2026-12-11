import { NextRequest, NextResponse } from 'next/server'
import { VAULT_API_URL } from '@/lib/vault-client'
import { requireAuth } from '@/lib/security/withAuth'

export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'no-store' }
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// GET /api/vault/financial-documents/{id}/download — FIN-CENTER-1.
//
// Returns Vault's `{ url, expires_in }` — a 2-minute signed URL issued after
// Vault re-checks that the document is the caller's (404 otherwise). The URL
// is a bearer credential for the file: it is relayed, never logged or cached.
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuth(request)
    if (auth.response) return auth.response

    const { id = "" } = (await params) ?? {}
    // Validate before forwarding so nothing but a UUID is ever spliced into
    // the Vault path.
    if (!UUID_RE.test(id)) {
      return NextResponse.json({ error: 'Not found' }, { status: 404, headers: NO_STORE })
    }

    const authHeader = request.headers.get('authorization') || ''
    const response = await fetch(`${VAULT_API_URL}/financial-documents/${id}/download`, {
      headers: { Authorization: authHeader, 'Content-Type': 'application/json' },
      cache: 'no-store',
    })

    const data = await response.json()
    return NextResponse.json(data, { status: response.status, headers: NO_STORE })
  } catch {
    // Deliberately no error detail: never risk logging a signed URL.
    console.error('Error preparing financial document download from Vault')
    return NextResponse.json(
      { error: 'Failed to prepare the download' },
      { status: 500, headers: NO_STORE }
    )
  }
}
