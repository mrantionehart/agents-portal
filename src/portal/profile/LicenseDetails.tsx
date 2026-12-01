'use client'
// ============================================================================
// LICENSE-READONLY-1 · Profile → Licence
// ============================================================================
// Before the state registry has matched a licence the agent may type their
// number (onboarding). Once matched, number, state, status and expiration are
// shown read-only — they come from the registry — and "Report a discrepancy"
// sends a report to the Broker of Record instead of editing anything.
// ============================================================================
import { useState } from 'react'
import { isLicenseRegistryMatched } from '@/lib/licensing/license-fields'
import { DISCREPANCY_FIELDS, reportLicenseDiscrepancy } from './license-discrepancy-api'

export interface LicenseProfile {
  role?: string | null
  license_number?: string | null
  license_state?: string | null
  license_status?: string | null
  license_expiration_date?: string | null
}

const STATUS_LABEL: Record<string, string> = {
  verified_active: 'Active — verified with the state registry',
  expiring_soon: 'Active, expiring soon — verified with the state registry',
  manual_verified: 'Verified by your Broker of Record',
  active: 'Active',
  expired: 'Expired (state registry)',
  inactive: 'Inactive (state registry)',
  suspended: 'Suspended (state registry)',
  not_found: 'Not found in the state registry',
  placeholder: 'Not a valid licence number',
  missing: 'No licence number on file',
  unknown: 'Not verified yet',
}

const inputClass =
  'w-full px-4 py-3 rounded-xl bg-[#0a0a0f]/5 border border-white/10 text-white placeholder-gray-500 focus:outline-none focus:border-[#C9A84C]/50 transition'

export default function LicenseDetails({
  profile,
  value,
  onChange,
}: {
  profile: LicenseProfile | null
  value: string
  onChange: (v: string) => void
}) {
  const locked = isLicenseRegistryMatched(profile?.license_status)
  const canReport = profile?.role === 'agent' || profile?.role === 'new_agent'
  const [open, setOpen] = useState(false)
  const [fields, setFields] = useState<string[]>([])
  const [message, setMessage] = useState('')
  const [sending, setSending] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null)

  const toggle = (f: string) => setFields((cur) => (cur.includes(f) ? cur.filter((x) => x !== f) : [...cur, f]))

  const send = async () => {
    if (fields.length === 0 || !message.trim()) {
      setResult({ ok: false, text: 'Choose what looks wrong and describe it.' })
      return
    }
    setSending(true)
    setResult(null)
    const r = await reportLicenseDiscrepancy(fields, message.trim())
    setSending(false)
    if (r.ok) {
      setResult({ ok: true, text: 'Sent to your Broker of Record for review. Your licence details stay as they are until it is resolved.' })
      setFields([])
      setMessage('')
      setOpen(false)
    } else {
      setResult({ ok: false, text: r.message ?? 'Could not send the report.' })
    }
  }

  return (
    <div data-testid="license-details">
      <label htmlFor="license-number" className="block text-sm font-medium text-gray-400 mb-1.5">License Number</label>
      {locked ? (
        <>
          <input id="license-number" type="text" value={profile?.license_number ?? ''} readOnly disabled className={`${inputClass} opacity-70 cursor-not-allowed`} />
          <div className="mt-2 text-xs text-gray-400 space-y-0.5" data-testid="license-registry-facts">
            <p>State: {profile?.license_state ?? '—'}</p>
            <p>Status: {STATUS_LABEL[profile?.license_status ?? ''] ?? profile?.license_status}</p>
            <p>Expires: {profile?.license_expiration_date ?? 'Not on record'}</p>
            <p className="text-gray-500">These details come from the state licence registry and cannot be edited here.</p>
          </div>
        </>
      ) : (
        <input
          id="license-number"
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={inputClass}
          placeholder="RE license #"
        />
      )}

      {canReport && (
        <div className="mt-2">
          {!open ? (
            <button type="button" onClick={() => { setOpen(true); setResult(null) }} className="text-xs font-semibold text-[#C9A84C] hover:underline">
              Report a discrepancy
            </button>
          ) : (
            <fieldset className="mt-2 rounded-xl border border-white/10 p-4 space-y-3" data-testid="license-discrepancy-form">
              <legend className="px-1 text-sm font-semibold text-gray-300">What looks wrong?</legend>
              <div className="flex flex-wrap gap-x-4 gap-y-2">
                {DISCREPANCY_FIELDS.map((f) => (
                  <label key={f.value} className="flex items-center gap-2 text-sm text-gray-300">
                    <input type="checkbox" checked={fields.includes(f.value)} onChange={() => toggle(f.value)} />
                    {f.label}
                  </label>
                ))}
              </div>
              <label htmlFor="license-discrepancy-message" className="block text-sm text-gray-400">Details for your Broker of Record</label>
              <textarea
                id="license-discrepancy-message"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                rows={3}
                maxLength={2000}
                className={`${inputClass} resize-none`}
                placeholder="e.g. I renewed on 10/12 and the registry still shows the old expiration date."
              />
              <div className="flex gap-2">
                <button type="button" onClick={send} disabled={sending} className="px-4 py-2 rounded-lg bg-[#C9A84C] text-[#050507] text-sm font-bold disabled:opacity-50">
                  {sending ? 'Sending…' : 'Send to Broker of Record'}
                </button>
                <button type="button" onClick={() => setOpen(false)} className="px-4 py-2 rounded-lg border border-white/10 text-sm text-gray-300">
                  Cancel
                </button>
              </div>
            </fieldset>
          )}
          {result && (
            <p role={result.ok ? 'status' : 'alert'} data-testid={result.ok ? 'license-discrepancy-ok' : 'license-discrepancy-error'} className={`mt-2 text-xs ${result.ok ? 'text-emerald-400' : 'text-red-400'}`}>
              {result.text}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
