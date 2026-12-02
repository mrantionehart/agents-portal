/**
 * RENTCAST-QUOTA-1 · the Agent Portal's RentCast call uses the shared ledger and fails closed.
 */
import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { __setLedgerRpcForTests, guardedRentcastFetch } from "@/lib/rentcast-quota";
import { readFileSync } from "fs";

afterEach(() => __setLedgerRpcForTests(null));

describe("guardedRentcastFetch (Agent Portal)", () => {
  it("refused by the ledger: nothing is sent", async () => {
    __setLedgerRpcForTests(async () => ({ data: null, error: null }));
    const f = jest.fn();
    expect(await guardedRentcastFetch("autocomplete", "https://api.rentcast.io/v1/properties?address=x", {}, f as never)).toBeNull();
    expect(f).not.toHaveBeenCalled();
  });
  it("ledger error fails closed", async () => {
    __setLedgerRpcForTests(async () => { throw new Error("down"); });
    const f = jest.fn();
    expect(await guardedRentcastFetch("autocomplete", "u", {}, f as never)).toBeNull();
    expect(f).not.toHaveBeenCalled();
  });
  it("granted: reserves as agent_portal, sends once, settles with the status", async () => {
    const calls: unknown[] = [];
    __setLedgerRpcForTests(async (fn, args) => { calls.push([fn, args]); return { data: fn === "rentcast_reserve" ? 9 : null, error: null }; });
    const f = jest.fn(async () => ({ status: 200, ok: true }));
    const r = await guardedRentcastFetch("autocomplete", "u", {}, f as never);
    expect(r?.status).toBe(200);
    expect(calls).toEqual([["rentcast_reserve", { p_app: "agent_portal", p_op: "autocomplete" }], ["rentcast_settle", { p_id: 9, p_status: 200 }]]);
  });
  it("the autocomplete route never calls RentCast except through the ledger", () => {
    const src = readFileSync("app/api/cma/autocomplete/route.ts", "utf8");
    expect(src).toContain("guardedRentcastFetch(");
    expect(src.match(/\bfetch\(`https:\/\/api\.rentcast\.io/g)).toBeNull();
  });
});
