// ============================================================================
// AGENT PORTAL 2.0 — Sidebar navigation config
// ============================================================================
// Single declarative list of nav items. The Sidebar reads this — the
// only place a route changes when we ship a new (portal) page.
//
// ── AP2 NAVIGATION SPEC OF RECORD ───────────────────────────────────────────
// This comment IS the AP2 nav design spec of record (there is no separate
// AP2.1H document in the repo). The locked 11-item order is:
//
//   Home / Transactions / Clients / Buildings / AI / Calendar /
//   Meetings / Notifications / Training / Library / Settings
//
// Future reordering, additions, or removals still require documented product
// approval recorded here before the array below changes.
//
// AGENT-PORTAL-MEETINGS — Adds "Meetings" as the approved 11th item, inserted
// between Calendar and Notifications (its natural grouping). No other item was
// reordered. This is the documented product authorization for the change
// (granted alongside the Vault agent-safe projection, PR #118). Points at
// /meetings — the agent's own broker meeting requests, backed by the merged
// Vault agent-safe API.
//
// R5 — Training Hub unifies the old Training + Script Library +
// Resources surfaces under one (portal) destination at /training.
// The standalone Resources sidebar entry was removed (its content
// is now a tab inside Training). Legacy /training was renamed to
// /training-legacy so the new hub owns /training; cards in the hub's
// Training tab deep-link there for video playback.
//
// AGENT.DOCS.1 — Adds "Library" as a top-level nav item between
// Training and Settings. Points at the blank-template library at
// /library, gated server-side by the agent-scoped Vault endpoint.
//
// HOTFIX.AP.STR.001 — Adds "Buildings" immediately after Clients. Migration
// rationale: the Airbnb-friendly building directory shipped only in the
// legacy Portal 1.0 shell (app/components/SidebarNav.tsx -> /str-directory)
// and was never carried into Portal 2.0, so agents lost the surface. This
// entry restores it natively at /buildings (Vault-backed, unchanged proxy).
//
// FIN-CENTER-1 — Adds "Financial" (/financial, the Agent Financial Center),
// "Commissions" (/commissions) and "CloseIQ" (/closeiq), inserted together
// between Library and Settings. Documented product authorization: the owner's
// FIN-CENTER-1 approval of the Agent Financial Center. Commissions and CloseIQ
// existed only in the legacy Portal 1.0 sidebar (app/components/SidebarNav.tsx);
// /commissions was reachable only via Settings → Earnings. All three are the
// agent's own surfaces (no brokerOnly). No other item was reordered.
// ============================================================================

export type NavItem = {
  id: string;
  label: string;
  /** Lucide icon name (resolved by the Sidebar). */
  icon:
    | "home"
    | "list-checks"
    | "users"
    | "building-2"
    | "sparkles"
    | "calendar"
    | "calendar-clock"
    | "bell"
    | "graduation-cap"
    | "swords"
    | "table-2"
    | "book-open"
    | "library"
    | "wallet"
    | "receipt"
    | "target"
    | "settings";
  href: string;
  /** Optional gate. When true, the item only renders for broker tier. */
  brokerOnly?: boolean;
  /** True when this item routes to a legacy page (outside (portal)). */
  legacy?: boolean;
};

/** Sidebar order is fixed by AP2.1H — do NOT reorder without updating
 *  the AP2 design doc. */
export const NAV_ITEMS: ReadonlyArray<NavItem> = [
  { id: "home",         label: "Home",          icon: "home",            href: "/home" },
  { id: "transactions", label: "Transactions",  icon: "list-checks",     href: "/workspace" },
  { id: "clients",      label: "Clients",       icon: "users",           href: "/clients" },
  { id: "buildings",    label: "Buildings",     icon: "building-2",      href: "/buildings" },
  // AP-FOLLOWUPS-1 — the agent's own follow-ups, served by Vault. Placed
  // AFTER Buildings on purpose: HOTFIX.AP.STR.001 pins Buildings to sit
  // immediately after Clients, and two guards enforce it.
  { id: "follow-ups",   label: "My Follow-Ups", icon: "calendar-clock",  href: "/follow-ups" },
  // DEVINTEL-P3I — developer relationships the broker has assigned to this
  // agent, served entirely by Vault. Placed AFTER My Follow-Ups so the two
  // pins already guarded stay intact: HOTFIX.AP.STR.001 keeps Buildings
  // immediately after Clients, and COMM-1C keeps The Ring between
  // Notifications and Training. Shares the building icon with Buildings —
  // the icon union is closed, and widening it is a bigger change than this
  // entry deserves.
  { id: "developer-opportunities", label: "Developer Opportunities", icon: "building-2", href: "/developer-opportunities" },
  // HOLDINGS / REAL ESTATE SEPARATION (2026-11-13) — "Deal Opportunities"
  // (HartFelt Holdings dispo deals) was removed from the agent nav. Agents
  // receive BROKERAGE LEADS through Clients → Claim; Holdings deals go to
  // external buyers, never to Real Estate agents.
  { id: "ai",           label: "AI",            icon: "sparkles",        href: "/ai" },
  { id: "calendar",     label: "Calendar",      icon: "calendar",        href: "/calendar" },
  { id: "meetings",     label: "Meetings",      icon: "calendar-clock",  href: "/meetings" },
  { id: "notifications",label: "Notifications", icon: "bell",            href: "/notifications" },
  // COMM-1C — "The Ring" is the agent-facing Ring learner surface (Practice /
  // Seller Lead Certification / History). Documented product authorization:
  // COMM-1C Agent Ring Access (grants the agent surface for the Ring, whose
  // engine + APIs live in Vault; the Portal calls them with the agent's Bearer
  // token). Placed next to Training as a sibling learning destination; no other
  // item reordered.
  { id: "the-ring",     label: "The Ring",      icon: "swords",          href: "/the-ring" },
  // HARTFELT READY — Matrix Practical Simulator (agent-facing MLS listing
  // practice; engine + routes live in Vault, called with the agent's Bearer
  // token, exactly like The Ring). Documented authorization: "HARTFELT MATRIX
  // SIMULATOR — APPROVED, Phases 2B–2C". Placed next to The Ring as a sibling
  // learning destination; no other item reordered.
  { id: "the-matrix",   label: "Matrix Simulator", icon: "table-2",      href: "/the-matrix" },
  { id: "training",     label: "Training",      icon: "graduation-cap",  href: "/training" },
  { id: "library",      label: "Library",       icon: "library",         href: "/library" },
  // FIN-CENTER-1 — see header.
  { id: "financial",    label: "Financial",     icon: "wallet",          href: "/financial" },
  { id: "commissions",  label: "Commissions",   icon: "receipt",         href: "/commissions", legacy: true },
  { id: "closeiq",      label: "CloseIQ",       icon: "target",          href: "/closeiq",     legacy: true },
  { id: "settings",     label: "Settings",      icon: "settings",        href: "/settings" },
] as const;

/** Tier check. Mirrors Vault's isBrokerTier vocabulary so the same
 *  semantic predicate evaluates the same way on both sides. */
export function isBrokerTier(role: string | null | undefined): boolean {
  return role === "broker" || role === "admin" || role === "office_manager";
}

/** Filter the nav list for a given role. */
export function visibleNavItems(role: string | null | undefined): NavItem[] {
  const broker = isBrokerTier(role);
  return NAV_ITEMS.filter((item) => (item.brokerOnly ? broker : true));
}

/** Active when the pathname matches the item's href.
 *  /home is exact-match to avoid matching every route. Nested routes
 *  (e.g. /workspace/abc-123) light up their parent.
 *  Guarded against prefix false-positives like /clients-other → /clients. */
export function isActiveRoute(pathname: string, href: string): boolean {
  if (href === "/home") return pathname === "/home";
  if (pathname === href) return true;
  return pathname.startsWith(href + "/");
}
