// ============================================================================
// RENTCAST-QUOTA-1 · the Agent Portal's RentCast calls use the SAME account-wide
// ledger as Vault (one RentCast key, one database: rentcast_reserve /
// rentcast_settle, migration 20261202011125 in hartfelt-vault).
// No request is sent without a reserved slot; any ledger error is a refusal
// (fail closed). The slot is settled with the HTTP status (RentCast bills 200 only).
// ============================================================================
import { createClient } from "@supabase/supabase-js";

type Rpc = (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
let rpcImpl: Rpc | null = null;
export function __setLedgerRpcForTests(f: Rpc | null) { rpcImpl = f; }
function rpc(fn: string, args: Record<string, unknown>) {
  if (rpcImpl) return rpcImpl(fn, args);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("ledger not configured");
  return createClient(url, key, { auth: { persistSession: false } }).rpc(fn, args);
}

export async function guardedRentcastFetch(op: string, url: string, init: RequestInit, doFetch: typeof fetch = fetch): Promise<Response | null> {
  let id: number | null = null;
  try {
    const { data, error } = await rpc("rentcast_reserve", { p_app: "agent_portal", p_op: op });
    if (!error && data !== null && data !== undefined && Number.isFinite(Number(data))) id = Number(data);
  } catch { id = null; }
  if (id === null) return null;
  const res = await doFetch(url, init);
  try { await rpc("rentcast_settle", { p_id: id, p_status: res.status }); } catch { /* stays counted */ }
  return res;
}
