/**
 * @jest-environment node
 */
// ============================================================================
// AGENT PORTAL 2.0 — Sidebar nav config tests
// ============================================================================
// V3 + broker-only gating contract.
// ============================================================================

import { NAV_ITEMS, isBrokerTier, visibleNavItems } from "../nav-config";

describe("NAV_ITEMS (R5 — Training Hub absorbs Resources; AGENT.DOCS.1 adds Library; HOTFIX.AP.STR.001 adds Buildings)", () => {
  it("ships the 18 documented items in order (FIN-CENTER-1 adds Financial, Commissions, CloseIQ before Settings)", () => {
    expect(NAV_ITEMS.map((i) => i.label)).toEqual([
      "Home",
      "Transactions",
      "Clients",
      "Buildings",
      "My Follow-Ups",
      "Developer Opportunities",
      "AI",
      "Calendar",
      "Meetings",
      "Notifications",
      "The Ring",
      "Matrix Simulator",
      "Training",
      "Library",
      "Financial",
      "Commissions",
      "CloseIQ",
      "Settings",
    ]);
  });

  it("FIN-CENTER-1 — Financial, Commissions and CloseIQ route to their pages, agent-visible", () => {
    const want: Record<string, string> = { financial: "/financial", commissions: "/commissions", closeiq: "/closeiq" };
    for (const [id, href] of Object.entries(want)) {
      const item = NAV_ITEMS.find((i) => i.id === id)!;
      expect(item).toBeDefined();
      expect(item.href).toBe(href);
      expect(item.brokerOnly).toBeUndefined();
      expect(visibleNavItems("agent").some((i) => i.id === id)).toBe(true);
    }
    // Financial Center is in-shell; the other two are the legacy pages.
    expect(NAV_ITEMS.find((i) => i.id === "financial")!.legacy).toBeUndefined();
    expect(NAV_ITEMS.find((i) => i.id === "commissions")!.legacy).toBe(true);
    expect(NAV_ITEMS.find((i) => i.id === "closeiq")!.legacy).toBe(true);
  });

  it("DEVINTEL-P3I — Developer Opportunities routes to /developer-opportunities, agent-visible, after My Follow-Ups", () => {
    const labels = NAV_ITEMS.map((i) => i.label);
    expect(labels.indexOf("Developer Opportunities")).toBe(labels.indexOf("My Follow-Ups") + 1);
    const d = NAV_ITEMS.find((i) => i.id === "developer-opportunities")!;
    expect(d.href).toBe("/developer-opportunities");
    // Agent-visible: this is the agent's own assigned work, not broker tooling.
    expect(d.brokerOnly).toBeUndefined();
    // And it must NOT be the legacy Private Opportunities page.
    expect(d.href).not.toBe("/opportunities");
    expect(d.legacy).toBeUndefined();
  });

  it("[CRITICAL] Private Opportunities is untouched by DEVINTEL-P3I", () => {
    // A different, unrelated feature. If it ever appears in NAV_ITEMS it must
    // keep its own href; P3I must never have repointed or replaced it.
    const priv = NAV_ITEMS.filter((i) => i.href === "/opportunities");
    for (const p of priv) expect(p.label).not.toBe("Developer Opportunities");
  });

  it("COMM-1C — The Ring sits between Notifications and Matrix Simulator and points at /the-ring", () => {
    const labels = NAV_ITEMS.map((i) => i.label);
    expect(labels.indexOf("The Ring")).toBe(labels.indexOf("Notifications") + 1);
    expect(labels.indexOf("The Ring")).toBe(labels.indexOf("Matrix Simulator") - 1);
    const r = NAV_ITEMS.find((i) => i.id === "the-ring")!;
    expect(r.href).toBe("/the-ring");
    expect(r.brokerOnly).toBeUndefined();
  });

  it("HARTFELT MATRIX — Matrix Simulator sits between The Ring and Training, agent-visible, /the-matrix", () => {
    const labels = NAV_ITEMS.map((i) => i.label);
    expect(labels.indexOf("Matrix Simulator")).toBe(labels.indexOf("The Ring") + 1);
    expect(labels.indexOf("Matrix Simulator")).toBe(labels.indexOf("Training") - 1);
    const m = NAV_ITEMS.find((i) => i.id === "the-matrix")!;
    expect(m.href).toBe("/the-matrix");
    expect(m.brokerOnly).toBeUndefined();
  });

  it("AGENT-PORTAL-MEETINGS — Meetings sits between Calendar and Notifications", () => {
    const labels = NAV_ITEMS.map((i) => i.label);
    expect(labels.indexOf("Meetings")).toBe(labels.indexOf("Calendar") + 1);
    expect(labels.indexOf("Notifications")).toBe(labels.indexOf("Meetings") + 1);
  });

  it("AGENT-PORTAL-MEETINGS — Meetings routes to /meetings, id 'meetings', icon 'calendar-clock', agent-visible", () => {
    const m = NAV_ITEMS.find((i) => i.id === "meetings")!;
    expect(m).toBeDefined();
    expect(m.href).toBe("/meetings");
    expect(m.icon).toBe("calendar-clock");
    expect(m.brokerOnly).toBeUndefined();
  });

  it("AP-FOLLOWUPS-1 — My Follow-Ups routes to /follow-ups, agent-visible, after Buildings", () => {
    const labels = NAV_ITEMS.map((i) => i.label);
    // Deliberately NOT between Clients and Buildings: HOTFIX.AP.STR.001 pins
    // that adjacency and two guards enforce it.
    expect(labels.indexOf("My Follow-Ups")).toBe(labels.indexOf("Buildings") + 1);
    const f = NAV_ITEMS.find((i) => i.id === "follow-ups")!;
    expect(f).toBeDefined();
    expect(f.href).toBe("/follow-ups");
    expect(f.icon).toBe("calendar-clock");
    // An agent's own follow-ups — never broker-gated.
    expect(f.brokerOnly).toBeUndefined();
  });

  it("HOTFIX.AP.STR.001 — Buildings sits immediately after Clients", () => {
    const labels = NAV_ITEMS.map((i) => i.label);
    expect(labels.indexOf("Buildings")).toBe(labels.indexOf("Clients") + 1);
  });

  it("HOTFIX.AP.STR.001 — Buildings routes to /buildings, id 'buildings', icon 'building-2', agent-visible", () => {
    const b = NAV_ITEMS.find((i) => i.id === "buildings")!;
    expect(b).toBeDefined();
    expect(b.href).toBe("/buildings");
    expect(b.icon).toBe("building-2");
    expect(b.brokerOnly).toBeUndefined();
  });

  it("Transactions points to /workspace (AP2.1B's dashboard URL)", () => {
    const t = NAV_ITEMS.find((i) => i.id === "transactions")!;
    expect(t.href).toBe("/workspace");
  });

  it("R5 — Training is now in-shell (not flagged legacy); Resources removed", () => {
    const t = NAV_ITEMS.find((i) => i.id === "training");
    expect(t).toBeDefined();
    expect(t?.href).toBe("/training");
    expect(t?.legacy).toBeUndefined();
    expect(NAV_ITEMS.find((i) => i.id === "resources")).toBeUndefined();
  });

  it("every item has a unique id + href", () => {
    const ids = NAV_ITEMS.map((i) => i.id);
    const hrefs = NAV_ITEMS.map((i) => i.href);
    expect(new Set(ids).size).toBe(NAV_ITEMS.length);
    expect(new Set(hrefs).size).toBe(NAV_ITEMS.length);
  });

  it("no AP2.1A nav item is broker-only", () => {
    // All spec'd items are agent-visible; broker-only entries will be
    // added in AP2.1H+ for broker dashboards. The gate is in place but
    // currently filters nothing.
    expect(NAV_ITEMS.every((i) => !i.brokerOnly)).toBe(true);
  });
});

describe("isBrokerTier", () => {
  it("admits broker, admin, office_manager", () => {
    expect(isBrokerTier("broker")).toBe(true);
    expect(isBrokerTier("admin")).toBe(true);
    expect(isBrokerTier("office_manager")).toBe(true);
  });

  it("rejects agent, null, undefined, unknown", () => {
    expect(isBrokerTier("agent")).toBe(false);
    expect(isBrokerTier(null)).toBe(false);
    expect(isBrokerTier(undefined)).toBe(false);
    expect(isBrokerTier("agent_pro")).toBe(false);
  });
});

describe("visibleNavItems (broker-only filter)", () => {
  it("agent sees only non-broker-only items", () => {
    expect(visibleNavItems("agent").length).toBe(NAV_ITEMS.length);
  });

  it("HOTFIX.AP.STR.001 — a standard agent sees the Buildings item", () => {
    expect(visibleNavItems("agent").some((i) => i.id === "buildings")).toBe(true);
  });

  it("broker sees all items (including any future broker-only)", () => {
    expect(visibleNavItems("broker").length).toBe(NAV_ITEMS.length);
  });

  it("null role (logged-out edge) still receives non-broker items", () => {
    expect(visibleNavItems(null).length).toBe(NAV_ITEMS.length);
  });
});

describe("AP2 contract — no Vault writes from nav", () => {
  it("no nav href points at a known mutation surface", () => {
    const FORBIDDEN = ["docusign", "envelope", "send", "/api/paperwork/portal/send"];
    for (const item of NAV_ITEMS) {
      for (const f of FORBIDDEN) {
        expect(item.href.toLowerCase().includes(f)).toBe(false);
      }
    }
  });
});
