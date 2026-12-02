/**
 * @jest-environment node
 */
/**
 * RENTCAST-QUOTA-1 stabilization · anonymous callers can no longer spend the shared RentCast allowance.
 */
import { describe, expect, it, jest } from "@jest/globals";

const guarded = jest.fn<(...a: unknown[]) => Promise<unknown>>();
jest.mock("@/lib/rentcast-quota", () => ({ guardedRentcastFetch: (...a: unknown[]) => guarded(...a) }));
jest.mock("@/lib/security", () => ({ clientIp: () => "1.2.3.4", requireRateLimit: async () => ({ response: null }) }));
const requireAuth = jest.fn<() => Promise<{ response: unknown; user?: unknown }>>();
jest.mock("@/lib/security/withAuth", () => ({ requireAuth: () => requireAuth() }));

process.env.RENTCAST_API_KEY = "k";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { GET } = require("@/app/api/cma/autocomplete/route");
const req = (q: string) => ({ url: `https://agents.example/api/cma/autocomplete?q=${encodeURIComponent(q)}`, headers: new Map() }) as never;

describe("/api/cma/autocomplete requires a session", () => {
  it("anonymous: 401, and neither the ledger nor RentCast is touched", async () => {
    requireAuth.mockResolvedValueOnce({ response: { status: 401 } });
    const res = await GET(req("13724 SW 92nd"));
    expect(res).toEqual({ status: 401 });
    expect(guarded).not.toHaveBeenCalled();
  });
  it("signed in: goes through the shared ledger", async () => {
    requireAuth.mockResolvedValueOnce({ response: null, user: { id: "u1" } });
    guarded.mockResolvedValueOnce(null);
    await GET(req("13724 SW 92nd"));
    expect(guarded).toHaveBeenCalledTimes(1);
  });
  it("no longer declares itself public", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    expect(require("@/app/api/cma/autocomplete/route").PUBLIC_ROUTE).toBeUndefined();
  });
});
