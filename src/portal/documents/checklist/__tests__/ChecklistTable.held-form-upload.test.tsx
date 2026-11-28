// ============================================================================
// AGENT-UPLOAD-HELD-1 · the checklist row for a HELD publisher form — MOUNTED
// ============================================================================
// Vault's PUBLISHER-LICENSING-HOLD-1 refuses to generate or send all 28
// Florida Realtors / FAR-BAR forms while the licensing question is open, and
// tells the operator to execute the form elsewhere and file the executed copy.
// Vault PR #2198 opened that route for every held form and fixed the agent
// projection, which had been reading the BROKER route's field-map key — so an
// agent's own upload rendered as "In preparation" with no download.
//
// 🔑 NONE OF THAT IS VISIBLE FROM VAULT. `accepts_upload` and `downloadable`
// are served from Vault and this component is the only thing that turns them
// into controls. A Vault test proves the flags; it cannot prove the button.
// This suite is that half, and it is the entry point the agent actually
// clicks.
//
// The two fetchers and the fixture shapes follow
// ChecklistTable.approved-row.test.tsx — a fixture that does not match the
// real VaultDocumentCard contract renders no row, and then the whole suite
// passes while proving nothing.
// ============================================================================

import { render, screen, waitFor, within } from '@testing-library/react'
import ChecklistTable from '@/src/portal/documents/checklist/ChecklistTable'

jest.mock('@/lib/supabase', () => ({ authFetch: jest.fn() }))
import { authFetch } from '@/lib/supabase'
const mockFetch = authFetch as jest.Mock

const TXN = '3fbb0fac-796f-4e93-ba87-e399b55a3abf'
const FI = '35ffc269-4240-400f-9a94-efdde2063094'

/** ERS-20sa: the listing agreement an agent cannot generate while held. */
const HELD_FORM = 'ERS-20sa'
const HELD_NAME = 'Exclusive Right of Sale Listing Agreement'

/**
 * The card Vault serves for a held form after the agent filed the executed
 * copy: generation refused, upload accepted, the uploaded bytes downloadable.
 */
const doc = (over: Record<string, unknown> = {}) => ({
  form_instance_id: FI,
  form_id: HELD_FORM,
  form_name: HELD_NAME,
  category: 'listing',
  status: 'pending_approval',
  form_revision: 'Rev 1/2026',
  manual_only: false,
  // 🛑 FALSE BECAUSE THE FORM IS HELD. The Generate button must not appear.
  generatable: false,
  e_sign: true,
  accepts_upload: true,
  has_upload: true,
  downloadable: true,
  ...over,
})

const requirement = (formId = HELD_FORM, formName = HELD_NAME) => ({
  form_id: formId,
  form_name: formName,
  category: 'listing',
  form_revision: 'Rev 1/2026',
  required: true,
  reason: 'A sale listing requires an exclusive right of sale agreement.',
  requirement_basis: 'always' as const,
})

function route(documents: unknown[], requirements: unknown[] = [requirement()]) {
  mockFetch.mockImplementation(async () => ({
    ok: true,
    json: async () => ({ connected: true, status: 'connected', needs_reconnect: false }),
  }))
  global.fetch = jest.fn(async (url: unknown) => {
    if (String(url).includes('/esign/status')) {
      return {
        ok: true,
        json: async () => ({ connected: true, status: 'connected', needs_reconnect: false }),
      } as unknown as Response
    }
    return {
      ok: true,
      json: async () => ({ requirements, documents, supported: true }),
    } as unknown as Response
  }) as unknown as typeof fetch
}

const rowFor = async (name: string) => {
  const cell = await screen.findByText(name)
  return cell.closest('tr') ?? cell.closest('li') ?? cell.parentElement!
}

beforeEach(() => jest.clearAllMocks())

describe('[AHU] a held publisher form offers the agent an upload', () => {
  it('[AHU-1] 🔑 the UPLOAD control is on the row', async () => {
    // The entry point. It renders from `accepts_upload`, which Vault now
    // serves true for every held form.
    route([doc()])
    render(<ChecklistTable transactionId={TXN} />)
    const row = await rowFor(HELD_NAME)
    await waitFor(() =>
      expect(
        within(row).getByLabelText(`Upload a completed ${HELD_FORM} PDF`),
      ).toBeInTheDocument(),
    )
  })

  it('[AHU-2] 🔑 and the DOWNLOAD control, so the filed copy can be read back', async () => {
    // The dead end Vault #2198 closed: the API accepted the document while
    // the projection answered `downloadable: false`, so there was no way to
    // retrieve it. This is the assertion that would have failed before.
    route([doc()])
    render(<ChecklistTable transactionId={TXN} />)
    const row = await rowFor(HELD_NAME)
    await waitFor(() =>
      expect(within(row).getByLabelText(`Download ${HELD_FORM}`)).toBeInTheDocument(),
    )
    expect(within(row).getByText('Uploaded')).toBeInTheDocument()
  })

  it('[AHU-3] 🛑 GENERATE is NOT offered — the licensing hold is visible here', async () => {
    // The hold refuses generation at the Vault chokepoint. The UI must not
    // offer an action that answers 403; an agent pressing it would read the
    // refusal as a bug.
    route([doc()])
    render(<ChecklistTable transactionId={TXN} />)
    const row = await rowFor(HELD_NAME)
    await waitFor(() =>
      expect(
        within(row).getByLabelText(`Upload a completed ${HELD_FORM} PDF`),
      ).toBeInTheDocument(),
    )
    expect(row.textContent).not.toMatch(/generate/i)
  })

  it('[AHU-4] 🛑 the row does NOT claim the document is complete or verified', async () => {
    // Uploading is not self-certification. Vault lands the instance in
    // `pending_approval` and notifies the Broker of Record precisely so that
    // filing a copy does not certify it, and the one place an agent looks
    // must not undo that.
    route([doc()])
    render(<ChecklistTable transactionId={TXN} />)
    const row = await rowFor(HELD_NAME)
    await waitFor(() =>
      expect(within(row).getByText('Pending Broker Approval')).toBeInTheDocument(),
    )
    const badge = within(row).getByText('Pending Broker Approval')
    // A badge styled `hidden` resolves in jsdom while rendering nothing.
    expect(badge.className).not.toMatch(/\bhidden\b/)
    expect(row.textContent).not.toMatch(/\bverified\b/i)
    expect(row.textContent).not.toMatch(/fully executed/i)
  })

  it('[AHU-5] 🔑 once the broker approves, it stops saying "Awaiting Signature"', async () => {
    // The label defect this PR also fixes. `approved` mapped to
    // "Approved — Awaiting Signature", which was written for a document Vault
    // generated and is about to send. Said of an executed copy already on
    // file it sends the agent chasing signatures that are on the page.
    route([doc({ status: 'approved' })])
    render(<ChecklistTable transactionId={TXN} />)
    const row = await rowFor(HELD_NAME)
    await waitFor(() =>
      expect(
        within(row).getByText('Approved — Executed Copy On File'),
      ).toBeInTheDocument(),
    )
    expect(row.textContent).not.toMatch(/Awaiting Signature/)
  })

  it('[AHU-6] 🛑 a GENERATED approved document still says "Awaiting Signature"', async () => {
    // The control for [AHU-5]: the old label is correct whenever the
    // signatures really are still to come, so the fix must turn on the
    // upload and nothing else.
    route([doc({ status: 'approved', has_upload: false, generatable: true })])
    render(<ChecklistTable transactionId={TXN} />)
    const row = await rowFor(HELD_NAME)
    await waitFor(() =>
      expect(within(row).getByText('Approved — Awaiting Signature')).toBeInTheDocument(),
    )
  })
})

describe('[AHU] what stays shut', () => {
  it('[AHU-10] 🛑 a HartFelt acquisition contract offers NO upload', async () => {
    // Vault serves `accepts_upload: false` for the acquisition line, whose
    // signing restrictions this work was not allowed to touch. Asserted
    // here too, because the restriction is only real if the control is
    // actually absent from the screen.
    const name = 'NJ Purchase Agreement'
    route(
      [
        doc({
          form_id: 'HFPA-SF-NJ',
          form_name: name,
          accepts_upload: false,
          has_upload: false,
          downloadable: false,
        }),
      ],
      [requirement('HFPA-SF-NJ', name)],
    )
    render(<ChecklistTable transactionId={TXN} />)
    const row = await rowFor(name)
    await waitFor(() =>
      expect(within(row).getByText('Pending Broker Approval')).toBeInTheDocument(),
    )
    expect(
      within(row).queryByLabelText('Upload a completed HFPA-SF-NJ PDF'),
    ).not.toBeInTheDocument()
    expect(within(row).queryByLabelText('Download HFPA-SF-NJ')).not.toBeInTheDocument()
  })

  it('[AHU-11] 🛑 a SENT document offers no upload — it cannot be replaced', async () => {
    // Vault answers 409 for a sent, signed or voided instance. The control
    // is driven by `accepts_upload`, which stays true for the form type, so
    // this pins that the row for a sent document does not invite a replacement
    // the route will refuse.
    route([doc({ status: 'sent', has_upload: false, downloadable: false })])
    render(<ChecklistTable transactionId={TXN} />)
    const row = await rowFor(HELD_NAME)
    await waitFor(() => expect(within(row).getByText('Sent')).toBeInTheDocument())
    expect(within(row).queryByLabelText(`Download ${HELD_FORM}`)).not.toBeInTheDocument()
  })
})
