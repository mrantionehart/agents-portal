/** @jest-environment node */
// Every value here is synthetic (example.test, 555-01xx).
import { installLogRedaction, isPrivateKey, redact, redactText } from "@/lib/security/log-redaction";

const PRIVATE = ["Casey", "Sample", "casey.sample", "example.test", "555", "0142", "12 Nowhere", "123-45-6789", "hunter2"];
const clean = (v: unknown) => { const s = typeof v === "string" ? v : JSON.stringify(v); for (const p of PRIVATE) expect(s).not.toContain(p); return s; };

describe("text", () => {
  it.each([
    "sent to casey.sample@example.test", "casey.sample%40example.test", "call 305-555-0142 now", "(305) 555-0142", "+13055550142", "3055550142",
    "1 305.555.0142", "+442079550142", "ssn 123-45-6789", '{"full_name":"Casey Sample","phone":"x"}',
    'duplicate: Key (email)=(casey.sample@example.test) already exists.', "Key (tenant_id, full_name)=(1, Casey Sample) already exists.",
    'Failing row contains (1, Casey Sample, (305) 555-0142, "12 Nowhere").', "GET /x?name=Casey&token_hash=hunter2hunter2",
    "Bearer hunter2hunter2hunter2", "eyJhbGciOiJ.eyJhunter2xx.hunter2",
  ])("removes personal details: %#", (s) => { clean(redactText(s)); });

  it.each([
    "profile=3f2b8c1e-9d44-4a6b-8f10-123456789012", "at 1765843200000 took 2145ms", "stamp 20261215221505", "total $1,234,567.89 for 250 rows",
    "2026-12-15T22:15:05.123Z", "commit ad4dc4f9b55ce8ff85f67ade182aa1dad78fe345", "lat 26.1420358 lng -81.7948103", "evt_1NG8Du2eZvKYlo2C", "PGRST116 at route.ts:42:17",
  ])("keeps what is needed to investigate: %s", (s) => { expect(redactText(s)).toBe(s); });
});

describe("objects", () => {
  it("hides private fields at any depth and keeps ids and counts", () => {
    const out = redact({ id: "a1", email_count: 3, contact: { first_name: "Casey", lastName: "Sample", mobile_phone: 3055550142, street_address: "12 Nowhere", tenant_id: "t1" }, rows: [{ name: "Casey Sample", email: "x" }], step: { name: "import" } });
    const s = clean(out);
    expect(out).toMatchObject({ id: "a1", email_count: 3, contact: { tenant_id: "t1" }, step: { name: "import" } });
    expect(s).toContain("[redacted]");
  });
  it("knows private field names from look-alikes", () => {
    for (const k of ["email", "agentEmail", "phone_e164", "contact_name", "clientFirstName", "ssn", "new_password", "refresh_token", "Authorization", "mailing_address"]) expect([k, isPrivateKey(k)]).toEqual([k, true]);
    for (const k of ["id", "file_name", "table_name", "email_status", "phone_count", "token_count", "max_tokens", "user_id", "status", "ip_address_count", "hostname", "username_id"]) expect([k, isPrivateKey(k)]).toEqual([k, false]);
  });
  it("keeps an error's type, code and stack", () => {
    const e = Object.assign(new TypeError("no mailbox casey.sample@example.test"), { code: "23505", details: "Key (phone)=(3055550142) already exists.", cause: new Error("305-555-0142") });
    const out = redact(e) as Error & { code: string; details: string; cause: Error };
    expect(out).toBeInstanceOf(Error); expect([out.name, out.code]).toEqual(["TypeError", "23505"]);
    expect(out.stack).toContain("log-redaction.test");
    clean([out.message, out.stack, out.details, out.cause.message]);
  });
  it("handles loops, maps, headers and binary, and never changes the caller's object", () => {
    const o: Record<string, unknown> = { email: "casey.sample@example.test" }; o.self = o;
    const out = redact(o) as Record<string, unknown>;
    expect(out.self).toBe(out); expect(o.email).toBe("casey.sample@example.test");
    clean(redact(new Map([["phone", "3055550142"]]))); clean(redact(new Headers({ authorization: "hunter2", cookie: "hunter2" })));
    expect(redact(new Uint8Array(4))).toBe("[4 bytes]");
  });
});

describe("console", () => {
  const fake = () => { const seen: unknown[][] = []; const f = (...a: unknown[]) => { seen.push(a); }; return { seen, c: { log: f, info: f, warn: f, error: f, debug: f, trace: f } as unknown as Console }; };
  it("filters every level, once", () => {
    const { c, seen } = fake(); installLogRedaction(c); const first = c.log; installLogRedaction(c); expect(c.log).toBe(first);
    for (const l of ["log", "info", "warn", "error", "debug", "trace"] as const) c[l]("to casey.sample@example.test", { full_name: "Casey Sample" });
    expect(seen).toHaveLength(6); clean(seen);
  });
  it("withholds the line when a value cannot be read, instead of failing or leaking", () => {
    const { c, seen } = fake(); installLogRedaction(c);
    const trap = { get email(): string { throw new Error("casey.sample@example.test"); } };
    expect(() => c.error(trap)).not.toThrow(); clean(seen);
  });
  it("is installed when the server starts, and the start-up hook is switched on", async () => {
    const before = { ...console };
    try { const { register } = await import("@/instrumentation"); register(); expect(console.error).not.toBe(before.error); } finally { Object.assign(console, before); }
    expect((await import("@/next.config.js")).default.experimental?.instrumentationHook).toBe(true);
  });
});
