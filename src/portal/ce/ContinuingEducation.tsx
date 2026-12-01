// ============================================================================
// AGENT-CE-1 · Settings → Continuing Education (agent's own record)
// ============================================================================
// Shows the agent's recorded CE with an explicit verification state, lets the
// agent REPORT completed hours (with an optional certificate), lists their own
// submissions with the Broker of Record's note, and offers "Correct and
// resubmit" on a rejected one — which creates a NEW submission; the rejected
// one stays on record unchanged.
//
// Nothing here certifies anything. Hours count only after the Broker of Record
// verifies them in Vault. Unverified hours are never shown as a figure, and
// the required hours are labelled "as recorded" — not a determined requirement.
// ============================================================================
'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

import {
  MAX_CERTIFICATE_BYTES,
  fetchCeSubmissions,
  fetchCeSummary,
  submitCe,
  type CeFormValues,
  type CeSubmission,
  type CeSummary,
} from './ce-api'

export const KIND_LABEL: Record<string, string> = {
  post_licensing_45: 'Post-licensing education (45-hour course)',
  post_licensing_60: 'Post-licensing education (60-hour course)',
  ce_14: 'Renewal continuing education',
  other: 'Other',
}

export const STATUS_LABEL: Record<string, string> = {
  submitted: 'Pending Broker of Record review',
  verified: 'Verified by Broker of Record',
  rejected: 'Rejected by Broker of Record',
}

const EMPTY: CeFormValues = {
  requirement_kind: 'ce_14',
  hours_reported: '',
  cycle_end_date: '',
  completed_on: '',
  provider: '',
  course_title: '',
}

const ACCEPT = '.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png'

export function fmtDate(iso: string | null): string {
  if (!iso) return '—'
  // A calendar date is a calendar date; never shift it by time zone.
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso
  return new Date(iso).toLocaleDateString('en-US', { timeZone: 'America/New_York' })
}

/** A rejected row is "corrected" when a LATER submission exists for the same requirement and cycle. */
export function correctedBy(row: CeSubmission, all: CeSubmission[]): CeSubmission | null {
  if (row.status !== 'rejected') return null
  return (
    all.find(
      (o) =>
        o.id !== row.id &&
        o.requirement_kind === row.requirement_kind &&
        (o.cycle_end_date ?? null) === (row.cycle_end_date ?? null) &&
        o.submitted_at > row.submitted_at,
    ) ?? null
  )
}

export default function ContinuingEducation() {
  const [summary, setSummary] = useState<CeSummary | null>(null)
  const [rows, setRows] = useState<CeSubmission[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [form, setForm] = useState<CeFormValues>(EMPTY)
  const [file, setFile] = useState<File | null>(null)
  const [correcting, setCorrecting] = useState<CeSubmission | null>(null)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [formOk, setFormOk] = useState<string | null>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    const [s, l] = await Promise.all([fetchCeSummary(), fetchCeSubmissions()])
    if (!s.ok) setLoadError(s.message ?? 'Could not load your CE record.')
    else if (!l.ok) setLoadError(l.message ?? 'Could not load your submissions.')
    else setLoadError(null)
    setSummary(s.ok ? s.data ?? null : null)
    setRows(l.ok ? l.data ?? [] : null)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const set = (k: keyof CeFormValues) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }))

  function startCorrection(r: CeSubmission) {
    setCorrecting(r)
    setForm({
      requirement_kind: r.requirement_kind,
      hours_reported: String(Number(r.hours_reported)),
      cycle_end_date: r.cycle_end_date ?? '',
      completed_on: r.completed_on ?? '',
      provider: r.provider ?? '',
      course_title: r.course_title ?? '',
    })
    setFile(null)
    if (fileRef.current) fileRef.current.value = ''
    setFormError(null)
    setFormOk(null)
    formRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
  }

  function reset() {
    setCorrecting(null)
    setForm(EMPTY)
    setFile(null)
    if (fileRef.current) fileRef.current.value = ''
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setFormError(null)
    setFormOk(null)
    const hours = Number(form.hours_reported)
    if (!form.hours_reported.trim() || !Number.isFinite(hours) || hours <= 0 || hours > 200) {
      setFormError('Enter the hours completed (more than 0, at most 200).')
      return
    }
    if (file && file.size > MAX_CERTIFICATE_BYTES) {
      setFormError('The certificate must be 10 MB or smaller.')
      return
    }
    setBusy(true)
    try {
      const r = await submitCe(form, file)
      if (!r.ok) {
        setFormError(r.message ?? 'Could not record the submission.')
        return
      }
      setFormOk('Submitted. Your Broker of Record will review it — these hours are not verified until then.')
      reset()
      await load()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold text-[#F1F1F3]">Continuing Education</h1>
        <p className="mt-1 max-w-prose text-sm text-[#A1A1AA]">
          Report the education you completed. Submitting does not certify or verify anything — your hours
          count only after your Broker of Record reviews and verifies them.
        </p>
      </header>

      {loadError && (
        <div role="alert" data-testid="ce-load-error" className="rounded-md border border-[#7f1d1d] bg-[#2a0f12] px-4 py-3 text-sm text-[#fecaca]">
          {loadError}
        </div>
      )}

      {/* ── Recorded CE ─────────────────────────────────────────────── */}
      <section aria-labelledby="ce-record-h" className="rounded-lg border border-[#1a1a2e] bg-[#11111a] p-5">
        <h2 id="ce-record-h" className="text-sm font-medium text-[#F1F1F3]">Your CE record</h2>
        {!summary && !loadError && <p className="mt-2 text-sm text-[#A1A1AA]">Loading…</p>}
        {summary && <RecordSummary s={summary} />}
      </section>

      {/* ── Submit ──────────────────────────────────────────────────── */}
      <section aria-labelledby="ce-form-h" className="rounded-lg border border-[#1a1a2e] bg-[#11111a] p-5">
        <h2 id="ce-form-h" className="text-sm font-medium text-[#F1F1F3]">
          {correcting ? 'Correct and resubmit' : 'Report completed education'}
        </h2>
        {correcting && (
          <p data-testid="ce-correcting" className="mt-1 text-xs text-[#E8D5A3]">
            Correcting the submission rejected on {fmtDate(correcting.reviewed_at)}. This sends a new submission;
            the rejected one stays on record. Attach the certificate again if you have one.
          </p>
        )}
        <form ref={formRef} onSubmit={onSubmit} className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2" noValidate>
          <Field label="Requirement">
            <select aria-label="Requirement" value={form.requirement_kind} onChange={set('requirement_kind')} className={INPUT}>
              {Object.entries(KIND_LABEL).map(([k, l]) => (
                <option key={k} value={k}>{l}</option>
              ))}
            </select>
          </Field>
          <Field label="Hours completed">
            <input aria-label="Hours completed" type="number" inputMode="decimal" step="0.1" min="0.1" max="200"
              value={form.hours_reported} onChange={set('hours_reported')} className={INPUT} required />
          </Field>
          <Field label="Renewal (cycle end) date">
            <input aria-label="Renewal (cycle end) date" type="date" value={form.cycle_end_date} onChange={set('cycle_end_date')} className={INPUT} />
          </Field>
          <Field label="Completed on">
            <input aria-label="Completed on" type="date" value={form.completed_on} onChange={set('completed_on')} className={INPUT} />
          </Field>
          <Field label="Course title">
            <input aria-label="Course title" type="text" maxLength={300} value={form.course_title} onChange={set('course_title')} className={INPUT} />
          </Field>
          <Field label="Provider / school">
            <input aria-label="Provider / school" type="text" maxLength={200} value={form.provider} onChange={set('provider')} className={INPUT} />
          </Field>
          <Field label="Certificate (PDF, JPEG or PNG, up to 10 MB)">
            <input
              ref={fileRef}
              aria-label="Certificate"
              type="file"
              accept={ACCEPT}
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="text-xs text-[#A1A1AA]"
            />
          </Field>
          <div className="flex flex-wrap items-end gap-2 sm:col-span-2">
            <button type="submit" disabled={busy}
              className="rounded-md border border-[#C9A84C] bg-[#C9A84C]/10 px-4 py-2 text-sm text-[#E8D5A3] disabled:opacity-50">
              {busy ? 'Submitting…' : correcting ? 'Submit correction' : 'Submit for review'}
            </button>
            {correcting && (
              <button type="button" onClick={reset} className="rounded-md border border-[#252538] px-4 py-2 text-sm text-[#A1A1AA]">
                Cancel correction
              </button>
            )}
          </div>
        </form>
        {formError && <p role="alert" data-testid="ce-form-error" className="mt-3 text-sm text-[#fca5a5]">{formError}</p>}
        {formOk && <p role="status" data-testid="ce-form-ok" className="mt-3 text-sm text-[#86efac]">{formOk}</p>}
      </section>

      {/* ── Own submissions ────────────────────────────────────────── */}
      <section aria-labelledby="ce-list-h" className="rounded-lg border border-[#1a1a2e] bg-[#11111a] p-5">
        <h2 id="ce-list-h" className="text-sm font-medium text-[#F1F1F3]">Your submissions</h2>
        {rows && rows.length === 0 && <p className="mt-2 text-sm text-[#A1A1AA]">You have not submitted any continuing education yet.</p>}
        {rows && rows.length > 0 && (
          <ul className="mt-3 space-y-2">
            {rows.map((r) => {
              const newer = correctedBy(r, rows)
              return (
                <li key={r.id} data-testid="ce-submission-row" data-status={r.status} className="rounded-md border border-[#1a1a2e] bg-[#0b0b10] px-3 py-2 text-sm">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[#F1F1F3]">
                    <span data-testid="ce-row-status" className={STATUS_CLASS[r.status] ?? ''}>{STATUS_LABEL[r.status] ?? r.status}</span>
                    <span>{Number(r.hours_reported)} h · {KIND_LABEL[r.requirement_kind] ?? r.requirement_kind}</span>
                    <span className="text-[#A1A1AA]">Cycle ends {r.cycle_end_date ?? 'not reported'}</span>
                    <span className="text-[#A1A1AA]">Submitted {fmtDate(r.submitted_at)}</span>
                    {r.has_certificate && <span className="text-[#A1A1AA]">Certificate attached</span>}
                  </div>
                  {(r.course_title || r.provider) && (
                    <div className="text-xs text-[#71717A]">{[r.course_title, r.provider].filter(Boolean).join(' — ')}</div>
                  )}
                  {r.status !== 'submitted' && r.reviewed_at && (
                    <div className="mt-1 text-xs text-[#A1A1AA]">Reviewed {fmtDate(r.reviewed_at)}</div>
                  )}
                  {r.review_note && (
                    <div className="mt-1 text-xs text-[#F1F1F3]" data-testid="ce-row-note">
                      Broker of Record&apos;s note: {r.review_note}
                    </div>
                  )}
                  {r.status === 'rejected' &&
                    (newer ? (
                      <div className="mt-1 text-xs text-[#71717A]" data-testid="ce-row-corrected">
                        Corrected — resubmitted {fmtDate(newer.submitted_at)}.
                      </div>
                    ) : (
                      <button type="button" onClick={() => startCorrection(r)}
                        className="mt-2 rounded-md border border-[#252538] px-3 py-1 text-xs text-[#E8D5A3]">
                        Correct and resubmit
                      </button>
                    ))}
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}

const INPUT = 'w-full rounded-md border border-[#252538] bg-[#0b0b10] px-3 py-2 text-sm text-[#F1F1F3]'
const STATUS_CLASS: Record<string, string> = {
  submitted: 'text-[#fcd34d]',
  verified: 'text-[#86efac]',
  rejected: 'text-[#fca5a5]',
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block text-xs text-[#A1A1AA]">
      <span className="mb-1 block">{label}</span>
      {children}
    </label>
  )
}

function RecordSummary({ s }: { s: CeSummary }) {
  return (
    <div className="mt-2 space-y-1 text-sm" data-testid="ce-record" data-status={s.status}>
      <p data-testid="ce-record-label" className={s.verified ? 'text-[#86efac]' : s.status === 'pending' ? 'text-[#fcd34d]' : 'text-[#A1A1AA]'}>
        {s.status === 'verified'
          ? `Verified by Broker of Record${s.verified_by_name ? ` (${s.verified_by_name})` : ''} on ${fmtDate(s.verified_at)}`
          : s.status === 'pending'
            ? 'Agent-reported, pending review'
            : s.status === 'recorded'
              ? 'On record, not verified by your Broker of Record'
              : 'Not on record'}
      </p>
      {s.verified && s.hours_completed !== null && <p className="text-[#F1F1F3]">Verified hours: {s.hours_completed}</p>}
      {s.renewal_date && (
        <p className="text-[#F1F1F3]">
          Renewal date{s.verified ? '' : ' (as recorded, not verified)'}: {s.renewal_date}
        </p>
      )}
      {s.hours_required_recorded !== null && (s.verified || s.renewal_date) && (
        <p className="text-xs text-[#A1A1AA]" data-testid="ce-required">
          Required hours (as recorded): {s.hours_required_recorded}. Requirements differ for a first renewal and later
          renewals — confirm yours with your Broker of Record.
        </p>
      )}
      {s.pending_submissions > 0 && s.verified && (
        <p className="text-xs text-[#fcd34d]">{s.pending_submissions} newer submission(s) pending review.</p>
      )}
    </div>
  )
}
