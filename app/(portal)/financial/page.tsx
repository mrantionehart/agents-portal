// ============================================================================
// AGENT PORTAL 2.0 — FIN-CENTER-1 — Financial Center
// ============================================================================
// Native (portal) route, rendered inside the AP2 shell (Sidebar / TopBar from
// the (portal) layout, which also redirects signed-out users to /login).
// FinancialCenter fetches the caller-scoped Vault proxies on the client with
// the agent's bearer token; this file holds no data access.
// ============================================================================

import FinancialCenter from "@/src/portal/financial/FinancialCenter";

export const metadata = {
  title: "Financial Center",
};

export default function FinancialPage() {
  return <FinancialCenter />;
}
