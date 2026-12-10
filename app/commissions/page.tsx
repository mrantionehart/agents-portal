'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '../providers'
import Link from 'next/link'
// AP-VISIBILITY.1 — canonical Vault-fetch helper. See app/deals/page.tsx for
// full rationale. Same defect shape: previous code sent `Bearer <profile UUID>`
// and rendered "No commissions found" on the resulting 401.
import { authFetch } from '@/lib/supabase'
// COMMISSION-CANONICAL-FORMULA-1 — "Your Amount" must be the figure Vault
// would actually pay (net_commission), not agent_amount. See the module
// header for why agent_amount could not be trusted here.
import {
  formatPayable,
  totalPayable,
  pendingCalculationCount,
  referralDeduction,
  PENDING_CALCULATION_LABEL,
} from '@/lib/commissionPayable'
// HFOS-P1 — the agent's own terms. Every figure is rendered verbatim from
// Vault; this page performs no commission arithmetic of its own.
import CompensationTerms, {
  type CompensationPlan,
  type SignedTerms,
  type CapProgress,
  type CapBlock,
} from '@/components/CompensationTerms'
// FIN-CENTER-1 — "This year" totals use the brokerage's calendar year.
import { brokerageYear, paidInYear } from '@/lib/brokerageYear'

export default function CommissionsPage() {
  const { user, loading, signOut } = useAuth()
  const router = useRouter()
  const [commissions, setCommissions] = useState<any[]>([])
  const [commsLoading, setCommsLoading] = useState(true)
  const [commsError, setCommsError] = useState<string | null>(null)
  const [plan, setPlan] = useState<CompensationPlan | null>(null)
  const [capProgress, setCapProgress] = useState<CapProgress | null>(null)
  const [cap, setCap] = useState<CapBlock | null>(null)
  const [planError, setPlanError] = useState<string | null>(null)
  // FEE-NO-ASSUME-1 — Vault marks profile-default plans unverified.
  const [terms, setTerms] = useState<{ verified: boolean | null; notice: string | null; signed: SignedTerms | null }>({
    verified: null,
    notice: null,
    signed: null,
  })

  useEffect(() => {
    if (!loading && !user) {
      router.push('/login')
    }
  }, [user, loading, router])

  useEffect(() => {
    if (user) {
      fetchCommissions()
      fetchCompensation()
    }
  }, [user])

  const fetchCommissions = async () => {
    try {
      setCommsLoading(true)
      setCommsError(null)
      const res = await authFetch('/api/vault/commissions')
      if (!res.ok) {
        const msg =
          res.status === 401
            ? "We couldn't load your commissions — your session may have expired. Please refresh."
            : `We couldn't load your commissions (Vault returned ${res.status}). Please retry.`
        setCommsError(msg)
        setCommissions([])
        return
      }
      const data = await res.json()
      setCommissions(Array.isArray(data?.commissions) ? data.commissions : [])
    } catch (error) {
      console.error('Error fetching commissions:', error)
      setCommsError("We couldn't load your commissions — network error. Please retry.")
      setCommissions([])
    } finally {
      setCommsLoading(false)
    }
  }

  const fetchCompensation = async () => {
    try {
      setPlanError(null)
      const res = await authFetch('/api/vault/compensation')
      if (!res.ok) {
        // Say nothing rather than guess: a default plan shown to a founding
        // agent is worse than an honest blank.
        setPlanError(
          res.status === 401
            ? "We couldn't load your compensation terms — your session may have expired. Please refresh."
            : `We couldn't load your compensation terms (Vault returned ${res.status}).`,
        )
        setPlan(null)
        setCapProgress(null)
        setCap(null)
        return
      }
      const data = await res.json()
      setPlan(data?.plan ?? null)
      setTerms({
        verified: typeof data?.terms_verified === 'boolean' ? data.terms_verified : null,
        notice: typeof data?.terms_notice === 'string' ? data.terms_notice : null,
        signed: data?.signed_terms ?? null,
      })
      setCapProgress(data?.capProgress ?? null)
      // Vault's authoritative projected-vs-actual block.
      setCap(data?.cap ?? null)
    } catch (error) {
      console.error('Error fetching compensation:', error)
      setPlanError("We couldn't load your compensation terms — network error.")
      setPlan(null)
      setCapProgress(null)
      setCap(null)
    }
  }

  const handleSignOut = async () => {
    await signOut()
    router.push('/login')
  }

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'paid':
        return 'bg-green-500/15 text-green-400'
      case 'broker_approved':
        return 'bg-blue-500/15 text-blue-400'
      case 'pending_calculation':
        return 'bg-yellow-500/15 text-yellow-400'
      default:
        return 'bg-[#0a0a0f] text-white'
    }
  }

  if (loading) {
    return <div className="flex items-center justify-center min-h-screen">Loading...</div>
  }

  if (!user) {
    return null
  }

  // FIN-CENTER-1 — the summary cards are THIS calendar year's PAID figures,
  // selected by paid_at in the brokerage's zone. They were all-time sums while
  // Settings called them "YTD". Only the year filter is new; the totals still
  // come from Vault's recorded figures through the same helpers.
  const year = brokerageYear()
  const paidThisYear = commissions.filter((c) => paidInYear(c?.paid_at, year))
  const totalGross = paidThisYear.reduce((sum, c) => sum + (c.gross_commission || 0), 0)
  const totalEarned = totalPayable(paidThisYear)
  const pendingCalc = pendingCalculationCount(commissions)
  const anyReferral = commissions.some((c) => referralDeduction(c) != null)

  return (
    <div className="min-h-screen bg-[#0a0a0f]">
      {/* Header */}
      <header className="bg-[#0a0a0f] shadow">
        <div className="max-w-7xl mx-auto px-4 py-6 flex justify-between items-center">
          <div className="flex items-center gap-4">
            <Link href="/dashboard" className="text-blue-600 hover:text-blue-400">
              ← Dashboard
            </Link>
            <h1 className="text-3xl font-bold">Commissions</h1>
          </div>
          <button
            onClick={handleSignOut}
            className="bg-red-600 text-white px-4 py-2 rounded hover:bg-red-700"
          >
            Sign Out
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 py-8">
        <CompensationTerms
          plan={plan}
          capProgress={capProgress}
          cap={cap}
          error={planError}
          termsVerified={terms.verified}
          termsNotice={terms.notice}
          signedTerms={terms.signed}
        />

        {/* Summary Cards */}
        <div className="grid grid-cols-2 gap-6 mb-8">
          <div className="bg-[#0a0a0f] rounded-lg shadow p-6">
            <h3 className="text-lg font-semibold mb-2">Gross Commissions Paid — This year ({year})</h3>
            <p className="text-3xl font-bold">${totalGross.toLocaleString()}</p>
          </div>
          <div className="bg-[#0a0a0f] rounded-lg shadow p-6">
            <h3 className="text-lg font-semibold mb-2">Your Amount Paid — This year ({year})</h3>
            <p className="text-3xl font-bold">${totalEarned.toLocaleString()}</p>
            {/* The total covers only calculated commissions. Saying so is the
                point: a silently-short total is worse than a visible gap. */}
            {pendingCalc > 0 && (
              <p className="text-sm text-yellow-400 mt-2">
                {pendingCalc} commission{pendingCalc === 1 ? '' : 's'} not yet
                calculated — not included in this total.
              </p>
            )}
          </div>
        </div>

        {/* Commissions Table */}
        <div className="bg-[#0a0a0f] rounded-lg shadow">
          <div className="p-6 border-b">
            <h2 className="text-2xl font-bold">Commission Details</h2>
          </div>
          {commsLoading ? (
            <div className="p-6">Loading...</div>
          ) : commsError ? (
            <div className="p-6" role="alert">
              <p className="text-red-400">{commsError}</p>
              <button
                onClick={fetchCommissions}
                className="mt-3 bg-blue-600 text-white px-3 py-1 rounded hover:bg-blue-700"
              >
                Retry
              </button>
            </div>
          ) : commissions.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-[#050507]">
                  <tr>
                    <th className="px-6 py-3 text-left text-sm font-semibold">Property</th>
                    <th className="px-6 py-3 text-left text-sm font-semibold">Client</th>
                    <th className="px-6 py-3 text-left text-sm font-semibold">Gross Commission</th>
                    {/* COMMISSION-REFERRAL-CANONICAL-1 — an external referral
                        comes off the gross before the fee and the split, and
                        is usually the largest single reason the payable figure
                        is below the gross. The column only appears when some
                        commission on screen actually carries one. */}
                    {anyReferral && (
                      <th className="px-6 py-3 text-left text-sm font-semibold">Referral Fee</th>
                    )}
                    <th className="px-6 py-3 text-left text-sm font-semibold">Your Amount</th>
                    <th className="px-6 py-3 text-left text-sm font-semibold">Status</th>
                    <th className="px-6 py-3 text-left text-sm font-semibold">Paid Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {commissions.map((comm) => (
                    <tr key={comm.id} className="hover:bg-[#0a0a0f]">
                      <td className="px-6 py-3">{comm.transactions?.property_address || 'N/A'}</td>
                      <td className="px-6 py-3">{comm.transactions?.client_name || 'N/A'}</td>
                      <td className="px-6 py-3">${(comm.gross_commission || 0).toLocaleString()}</td>
                      {anyReferral && (
                        <td className="px-6 py-3 text-amber-400">
                          {referralDeduction(comm) != null
                            ? `-$${referralDeduction(comm)!.toLocaleString()}`
                            : '—'}
                        </td>
                      )}
                      <td className="px-6 py-3 font-semibold">
                        {formatPayable(comm) === PENDING_CALCULATION_LABEL ? (
                          <span className="text-yellow-400 font-normal text-sm">
                            {PENDING_CALCULATION_LABEL}
                          </span>
                        ) : (
                          formatPayable(comm)
                        )}
                      </td>
                      <td className="px-6 py-3">
                        <span className={`px-3 py-1 rounded-full text-sm ${getStatusColor(comm.commission_status)}`}>
                          {comm.commission_status}
                        </span>
                      </td>
                      <td className="px-6 py-3">
                        {comm.paid_at ? new Date(comm.paid_at).toLocaleDateString() : '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="p-6 text-gray-400">No commissions found</div>
          )}
        </div>
      </main>
    </div>
  )
}
