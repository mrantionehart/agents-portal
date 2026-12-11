"use client";

// ============================================================================
// FIN-CENTER-1 — Agent Financial Center
// ============================================================================
// The agent's own recorded money, in one place: paid earnings for a calendar
// year, payouts, documents (statements / receipts / annual summaries),
// transaction fees, technology fees and payment setup.
//
// Every figure is read from Vault through the thin AP proxies:
//   /api/vault/financial-summary?year=      → { summary }
//   /api/vault/financial-documents?year=    → { documents }
//   /api/vault/financial-documents/{id}/download → { url, expires_in }
//   /api/vault/compensation                 → cap block (CompensationTerms)
// The Portal formats cents; it never prices a deal. These are RECORDED
// figures, so nothing here is labelled an estimate.
//
// The download URL is a 2-minute signed credential: it is requested on click,
// navigated to immediately, and never stored, cached or logged.
// ============================================================================

import { useCallback, useEffect, useState } from "react";

import { authFetch } from "@/lib/supabase";
import CompensationTerms, {
  type CapBlock,
  type CapProgress,
  type CompensationPlan,
  type SignedTerms,
} from "@/components/CompensationTerms";
import { cls } from "@/src/design/tokens";
import { brokerageYear } from "@/lib/brokerageYear";

import type { FinancialDocument, FinancialSummary, PayoutStatus } from "./types";

// ── formatting (presentation only) ──────────────────────────────────────────

const TZ = "America/New_York";


export const money = (cents: number | null | undefined): string =>
  cents == null
    ? "—"
    : (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });

/** A calendar date ("2026-03-14") rendered without a timezone shift. */
function fmtDay(iso: string | null | undefined): string {
  if (!iso) return "—";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  // Timestamps carry a time — render them in the brokerage's zone.
  if (iso.length > 10) {
    const d = new Date(iso);
    if (!Number.isNaN(d.getTime())) return d.toLocaleDateString("en-US", { timeZone: TZ });
  }
  return `${Number(m[2])}/${Number(m[3])}/${m[1]}`;
}

function fmtMonth(iso: string): string {
  const m = /^(\d{4})-(\d{2})/.exec(iso);
  if (!m) return iso;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 15));
  return d.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}

const humanize = (s: string | null | undefined): string =>
  !s ? "—" : s.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

export const W9_LABELS: Record<string, string> = {
  not_recorded: "Not recorded",
  not_received: "Not received",
  received: "Received",
  verified: "Verified",
  needs_update: "Needs update",
};

const PAYOUT_METHOD_LABELS: Record<string, string> = {
  check_or_wire: "Check or wire",
  check: "Check",
  wire: "Wire",
  ach: "ACH",
};
const methodLabel = (m: string | null | undefined) => (m ? PAYOUT_METHOD_LABELS[m] ?? humanize(m) : "—");

const PAYOUT_STATUS: Record<PayoutStatus, { label: string; tone: string }> = {
  paid: { label: "Paid", tone: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/30" },
  returned: { label: "Returned", tone: "bg-red-500/15 text-red-300 ring-red-500/30" },
  reversed: { label: "Reversed", tone: "bg-red-500/15 text-red-300 ring-red-500/30" },
  canceled: { label: "Canceled", tone: "bg-zinc-500/15 text-zinc-300 ring-zinc-500/30" },
};

const DOC_GROUPS: Array<{ type: string; label: string }> = [
  { type: "commission_statement", label: "Commission statements" },
  { type: "payment_receipt", label: "Payment receipts" },
  { type: "tech_fee_receipt", label: "Technology fee receipts" },
  { type: "annual_summary", label: "Annual summaries" },
];

// ── small building blocks ───────────────────────────────────────────────────

function Section({ id, title, children, note }: { id: string; title: string; children: React.ReactNode; note?: React.ReactNode }) {
  return (
    <section aria-labelledby={`fin-${id}`} className={`${cls.card} p-5`} data-testid={`fin-section-${id}`}>
      <h2 id={`fin-${id}`} className="text-base font-semibold text-[#F1F1F3]">{title}</h2>
      {note && <p className="mt-1 text-xs text-[#71717A]">{note}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Stat({ label, value, testId, sub }: { label: string; value: string; testId?: string; sub?: string }) {
  return (
    <div>
      <dt className="text-xs text-[#A1A1AA]">{label}</dt>
      <dd className="text-2xl font-semibold text-[#F1F1F3]" data-testid={testId}>{value}</dd>
      {sub && <p className="text-xs text-[#71717A] mt-0.5">{sub}</p>}
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-sm text-[#71717A]">{children}</p>;
}

function Badge({ children, tone, testId }: { children: React.ReactNode; tone: string; testId?: string }) {
  return (
    <span data-testid={testId} className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ring-1 ${tone}`}>
      {children}
    </span>
  );
}

// ── page ────────────────────────────────────────────────────────────────────

type Load<T> = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; data: T };

const loadError = (what: string, status: number) =>
  status === 401
    ? `We couldn't load your ${what} — your session may have expired. Please refresh.`
    : `We couldn't load your ${what} (Vault returned ${status}). Please retry.`;

type Comp = {
  plan: CompensationPlan | null;
  capProgress: CapProgress | null;
  cap: CapBlock | null;
  verified: boolean | null;
  notice: string | null;
  signed: SignedTerms | null;
};

export interface FinancialCenterProps {
  /** Injected for tests; production uses the real clock. */
  now?: Date;
  /** Injected for tests; production navigates the tab to the signed URL. */
  navigate?: (url: string) => void;
}

export default function FinancialCenter({ now, navigate }: FinancialCenterProps = {}) {
  const currentYear = brokerageYear(now);
  const years = [currentYear, currentYear - 1, currentYear - 2];
  const [year, setYear] = useState(currentYear);

  const [summary, setSummary] = useState<Load<FinancialSummary>>({ status: "loading" });
  const [docs, setDocs] = useState<Load<FinancialDocument[]>>({ status: "loading" });
  const [comp, setComp] = useState<{ data: Comp | null; error: string | null }>({ data: null, error: null });
  const [downloading, setDownloading] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const loadSummary = useCallback(async (y: number) => {
    setSummary({ status: "loading" });
    try {
      const res = await authFetch(`/api/vault/financial-summary?year=${y}`);
      if (!res.ok) return setSummary({ status: "error", message: loadError("financial summary", res.status) });
      const body = await res.json();
      if (!body?.summary) return setSummary({ status: "error", message: "We couldn't read your financial summary. Please retry." });
      setSummary({ status: "ready", data: body.summary as FinancialSummary });
    } catch {
      setSummary({ status: "error", message: "We couldn't load your financial summary — network error. Please retry." });
    }
  }, []);

  const loadDocs = useCallback(async (y: number) => {
    setDocs({ status: "loading" });
    try {
      const res = await authFetch(`/api/vault/financial-documents?year=${y}`);
      if (!res.ok) return setDocs({ status: "error", message: loadError("documents", res.status) });
      const body = await res.json();
      setDocs({ status: "ready", data: Array.isArray(body?.documents) ? body.documents : [] });
    } catch {
      setDocs({ status: "error", message: "We couldn't load your documents — network error. Please retry." });
    }
  }, []);

  useEffect(() => {
    loadSummary(year);
    loadDocs(year);
  }, [year, loadSummary, loadDocs]);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const res = await authFetch("/api/vault/compensation");
        if (!live) return;
        if (!res.ok) return setComp({ data: null, error: loadError("annual cap progress", res.status) });
        const d = await res.json();
        if (!live) return;
        setComp({
          error: null,
          data: {
            plan: d?.plan ?? null,
            capProgress: d?.capProgress ?? null,
            cap: d?.cap ?? null,
            verified: typeof d?.terms_verified === "boolean" ? d.terms_verified : null,
            notice: typeof d?.terms_notice === "string" ? d.terms_notice : null,
            signed: d?.signed_terms ?? null,
          },
        });
      } catch {
        if (live) setComp({ data: null, error: "We couldn't load your annual cap progress — network error." });
      }
    })();
    return () => {
      live = false;
    };
  }, []);

  const download = async (doc: FinancialDocument) => {
    setDownloadError(null);
    setDownloading(doc.id);
    try {
      const res = await authFetch(`/api/vault/financial-documents/${encodeURIComponent(doc.id)}/download`);
      const body = res.ok ? await res.json() : null;
      if (!res.ok || typeof body?.url !== "string") {
        setDownloadError(
          res.status === 404
            ? "That document is no longer available."
            : "We couldn't prepare that download. Please try again.",
        );
        return;
      }
      (navigate ?? ((u: string) => window.location.assign(u)))(body.url);
    } catch {
      setDownloadError("We couldn't prepare that download — network error. Please try again.");
    } finally {
      setDownloading(null);
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 space-y-5" data-testid="financial-center">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-[#F1F1F3]">Financial Center</h1>
          <p className="text-sm text-[#A1A1AA]">
            Your recorded earnings, payouts, fees and documents from HartFelt Vault.
          </p>
        </div>
        <label className="text-sm text-[#A1A1AA]">
          Year{" "}
          <select
            aria-label="Year"
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            className="ml-1 rounded-md border border-[#252538] bg-[#1a1a25] px-2 py-1 text-[#F1F1F3]"
          >
            {years.map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
        </label>
      </header>

      {summary.status === "loading" && (
        <p role="status" className="text-sm text-[#A1A1AA]">Loading your financial summary…</p>
      )}
      {summary.status === "error" && (
        <div role="alert" className={`${cls.card} p-5`} data-testid="fin-summary-error">
          <p className="text-sm text-red-400">{summary.message}</p>
          <button type="button" className={`${cls.buttonGhost} mt-2`} onClick={() => loadSummary(year)}>
            Retry
          </button>
        </div>
      )}

      {summary.status === "ready" && <Overview s={summary.data} />}

      <Section id="cap" title="Annual cap progress">
        {comp.data || comp.error ? (
          <CompensationTerms
            plan={comp.data?.plan ?? null}
            capProgress={comp.data?.capProgress ?? null}
            cap={comp.data?.cap ?? null}
            error={comp.error}
            termsVerified={comp.data?.verified ?? null}
            termsNotice={comp.data?.notice ?? null}
            signedTerms={comp.data?.signed ?? null}
          />
        ) : (
          <p role="status" className="text-sm text-[#A1A1AA]">Loading…</p>
        )}
      </Section>

      {summary.status === "ready" && <Payouts s={summary.data} />}

      <Section
        id="documents"
        title="Documents"
        note="Statements and receipts issued by your brokerage. Downloads open a link that expires after two minutes."
      >
        {downloadError && (
          <p role="alert" className="mb-3 text-sm text-red-400" data-testid="fin-download-error">{downloadError}</p>
        )}
        {docs.status === "loading" ? (
          <p role="status" className="text-sm text-[#A1A1AA]">Loading documents…</p>
        ) : docs.status === "error" ? (
          <div role="alert" data-testid="fin-docs-error">
            <p className="text-sm text-red-400">{docs.message}</p>
            <button type="button" className={`${cls.buttonGhost} mt-2`} onClick={() => loadDocs(year)}>
              Retry
            </button>
          </div>
        ) : docs.data.length === 0 ? (
          <Empty>No documents have been issued for {year} yet.</Empty>
        ) : (
          <div className="space-y-5">
            {DOC_GROUPS.map((g) => {
              const rows = docs.data.filter((d) => d.doc_type === g.type);
              if (rows.length === 0) return null;
              return (
                <div key={g.type}>
                  <h3 className="text-sm font-semibold text-[#E4E4E7]">{g.label}</h3>
                  {g.type === "annual_summary" && (
                    <p className="text-xs text-amber-300 mt-0.5">Not an IRS Form 1099.</p>
                  )}
                  <ul className="mt-2 divide-y divide-[#1a1a2e]">
                    {rows.map((d) => (
                      <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2" data-testid={`fin-doc-${d.id}`}>
                        <div className="min-w-0">
                          <p className="text-sm text-[#F1F1F3]">
                            {d.title}
                            {d.stage && g.type === "commission_statement" && (
                              <span className="ml-2 text-xs text-[#A1A1AA]">({humanize(d.stage)})</span>
                            )}
                          </p>
                          <p className="text-xs text-[#71717A]">
                            Issued {fmtDay(d.issued_at)} · version {d.version}
                            {d.amount_cents != null && <> · {money(d.amount_cents)}</>}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          {d.superseded && (
                            <Badge tone="bg-zinc-500/15 text-zinc-300 ring-zinc-500/30" testId={`fin-doc-superseded-${d.id}`}>
                              Superseded — a newer version exists
                            </Badge>
                          )}
                          <button
                            type="button"
                            className={cls.buttonAccent}
                            onClick={() => download(d)}
                            disabled={downloading === d.id}
                            aria-label={`Download ${d.title}${d.superseded ? " (superseded)" : ""}`}
                          >
                            {downloading === d.id ? "Preparing…" : "Download"}
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        )}
      </Section>

      {summary.status === "ready" && (
        <>
          <TransactionFees s={summary.data} />
          <TechnologyFees s={summary.data} />
          <PaymentSetup s={summary.data} />
        </>
      )}
    </div>
  );
}

// ── sections ────────────────────────────────────────────────────────────────

function pendingTotals(s: FinancialSummary) {
  const calculated = s.payouts.pending.filter((p) => p.net_cents != null);
  return {
    count: s.payouts.pending.length,
    // A display total of Vault's recorded net figures — not a calculation of
    // any commission. Uncalculated rows are counted, not guessed.
    cents: calculated.reduce((sum, p) => sum + (p.net_cents as number), 0),
    uncalculated: s.payouts.pending.length - calculated.length,
  };
}

function Overview({ s }: { s: FinancialSummary }) {
  const p = pendingTotals(s);
  return (
    <Section id="overview" title={`Overview — ${s.year}`} note="Paid earnings count payments recorded in this calendar year.">
      <dl className="grid grid-cols-1 gap-5 sm:grid-cols-3">
        <Stat
          label={`Paid earnings (${s.year})`}
          value={money(s.earnings.paid_cents)}
          testId="fin-paid-earnings"
          sub={`${s.earnings.payment_count} payment${s.earnings.payment_count === 1 ? "" : "s"}`}
        />
        <Stat
          label="Pending payouts"
          value={money(p.cents)}
          testId="fin-pending-amount"
          sub={
            `${p.count} pending` +
            (p.uncalculated > 0 ? ` · ${p.uncalculated} not yet calculated (not included)` : "")
          }
        />
        <Stat
          label={`Transaction fees (${s.year})`}
          value={money(s.transaction_fees.year_total_cents)}
          testId="fin-overview-fees"
        />
      </dl>
    </Section>
  );
}

function Payouts({ s }: { s: FinancialSummary }) {
  const { confirmed, pending } = s.payouts;
  return (
    <Section id="payouts" title="Payouts">
      <h3 className="text-sm font-semibold text-[#E4E4E7]">Pending</h3>
      {pending.length === 0 ? (
        <Empty>No payouts are pending.</Empty>
      ) : (
        <ul className="mt-2 divide-y divide-[#1a1a2e]">
          {pending.map((p) => (
            <li key={p.commission_id} className="flex flex-wrap justify-between gap-2 py-2 text-sm" data-testid={`fin-pending-${p.commission_id}`}>
              <span className="text-[#F1F1F3]">{p.property}</span>
              <span className="text-[#A1A1AA]">
                {humanize(p.status)}
                {p.approved_at && <> · approved {fmtDay(p.approved_at)}</>}
              </span>
              <span className="font-medium text-[#F1F1F3]">
                {p.net_cents == null ? "Not yet calculated" : money(p.net_cents)}
              </span>
            </li>
          ))}
        </ul>
      )}

      <h3 className="mt-5 text-sm font-semibold text-[#E4E4E7]">Confirmed in {s.year}</h3>
      {confirmed.length === 0 ? (
        <Empty>No payments recorded for {s.year}.</Empty>
      ) : (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-[#A1A1AA]">
              <tr>
                <th className="py-1 pr-3 font-medium">Date</th>
                <th className="py-1 pr-3 font-medium">Property</th>
                <th className="py-1 pr-3 font-medium">Method</th>
                <th className="py-1 pr-3 font-medium">Reference</th>
                <th className="py-1 pr-3 font-medium">Amount</th>
                <th className="py-1 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1a1a2e]">
              {confirmed.map((c) => {
                const st = PAYOUT_STATUS[c.status] ?? PAYOUT_STATUS.reversed;
                const closed = c.status !== "paid";
                return (
                  <tr key={c.ledger_id} data-testid={`fin-payout-${c.ledger_id}`} className={closed ? "text-[#71717A]" : "text-[#F1F1F3]"}>
                    <td className="py-2 pr-3">{fmtDay(c.paid_on)}</td>
                    <td className="py-2 pr-3">{c.property}</td>
                    <td className="py-2 pr-3">{methodLabel(c.method)}</td>
                    <td className="py-2 pr-3">{c.reference || "—"}</td>
                    <td className={`py-2 pr-3 ${closed ? "line-through" : ""}`}>{money(c.amount_cents)}</td>
                    <td className="py-2">
                      <Badge tone={st.tone} testId={`fin-payout-status-${c.ledger_id}`}>{st.label}</Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {confirmed.some((c) => c.status !== "paid") && (
            <p className="mt-2 text-xs text-[#71717A]">
              Returned, reversed or canceled payments are shown for your records and are not counted in paid earnings.
            </p>
          )}
        </div>
      )}
    </Section>
  );
}

function TransactionFees({ s }: { s: FinancialSummary }) {
  const t = s.transaction_fees;
  return (
    <Section id="transaction-fees" title="Transaction fees">
      <dl>
        <Stat label={`Total for ${s.year}`} value={money(t.year_total_cents)} testId="fin-txfee-total" />
      </dl>
      {t.items.length === 0 ? (
        <div className="mt-3"><Empty>No transaction fees recorded for {s.year}.</Empty></div>
      ) : (
        <ul className="mt-3 divide-y divide-[#1a1a2e]">
          {t.items.map((f) => (
            <li key={f.commission_id} className="flex justify-between gap-2 py-2 text-sm">
              <span className="text-[#F1F1F3]">{f.property}</span>
              <span className="text-[#A1A1AA]">paid {fmtDay(f.paid_at)}</span>
              <span className="font-medium text-[#F1F1F3]">{money(f.fee_cents)}</span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function TechnologyFees({ s }: { s: FinancialSummary }) {
  const t = s.technology_fees;
  return (
    <Section id="technology-fees" title="Technology fees">
      <dl className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <Stat label="Outstanding balance" value={money(t.outstanding_cents)} testId="fin-tech-outstanding" />
        <Stat
          label="Fee waiver"
          testId="fin-tech-waiver"
          value={t.waiver_end_date ? (t.waiver_active ? "Active" : "Ended") : "None"}
          sub={t.waiver_end_date ? `${t.waiver_active ? "Through" : "Ended"} ${fmtDay(t.waiver_end_date)}` : undefined}
        />
      </dl>
      {t.invoices.length === 0 ? (
        <div className="mt-3"><Empty>No technology fee invoices.</Empty></div>
      ) : (
        <ul className="mt-3 divide-y divide-[#1a1a2e]">
          {t.invoices.map((i) => (
            <li key={i.billing_id} className="flex flex-wrap justify-between gap-2 py-2 text-sm" data-testid={`fin-invoice-${i.billing_id}`}>
              <span className="text-[#F1F1F3]">{fmtMonth(i.month)}</span>
              <span className="text-[#A1A1AA]">
                {i.waived ? "Waived" : humanize(i.status)}
                {i.received_at && <> · received {fmtDay(i.received_at)}</>}
              </span>
              <span className="font-medium text-[#F1F1F3]">{money(i.total_cents)}</span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function PaymentSetup({ s }: { s: FinancialSummary }) {
  const p = s.payment_setup;
  return (
    <Section id="payment-setup" title="Payment setup">
      <dl className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <Stat
          label="W-9"
          value={W9_LABELS[p.w9_status] ?? humanize(p.w9_status)}
          testId="fin-w9-status"
          sub={p.w9_updated_at ? `Updated ${fmtDay(p.w9_updated_at)}` : undefined}
        />
        <Stat label="Payout method" value={methodLabel(p.payout_method)} testId="fin-payout-method" />
      </dl>
      <p className="mt-3 text-xs text-[#71717A]">
        To update your W-9 or payout details, contact your Broker of Record.
      </p>
    </Section>
  );
}
