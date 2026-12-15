/**
 * @jest-environment jsdom
 */
// Who sees which client, from the query to the rendered page: agents only their own, brokers their
// working list, and contacts from older lead lists in neither until someone is assigned.
import { render, screen } from "@testing-library/react";

import ClientsClient from "../ClientsClient";
import { agentCanSeeClient, agentVisibleClientsOr, ownsClient } from "../client-access";
import { loadClientDetail, loadClientList } from "../loader";

jest.mock("server-only", () => ({}), { virtual: true });

const ME = "agent-me", OTHER = "agent-other";
type Row = Record<string, unknown> & { id: string };
const row = (id: string, over: Record<string, unknown> = {}): Row => ({
  id, full_name: id, email: null, phone: null, source: "website", assigned_agent_id: null, claimed_by: null,
  visibility: "broker_only", status: "new", source_context: null, target_areas: [], must_haves: [], ...over,
});
const claimed = { visibility: "assigned_agent", status: "claimed" };
const ROWS = [
  row("Mine", { assigned_agent_id: ME, visibility: "assigned_agent" }),
  row("Claimed by me", { claimed_by: ME, ...claimed }),
  row("Claimed then reassigned", { claimed_by: ME, assigned_agent_id: OTHER, ...claimed }),
  row("Pool lead", { visibility: "dispo_feed", status: "dispo" }),
  row("Another agent's client", { assigned_agent_id: OTHER }),
  row("Unassigned"),
  row("Old list", { source: "historical_lead_list" }),
  row("Old list, assigned to me", { source: "historical_lead_list", assigned_agent_id: ME }),
];

/** Evaluates the PostgREST `or` the loader sends; `rls: false` returns every row, as if policies failed open. */
function client(rows: Row[], rls = true) {
  const ors: string[] = [];
  const cond = (r: Row, c: string): boolean => {
    if (c.startsWith("and(")) return c.slice(4, -1).split(",").every((x) => cond(r, x));
    const m = c.match(/^(\w+)\.(not\.is|is|eq|neq)\.(.*)$/)!, v = r[m[1]!] ?? null;
    if (m[2] === "is") return v === null;
    if (m[2] === "not.is") return v !== null;
    return v !== null && (m[2] === "eq") === (v === m[3]);
  };
  const parts = (e: string) => e.match(/and\([^)]*\)|[^,]+/g)!;
  let id: string | null = null;
  const run = () => ({ error: null, data: rows.filter((r) => !rls || ors.every((e) => parts(e).some((c) => cond(r, c)))) });
  const b: Record<string, unknown> = {
    select: () => b, order: () => b, limit: () => b, eq: (_f: string, v: string) => { id = v; return b; },
    or: (e: string) => { ors.push(e); return b; },
    maybeSingle: async () => ({ error: null, data: rows.find((r) => r.id === id) ?? null }),
    then: (ok: (v: unknown) => unknown) => Promise.resolve(run()).then(ok),
  };
  return { from: () => b } as never;
}
const list = async (callerRole: string, rls = true) => {
  const r = await loadClientList({ supabase: client(ROWS, rls), callerId: callerRole === "broker" ? "the-broker" : ME, callerRole });
  if (r.kind !== "ok") throw new Error(r.message);
  return r.items;
};
const MY_ROWS = ["Mine", "Claimed by me", "Pool lead", "Old list, assigned to me"];

describe("client access", () => {
  it.each(["agent", "new_agent"])("%s: the page shows only their own clients and the pool", async (role) => {
    render(<ClientsClient items={await list(role)} />);
    for (const r of ROWS) {
      if (MY_ROWS.includes(r.id)) expect(screen.getByText(r.id)).toBeInTheDocument();
      else expect(screen.queryByText(r.id)).not.toBeInTheDocument();
    }
  });

  it("an agent still sees only their own when the database returns everything", async () => {
    expect((await list("agent", false)).map((r) => r.id)).toEqual(MY_ROWS);
  });

  it.each(["broker", "admin", "office_manager"])("%s: the page shows every working client, and old-list contacts only once assigned", async (role) => {
    render(<ClientsClient items={await list(role)} />);
    for (const r of ROWS) {
      if (r.id === "Old list") expect(screen.queryByText(r.id)).not.toBeInTheDocument();
      else expect(screen.getByText(r.id)).toBeInTheDocument();
    }
  });

  it.each(["Another agent's client", "Claimed then reassigned", "Unassigned", "Old list"])("an agent opening %s directly gets not found", async (id) => {
    expect(await loadClientDetail({ supabase: client(ROWS), callerId: ME, callerRole: "agent", clientId: id })).toEqual({ kind: "not_found" });
  });

  it("a broker can still open an old-list contact", async () => {
    expect((await loadClientDetail({ supabase: client(ROWS), callerId: "b", callerRole: "broker", clientId: "Old list" })).kind).toBe("ok");
  });

  it("nobody owns a client without a caller id, and the filter matches the in-code rule", async () => {
    expect(ownsClient({ assigned_agent_id: "", claimed_by: "", ...claimed }, "")).toBe(false);
    expect(agentVisibleClientsOr(ME)).toContain(`claimed_by.eq.${ME}`);
    const seen = new Set((await list("agent")).map((r) => r.id));
    for (const r of ROWS) expect(agentCanSeeClient(r as never, ME)).toBe(seen.has(r.id));
  });
});
