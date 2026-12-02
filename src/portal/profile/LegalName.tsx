'use client'
// ============================================================================
// LEGAL-IDENTITY-1 · Profile → Legal name (read-only) + change request
// ============================================================================
// The display name on this page stays editable. The legal name is what the
// licence check compares with the state registry, so it is shown read-only
// and changes only through a request the Broker of Record reviews in Vault.
// ============================================================================
import { useCallback, useEffect, useState } from 'react'
import {
  formatName,
  loadLegalName,
  requestLegalNameChange,
  type LegalNameForm,
  type LegalNameState,
} from './legal-name-api'

const inputClass =
  'w-full px-4 py-3 rounded-xl bg-[#0a0a0f]/5 border border-white/10 text-white placeholder-gray-500 focus:outline-none focus:border-[#C9A84C]/50 transition'
const EMPTY: LegalNameForm = { first_name: '', middle_name: '', last_name: '', suffix: '', reason: '' }

export default function LegalName() {
  const [state, setState] = useState<LegalNameState | null | undefined>(undefined)
  const [open, setOpen] = useState(false)
  const [f, setF] = useState<LegalNameForm>(EMPTY)
  const [file, setFile] = useState<File | null>(null)
  const [sending, setSending] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null)

  const load = useCallback(async () => setState(await loadLegalName()), [])
  useEffect(() => {
    void load()
  }, [load])

  const submit = async () => {
    if (!f.first_name.trim() || !f.last_name.trim() || !f.reason.trim()) {
      setResult({ ok: false, text: 'Enter your legal first and last name and the reason for the change.' })
      return
    }
    setSending(true)
    setResult(null)
    const r = await requestLegalNameChange(f, file)
    setSending(false)
    if (!r.ok) {
      setResult({ ok: false, text: r.message ?? 'Could not send the request.' })
      return
    }
    setResult({ ok: true, text: 'Sent to your Broker of Record for review. Your legal name on record stays as it is until they approve it.' })
    setOpen(false)
    setF(EMPTY)
    setFile(null)
    await load()
  }

  const pending = state?.requests.find((r) => r.status === 'submitted') ?? null
  const lastDecided = state?.requests.find((r) => r.status !== 'submitted' && r.source === 'agent_request') ?? null
  const field = (k: keyof LegalNameForm, label: string, id: string) => (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-gray-400 mb-1.5">{label}</label>
      <input id={id} type="text" value={f[k]} onChange={(e) => setF((x) => ({ ...x, [k]: e.target.value }))} className={inputClass} />
    </div>
  )

  return (
    <div data-testid="legal-name">
      <label htmlFor="legal-name-on-record" className="block text-sm font-medium text-gray-400 mb-1.5">Legal name on record</label>
      {state === undefined ? (
        <p className="text-sm text-gray-500">Loading…</p>
      ) : state === null ? (
        <p className="text-sm text-red-400" role="alert">Could not load your legal name.</p>
      ) : !state.enabled ? (
        <p className="text-sm text-gray-500" data-testid="legal-name-not-enabled">Legal name records are not enabled yet. Your licence is checked as before.</p>
      ) : (
        <>
          <input
            id="legal-name-on-record"
            type="text"
            readOnly
            disabled
            value={state.legal_name ? formatName([state.legal_name.first_name, state.legal_name.middle_name, state.legal_name.last_name, state.legal_name.suffix]) : 'Not on record'}
            className={`${inputClass} opacity-70 cursor-not-allowed`}
          />
          <p className="mt-1 text-xs text-gray-500">
            Legal name on record — changes are reviewed by your Broker of Record. It is what your licence is checked against in the state registry. Your display name above is separate.
          </p>
          {pending && (
            <p className="mt-2 text-sm text-amber-300" data-testid="legal-name-pending">
              Change requested to {formatName([pending.new_first_name, pending.new_middle_name, pending.new_last_name, pending.new_suffix])} — waiting for your Broker of Record.
            </p>
          )}
          {!pending && lastDecided?.status === 'rejected' && (
            <p className="mt-2 text-sm text-gray-400" data-testid="legal-name-rejected">
              Your last request was not approved{lastDecided.review_note ? `: ${lastDecided.review_note}` : '.'}
            </p>
          )}
          {result && (
            <p role="status" className={`mt-2 text-sm ${result.ok ? 'text-emerald-400' : 'text-red-400'}`}>{result.text}</p>
          )}
          {state.can_request && !pending && !open && (
            <button type="button" onClick={() => { setOpen(true); setResult(null) }}
              className="mt-2 text-sm px-3 py-1.5 rounded-lg border border-white/10 text-gray-200 hover:bg-white/5">
              Request legal name change
            </button>
          )}
          {open && (
            <div className="mt-3 space-y-3 rounded-xl border border-white/10 p-4" data-testid="legal-name-form">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {field('first_name', 'Legal first name', 'ln-first')}
                {field('middle_name', 'Legal middle name (optional)', 'ln-middle')}
                {field('last_name', 'Legal last name', 'ln-last')}
                {field('suffix', 'Suffix (optional)', 'ln-suffix')}
              </div>
              {field('reason', 'Reason (e.g. marriage, court order)', 'ln-reason')}
              <div>
                <label htmlFor="ln-doc" className="block text-sm font-medium text-gray-400 mb-1.5">Supporting document (optional — PDF, JPEG or PNG, 10 MB max)</label>
                <input id="ln-doc" type="file" accept="application/pdf,image/jpeg,image/png" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="block w-full text-sm text-gray-300" />
              </div>
              <div className="flex gap-2">
                <button type="button" disabled={sending} onClick={() => void submit()}
                  className="px-4 py-2 rounded-xl bg-[#C9A84C] text-black text-sm font-semibold disabled:opacity-50">
                  {sending ? 'Sending…' : 'Send to Broker of Record'}
                </button>
                <button type="button" onClick={() => setOpen(false)} className="px-4 py-2 rounded-xl border border-white/10 text-sm text-gray-300">Cancel</button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
