// ============================================================================
// AGENT PORTAL 2.0 — AP2.1F — Notifications inbox helpers
// ============================================================================
// Pure derivations: schema mirror, type → category mapping, filter
// composition, time-ago formatter, icon mapping. All inputs are
// plain JSON shapes; no Supabase / DOM dependencies.
//
// Schema mirrors the EXISTING `notifications` table that the legacy
// /notifications page already reads (and the dashboard topbar bell
// in the parent Vault project queries via read_at IS NULL).
// ============================================================================

export interface NotificationRow {
  id: string;
  user_id: string;
  title: string;
  /** body — production column. NOT 'message'. Documented in legacy
   *  /notifications page comments (Sprint D-3 Track F.0.1 fix). */
  body: string | null;
  type: string;
  /** read_at — timestamptz. NULL = unread, ISO string = read. */
  read_at: string | null;
  created_at: string;
  /** Optional deep-link the producer (Vault) embedded. */
  action_url?: string | null;
  /** Optional polymorphic foreign key. The only `related_type` we
   *  surface a deep-link for is "transaction" (→ /workspace/<uuid>). */
  related_type?: string | null;
  related_id?: string | null;
  /**
   * Producer metadata. Read for ONE thing: a contract signature notice's
   * `transaction_id`.
   *
   * 🔑 WHY IT HAS TO COME FROM HERE. Vault's signature-lifecycle rows set
   * `related_type: 'form_instance'` and `related_id` to the FORM INSTANCE id,
   * and `related_id` cannot be changed to the transaction — it is the dedup
   * ledger's key, and repointing it would re-announce every envelope in
   * flight. The transaction id the Portal needs is in the metadata already.
   */
  metadata?: Record<string, unknown> | null;
}

// ── Categories ──────────────────────────────────────────────────────

export type Category = "transactions" | "paperwork" | "meetings" | "system" | "other";

/** Map an existing notification.type id to one of the spec'd filter
 *  categories. Soft mapping — unknown types fall through to "system". */
export function categoryFor(type: string): Category {
  switch (type) {
    case "deal":
    case "lead":
    case "commission":
      return "transactions";
    case "compliance":
    case "signature":
    case "envelope":
    case "portal":
    case "paperwork":
      return "paperwork";
    // Broker meeting requests (Vault MeetingStatusChanged / reminders).
    case "meeting_request":
    case "meeting_decision":
    case "meeting_status":
    case "meeting_reminder":
      return "meetings";
    case "training":
    case "event":
    case "chat":
    case "system":
      return "system";
    default:
      return "other";
  }
}

export type StatusFilter = "all" | "unread";
export type CategoryFilter = "all" | "transactions" | "paperwork" | "meetings" | "system";

/** Apply both filters. AND across axes. */
export function applyFilters(
  rows: NotificationRow[],
  filters: { status: StatusFilter; category: CategoryFilter }
): NotificationRow[] {
  return rows.filter((n) => {
    if (filters.status === "unread" && n.read_at) return false;
    if (filters.category !== "all") {
      const cat = categoryFor(n.type);
      // "system" filter includes "other" (catch-all) so unknown types
      // surface somewhere by default.
      if (filters.category === "system" && cat !== "system" && cat !== "other") return false;
      if (filters.category === "transactions" && cat !== "transactions") return false;
      if (filters.category === "paperwork" && cat !== "paperwork") return false;
      if (filters.category === "meetings" && cat !== "meetings") return false;
    }
    return true;
  });
}

// ── Counts ──────────────────────────────────────────────────────────

export interface InboxCounts {
  total: number;
  unread: number;
  transactions: number;
  paperwork: number;
  meetings: number;
  system: number;
}

export function inboxCounts(rows: NotificationRow[]): InboxCounts {
  let unread = 0,
    transactions = 0,
    paperwork = 0,
    meetings = 0,
    system = 0;
  for (const n of rows) {
    if (!n.read_at) unread += 1;
    const c = categoryFor(n.type);
    if (c === "transactions") transactions += 1;
    else if (c === "paperwork") paperwork += 1;
    else if (c === "meetings") meetings += 1;
    else system += 1;
  }
  return { total: rows.length, unread, transactions, paperwork, meetings, system };
}

// ── Time-ago + icon ─────────────────────────────────────────────────

/** Time-ago label. Now is passed in so tests are deterministic. */
export function timeAgo(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const diff = Math.floor((now.getTime() - date.getTime()) / 1000);
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 604800) return `${Math.floor(diff / 86400)}d ago`;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** Category icon — emoji from the legacy page's set. Returns "🔔" as
 *  the default so unmapped types still get a sensible glyph. */
export function iconFor(type: string): string {
  switch (type) {
    case "deal":
      return "💼";
    case "commission":
      return "💰";
    case "lead":
      return "👤";
    case "compliance":
      return "📋";
    case "training":
      return "📚";
    case "chat":
      return "💬";
    case "event":
      return "📅";
    case "signature":
      return "✍️";
    case "envelope":
      return "📨";
    case "portal":
      return "🪪";
    case "meeting_request":
    case "meeting_decision":
    case "meeting_status":
    case "meeting_reminder":
      return "🤝";
    default:
      return "🔔";
  }
}

// ── Link target derivation ──────────────────────────────────────────

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A `related_type` value we know how to deep-link safely. */
function isTransactionRelatedType(t: string | null | undefined): boolean {
  if (!t) return false;
  const v = t.toLowerCase();
  return v === "transaction" || v === "deal";
}

/**
 * Contract signature relatedness. Vault sets `related_type='form_instance'`
 * with the FORM INSTANCE id in `related_id`.
 *
 * 🛑 THESE ROWS RENDERED WITH NO LINK AT ALL, and that is the defect this
 * exists to fix. `form_instance` is not `transaction`, and the `action_url`
 * Vault writes is `/paperwork/review?contract=<id>` — a VAULT broker route,
 * correctly refused by `isSafeInternalUrl`. So `linkTargetFor` fell through to
 * `null` and the agent got a bell row they could not click.
 *
 * It mattered little while Vault only announced ERL-14 and the broker-only
 * acquisition line. Vault PR #2198 widened the notifier to every contract type
 * with the assigned agent as the primary audience, which makes an unclickable
 * row the normal case rather than the edge.
 *
 * 🔑 THE PORTAL DERIVES ITS OWN ROUTE, exactly as it does for `crm_followup`:
 * one row, two apps, two route spaces. The producer's URL is never trusted.
 */
function isFormInstanceRelatedType(t: string | null | undefined): boolean {
  return !!t && t.toLowerCase() === "form_instance";
}

/** The transaction a contract notice is about, from producer metadata. */
function transactionIdFromMetadata(n: NotificationRow): string | null {
  const raw = n.metadata?.transaction_id;
  return typeof raw === "string" && UUID_RE.test(raw) ? raw : null;
}

/** Meeting deep-link relatedness. Vault sets related_type='meeting'. */
function isMeetingRelatedType(t: string | null | undefined): boolean {
  return !!t && t.toLowerCase() === "meeting";
}

/**
 * CRM follow-up relatedness. Vault sets related_type='crm_followup' with the
 * TASK id in related_id.
 *
 * 🔑 THE TASK ID IS NOT ADDRESSABLE HERE. The Portal has no per-task route, so
 * the link goes to the agent's own list. Vault's own `action_url` on these rows
 * is `/client-intelligence/<leadId>` — a VAULT route that means nothing in this
 * app, and which `isSafeInternalUrl` correctly refuses. One row, two apps, two
 * route spaces: that is exactly why the related_type branch exists and why it
 * does not trust the producer's URL.
 */
function isFollowupRelatedType(t: string | null | undefined): boolean {
  return !!t && t.toLowerCase() === "crm_followup";
}

/** Whitelist of internal app routes we will follow as `action_url`.
 *  Anything else (including absolute URLs to external domains) is
 *  ignored to avoid letting Vault inject open redirects through the
 *  notification stream. */
function isSafeInternalUrl(url: string): boolean {
  if (!url) return false;
  // Must be a single-slash absolute path; reject protocol-relative
  // ("//evil.com"), schemes ("https://"), control chars, and back-
  // referenced ".." traversal.
  if (!url.startsWith("/")) return false;
  if (url.startsWith("//")) return false;
  if (/[\s\\]/.test(url)) return false;
  if (url.includes("..")) return false;
  // Optional further hardening: only allow paths under known portal
  // surfaces. This list mirrors the AP2.1A-H route table.
  const ALLOWED_PREFIXES = [
    "/home",
    "/workspace",
    "/clients",
    "/calendar",
    "/meetings",
    "/notifications",
    "/ai",
    "/settings",
    // AP-FOLLOWUPS-1 — My Follow-Ups.
    "/follow-ups",
    // DEAL-DISPO-AGENTS — Vault's publish notice links `/deal-opportunities?id=`.
    "/deal-opportunities",
    // Required-training notices (CTM enrollment, weekly reminders) → My Training.
    "/training",
  ];
  return ALLOWED_PREFIXES.some((p) => url === p || url.startsWith(p + "/") || url.startsWith(p + "?"));
}

/**
 * Derive a deep-link target for the row. Order:
 *   1. If related_type names a transaction AND related_id is a UUID →
 *      /workspace/<uuid>
 *   2. Else if action_url is a safe internal route → action_url
 *   3. Else null (no link rendered)
 * Pure — does no I/O.
 */
export function linkTargetFor(n: NotificationRow): string | null {
  // 1. Polymorphic foreign key.
  if (
    isTransactionRelatedType(n.related_type) &&
    typeof n.related_id === "string" &&
    UUID_RE.test(n.related_id)
  ) {
    return `/workspace/${n.related_id}`;
  }
  // 1b. Meeting foreign key → the agent-safe meeting detail.
  if (
    isMeetingRelatedType(n.related_type) &&
    typeof n.related_id === "string" &&
    UUID_RE.test(n.related_id)
  ) {
    return `/meetings/${n.related_id}`;
  }
  // 1c. CRM follow-up → the agent's own list. Deliberately NOT related_id:
  //     there is no per-task route in this app, and inventing one would 404.
  if (isFollowupRelatedType(n.related_type)) {
    return "/follow-ups";
  }
  // 1d. Contract signature notice → the transaction workspace, which is where
  //     the Documents tab and the executed copy live. The form instance id in
  //     `related_id` is not addressable in this app, so the transaction comes
  //     from metadata; without a usable one the row falls through to the
  //     action_url check and then to null, rather than linking somewhere
  //     invented.
  if (isFormInstanceRelatedType(n.related_type)) {
    const txn = transactionIdFromMetadata(n);
    if (txn) return `/workspace/${txn}`;
  }
  // 2. Producer-provided action_url, ONLY if it points at an internal
  //    portal route. Vault could otherwise inject an external redirect.
  if (typeof n.action_url === "string" && isSafeInternalUrl(n.action_url)) {
    return n.action_url;
  }
  return null;
}

// Exported for tests.
export const _internal = { isSafeInternalUrl, isTransactionRelatedType };
