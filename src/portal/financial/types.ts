// ============================================================================
// FIN-CENTER-1 — wire types for the Agent Financial Center
// ============================================================================
// Mirrors Vault's `FinancialSummary` (src/lib/financial-documents/summary.ts)
// and the financial-documents list row. Every figure is Vault's recorded
// value in integer cents; the Portal formats them and computes nothing.
// ============================================================================

export type PayoutStatus = "paid" | "returned" | "reversed" | "canceled";

export interface FinancialSummary {
  year: number;
  earnings: { paid_cents: number; payment_count: number };
  payouts: {
    confirmed: Array<{
      ledger_id: string;
      commission_id: string;
      paid_on: string | null;
      amount_cents: number;
      method: string;
      reference: string | null;
      property: string;
      status: PayoutStatus;
    }>;
    pending: Array<{
      commission_id: string;
      property: string;
      net_cents: number | null;
      status: string;
      approved_at: string | null;
    }>;
  };
  commissions: Array<{
    commission_id: string;
    property: string;
    closing_date: string | null;
    status: string;
    gross_cents: number | null;
    net_cents: number | null;
    transaction_fee_cents: number | null;
    approved_at: string | null;
    paid_at: string | null;
  }>;
  transaction_fees: {
    year_total_cents: number;
    items: Array<{ commission_id: string; property: string; paid_at: string | null; fee_cents: number }>;
  };
  technology_fees: {
    invoices: Array<{
      billing_id: string;
      month: string;
      status: string;
      total_cents: number;
      waived: boolean;
      received_at: string | null;
      received_cents: number | null;
    }>;
    outstanding_cents: number;
    waiver_end_date: string | null;
    billing_start_date?: string | null;
    waiver_active: boolean;
  };
  payment_setup: { w9_status: string; w9_updated_at: string | null; payout_method: string };
}

export type FinancialDocType =
  | "commission_statement"
  | "payment_receipt"
  | "tech_fee_receipt"
  | "annual_summary";

export interface FinancialDocument {
  id: string;
  doc_type: FinancialDocType | string;
  stage: string | null;
  title: string;
  period_year: number | null;
  amount_cents: number | null;
  issued_at: string;
  version: number;
  superseded: boolean;
  source_table: string | null;
  source_id: string | null;
}
