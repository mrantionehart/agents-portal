/**
 * @jest-environment node
 */
// ============================================================================
// AGENT PORTAL 2.0 — AP2.1F — Notifications helpers tests
// ============================================================================

import {
  applyFilters,
  categoryFor,
  iconFor,
  inboxCounts,
  linkTargetFor,
  timeAgo,
  type NotificationRow,
} from "../notifications-helpers";

function n(over: Partial<NotificationRow> = {}): NotificationRow {
  return {
    id: "n1",
    user_id: "u1",
    title: "Hello",
    body: "Body",
    type: "deal",
    read_at: null,
    created_at: "2026-06-25T08:00:00Z",
    action_url: null,
    related_type: null,
    related_id: null,
    ...over,
  };
}

describe("categoryFor — type → category mapping", () => {
  it.each([
    ["deal", "transactions"],
    ["lead", "transactions"],
    ["commission", "transactions"],
    ["compliance", "paperwork"],
    ["signature", "paperwork"],
    ["envelope", "paperwork"],
    ["portal", "paperwork"],
    ["paperwork", "paperwork"],
    ["training", "system"],
    ["event", "system"],
    ["chat", "system"],
    ["system", "system"],
    ["unknown_type", "other"],
  ])("type=%s → %s", (type, expected) => {
    expect(categoryFor(type)).toBe(expected);
  });
});

describe("applyFilters", () => {
  const set: NotificationRow[] = [
    n({ id: "a", type: "deal", read_at: null }),
    n({ id: "b", type: "compliance", read_at: "2026-06-25T07:00:00Z" }),
    n({ id: "c", type: "training", read_at: null }),
    n({ id: "d", type: "unknown_type", read_at: null }),
  ];

  it("status=all + category=all → identity", () => {
    expect(applyFilters(set, { status: "all", category: "all" }).length).toBe(4);
  });
  it("status=unread → excludes read_at!=null", () => {
    expect(applyFilters(set, { status: "unread", category: "all" }).map((x) => x.id)).toEqual([
      "a",
      "c",
      "d",
    ]);
  });
  it("category=transactions → only deal/lead/commission", () => {
    expect(applyFilters(set, { status: "all", category: "transactions" }).map((x) => x.id)).toEqual(["a"]);
  });
  it("category=paperwork → only paperwork-flavored", () => {
    expect(applyFilters(set, { status: "all", category: "paperwork" }).map((x) => x.id)).toEqual(["b"]);
  });
  it("category=system → system + other (catch-all)", () => {
    expect(applyFilters(set, { status: "all", category: "system" }).map((x) => x.id).sort()).toEqual([
      "c",
      "d",
    ]);
  });
  it("combined unread + transactions", () => {
    expect(
      applyFilters(set, { status: "unread", category: "transactions" }).map((x) => x.id)
    ).toEqual(["a"]);
  });
});

describe("inboxCounts", () => {
  it("counts by status + category", () => {
    const c = inboxCounts([
      n({ type: "deal", read_at: null }),
      n({ type: "deal", read_at: "2026-06-25T07:00:00Z" }),
      n({ type: "compliance", read_at: null }),
      n({ type: "training", read_at: null }),
      n({ type: "unknown_type", read_at: null }),
    ]);
    expect(c).toEqual({
      total: 5,
      unread: 4,
      transactions: 2,
      paperwork: 1,
      meetings: 0,
      system: 2, // training + unknown_type (system catches "other")
    });
  });
  it("empty → all zeros", () => {
    expect(inboxCounts([])).toEqual({
      total: 0,
      unread: 0,
      transactions: 0,
      paperwork: 0,
      meetings: 0,
      system: 0,
    });
  });
});

describe("timeAgo", () => {
  const now = new Date("2026-06-25T08:00:00Z");
  it("just now", () => {
    expect(timeAgo("2026-06-25T07:59:50Z", now)).toBe("just now");
  });
  it("minutes ago", () => {
    expect(timeAgo("2026-06-25T07:30:00Z", now)).toBe("30m ago");
  });
  it("hours ago", () => {
    expect(timeAgo("2026-06-25T03:00:00Z", now)).toBe("5h ago");
  });
  it("days ago", () => {
    expect(timeAgo("2026-06-23T08:00:00Z", now)).toBe("2d ago");
  });
  it("older → localized date string", () => {
    expect(timeAgo("2026-05-01T00:00:00Z", now)).toMatch(/(May|Apr)/);
  });
  it("invalid input → empty", () => {
    expect(timeAgo("not a date", now)).toBe("");
  });
});

describe("iconFor", () => {
  it("known types map to documented icons", () => {
    expect(iconFor("deal")).toBe("💼");
    expect(iconFor("commission")).toBe("💰");
    expect(iconFor("lead")).toBe("👤");
    expect(iconFor("compliance")).toBe("📋");
    expect(iconFor("training")).toBe("📚");
    expect(iconFor("chat")).toBe("💬");
    expect(iconFor("event")).toBe("📅");
    expect(iconFor("signature")).toBe("✍️");
    expect(iconFor("envelope")).toBe("📨");
    expect(iconFor("portal")).toBe("🪪");
  });
  it("unknown → 🔔 default", () => {
    expect(iconFor("unknown")).toBe("🔔");
  });
});

describe("linkTargetFor (HOTFIX.1 — real schema)", () => {
  const validUuid = "11111111-1111-4111-9111-111111111111";

  // ── related_type / related_id (polymorphic FK) ─────────────────
  it("related_type='transaction' + valid UUID → /workspace/<id>", () => {
    expect(linkTargetFor(n({ related_type: "transaction", related_id: validUuid }))).toBe(
      `/workspace/${validUuid}`
    );
  });
  it("related_type='deal' (alias) + valid UUID → /workspace/<id>", () => {
    expect(linkTargetFor(n({ related_type: "deal", related_id: validUuid }))).toBe(
      `/workspace/${validUuid}`
    );
  });
  it("related_type='Transaction' (case-insensitive) → /workspace/<id>", () => {
    expect(linkTargetFor(n({ related_type: "Transaction", related_id: validUuid }))).toBe(
      `/workspace/${validUuid}`
    );
  });
  it("related_type=transaction but non-UUID related_id → null (safety)", () => {
    expect(
      linkTargetFor(n({ related_type: "transaction", related_id: "not-a-uuid" }))
    ).toBeNull();
  });
  it("related_type=transaction but missing related_id → null", () => {
    expect(linkTargetFor(n({ related_type: "transaction", related_id: null }))).toBeNull();
  });
  it("unknown related_type → null even with valid UUID", () => {
    expect(linkTargetFor(n({ related_type: "lead", related_id: validUuid }))).toBeNull();
  });

  // ── action_url fallback (safe internal URLs only) ──────────────
  it("action_url to internal /workspace/<id> → returned as-is", () => {
    expect(
      linkTargetFor(n({ action_url: `/workspace/${validUuid}` }))
    ).toBe(`/workspace/${validUuid}`);
  });
  it("action_url to /home → returned as-is", () => {
    expect(linkTargetFor(n({ action_url: "/home" }))).toBe("/home");
  });
  it("action_url to /clients/<id> → returned as-is", () => {
    expect(linkTargetFor(n({ action_url: `/clients/${validUuid}` }))).toBe(
      `/clients/${validUuid}`
    );
  });
  it("action_url to /notifications?foo=bar → returned as-is", () => {
    expect(linkTargetFor(n({ action_url: "/notifications?foo=bar" }))).toBe(
      "/notifications?foo=bar"
    );
  });

  // ── unsafe action_url variants → null ───────────────────────────
  it("action_url to external https URL → null (no open redirect)", () => {
    expect(linkTargetFor(n({ action_url: "https://evil.com/path" }))).toBeNull();
  });
  it("action_url to http URL → null", () => {
    expect(linkTargetFor(n({ action_url: "http://evil.com/path" }))).toBeNull();
  });
  it("action_url protocol-relative '//evil.com' → null", () => {
    expect(linkTargetFor(n({ action_url: "//evil.com/path" }))).toBeNull();
  });
  it("action_url with mailto: → null", () => {
    expect(linkTargetFor(n({ action_url: "mailto:evil@example.com" }))).toBeNull();
  });
  it("action_url with javascript: → null", () => {
    expect(linkTargetFor(n({ action_url: "javascript:alert(1)" }))).toBeNull();
  });
  it("action_url with .. traversal → null", () => {
    expect(linkTargetFor(n({ action_url: "/workspace/../admin" }))).toBeNull();
  });
  it("action_url to a legacy / non-AP2 route → null", () => {
    expect(linkTargetFor(n({ action_url: "/closeiq" }))).toBeNull();
    expect(linkTargetFor(n({ action_url: "/commissions" }))).toBeNull();
  });
  it("action_url with leading whitespace → null", () => {
    expect(linkTargetFor(n({ action_url: " /home" }))).toBeNull();
  });
  it("missing both related_type and action_url → null", () => {
    expect(linkTargetFor(n({}))).toBeNull();
  });

  // ── precedence: related_type wins over action_url ──────────────
  it("related_type wins over action_url when both present", () => {
    expect(
      linkTargetFor(
        n({
          related_type: "transaction",
          related_id: validUuid,
          action_url: "/home",
        })
      )
    ).toBe(`/workspace/${validUuid}`);
  });
});

// ── HOTFIX.1's premise was RE-MEASURED on 2026-11-28 and is no longer true ──
//
// Both assertions below said `metadata` must never be selected, because the
// column "doesn't exist in prod". It does:
//
//   information_schema.columns  → public.notifications.metadata, jsonb
//   information_schema.column_privileges → `authenticated` holds SELECT on
//                                 all 16 columns, metadata included
//   27 live rows with related_type='form_instance'; every one written since
//   2026-10-28 carries metadata.transaction_id, UUID-shaped
//
// Measured against the production database, not inferred. Vault has been
// writing the column all along — its signature-lifecycle dedup ledger reads
// `.contains("metadata", ...)`, so if the column were absent that feature
// could never have worked.
//
// 🛑 THE BOUNDARY IS KEPT, AIMED AT WHAT IT WAS REALLY PROTECTING. Selecting a
// column that does not exist makes PostgREST 400 the WHOLE list, so the
// notifications page goes blank — one bad name costs every row. That risk is
// real and unchanged. So the guard now asserts the select and the row type
// agree, which is checkable here, instead of banning one column name by
// hearsay.
describe("HOTFIX.1 — boundary checks", () => {
  it("🔑 the select and NotificationRow agree — a column in one is in the other", async () => {
    const fs = await import("fs");
    const path = await import("path");
    const src = fs.readFileSync(
      path.join(process.cwd(), "src/portal/notifications/notifications-helpers.ts"),
      "utf-8"
    );
    const iface = src.match(/export interface NotificationRow \{([\s\S]*?)\n\}/)![1];
    const declared = new Set(
      [...iface.matchAll(/^\s{2}(\w+)\??:/gm)].map((m) => m[1])
    );

    const page = fs.readFileSync(
      path.join(process.cwd(), "app/(portal)/notifications/page.tsx"),
      "utf-8"
    );
    const cols = page.match(/select\s*=\s*\n?\s*["']([^"']+)["']/)![1].split(",");

    // Every selected column is a field the code knows about. A typo'd column
    // name 400s the entire list, so this is the assertion that matters.
    for (const c of cols) expect(declared.has(c.trim())).toBe(true);
    // And the fields the deep link depends on are actually selected.
    for (const c of ["action_url", "related_type", "related_id", "metadata"]) {
      expect(cols.map((x) => x.trim())).toContain(c);
    }
  });

  it("page's select names the columns the deep link needs", async () => {
    const fs = await import("fs");
    const path = await import("path");
    const src = fs.readFileSync(
      path.join(process.cwd(), "app/(portal)/notifications/page.tsx"),
      "utf-8"
    );
    // The page now reads via a lock-free Supabase REST call (getAccessToken +
    // timedFetch), so the column list lives in a `const select = "..."` used to
    // build `?select=`, not a `.select("...")` client call. Same intent.
    const selectMatch = src.match(/select\s*=\s*["']([^"']+)["']/);
    expect(selectMatch).not.toBeNull();
    const cols = selectMatch![1];
    expect(cols).toContain("metadata");
    // Must reference at least the columns we now depend on.
    expect(cols).toContain("action_url");
    expect(cols).toContain("related_type");
    expect(cols).toContain("related_id");
  });
});

describe("AP2.1F boundary lint — no realtime / no new APIs / no migrations / safe mutations only", () => {
  it("helper file has zero side effects (pure functions only)", async () => {
    const fs = await import("fs");
    const path = await import("path");
    const src = fs.readFileSync(
      path.join(process.cwd(), "src/portal/notifications/notifications-helpers.ts"),
      "utf-8"
    );
    expect(src.includes(".insert(")).toBe(false);
    expect(src.includes(".update(")).toBe(false);
    expect(src.includes(".upsert(")).toBe(false);
    expect(src.includes(".delete(")).toBe(false);
    expect(src.includes(".rpc(")).toBe(false);
    expect(src).not.toMatch(/method:\s*['"]POST['"]/);
    expect(src).not.toMatch(/\.channel\(|onPostgresChanges|subscribe\(/);
  });

  it("page marks read via a lock-free REST PATCH to notifications only — no new mutation surface", async () => {
    const fs = await import("fs");
    const path = await import("path");
    const src = fs.readFileSync(
      path.join(process.cwd(), "app/(portal)/notifications/page.tsx"),
      "utf-8"
    );
    // No realtime subscriptions.
    expect(src).not.toMatch(/\.channel\(|onPostgresChanges|supabase\.channel/);
    // No POST to /api/portal/* — the page writes the notifications table
    // directly via a lock-free Supabase REST call; that's the only write.
    expect(src).not.toMatch(/fetch\(\s*['"]\/api\/portal/);
    // Mark-read must hit ONLY the notifications table — no insert/upsert/
    // delete/rpc mutation surface. (The page's doc comment references the old
    // supabase.from() path it replaced, so we don't string-match on that.)
    expect(src.includes(".insert(")).toBe(false);
    expect(src.includes(".upsert(")).toBe(false);
    expect(src.includes(".delete(")).toBe(false);
    expect(src.includes(".rpc(")).toBe(false);
    // The permitted writes (mark single + mark all) are PATCHes that set
    // read_at on the notifications table via the Supabase REST endpoint.
    expect(src).toMatch(/method:\s*['"]PATCH['"]/);
    const patchWrites = src.match(/JSON\.stringify\(\s*\{\s*read_at/g) ?? [];
    expect(patchWrites.length).toBeGreaterThanOrEqual(1);
    expect(src).toMatch(/notifications\?[^`'"]*read_at=is\.null/);
    // No paperwork-engine imports.
    expect(src).not.toMatch(/from\s+['"][^'"]*paperwork[^'"]*['"]/);
    // No push / email / SMS / cron client imports.
    expect(src).not.toMatch(/from\s+['"][^'"]*(sendgrid|twilio|onesignal|firebase\/messaging)/i);
  });
});

// ============================================================================
// FOLLOWUP-NOTIFICATIONS-1 — a follow-up row must open something useful
// ============================================================================
describe('linkTargetFor — CRM follow-up rows', () => {
  const row = (over: Record<string, unknown> = {}) => ({
    id: 'n1', user_id: 'u1', title: 'New follow-up assigned', body: 'x',
    type: 'reminder', read_at: null, created_at: '2026-10-21T21:25:52Z',
    related_type: 'crm_followup',
    related_id: 'b45dbd65-21cb-411b-8e27-1e5021c4271f',
    action_url: '/client-intelligence/b80b3152-019a-4198-8e0c-e6cac97224a1',
    ...over,
  }) as any

  it('routes to the agent own list, not to a per-task route that does not exist', () => {
    expect(linkTargetFor(row())).toBe('/follow-ups')
  })

  it.each(['CRM_FOLLOWUP', 'Crm_Followup'])('is case-insensitive (%s)', (t) => {
    expect(linkTargetFor(row({ related_type: t }))).toBe('/follow-ups')
  })

  it('🔒 ignores Vault own action_url, which is a VAULT route', () => {
    // `/client-intelligence/...` means nothing in the Portal. Following it
    // would 404, and trusting producer URLs is the open-redirect hole the
    // whitelist exists to close.
    expect(linkTargetFor(row())).not.toContain('client-intelligence')
  })

  it('still links when related_id is absent — the list does not need it', () => {
    expect(linkTargetFor(row({ related_id: null }))).toBe('/follow-ups')
  })

  it('a follow-up action_url pointing at /follow-ups is now whitelisted', () => {
    expect(linkTargetFor(row({ related_type: null, action_url: '/follow-ups?bucket=overdue' })))
      .toBe('/follow-ups?bucket=overdue')
  })

  it('🔒 an external action_url is still refused', () => {
    expect(linkTargetFor(row({ related_type: null, action_url: 'https://evil.example/x' })))
      .toBeNull()
    expect(linkTargetFor(row({ related_type: null, action_url: '//evil.example' }))).toBeNull()
  })
})

// ============================================================================
// AGENT-SIGN-NOTIFY-1 · a contract signature notice must be CLICKABLE
// ============================================================================
// Vault PR #2198 widened the signature-lifecycle notifier from ERL-14 plus the
// broker-only acquisition line to every contract type, with the assigned agent
// as the primary audience. Those rows carry `related_type: 'form_instance'` and
// an `action_url` of `/paperwork/review?contract=<id>` — a VAULT broker route.
//
// 🛑 SO THEY RENDERED WITH NO LINK AT ALL: `form_instance` matched no branch,
// `isSafeInternalUrl` correctly refused the Vault route, and `linkTargetFor`
// returned null. An agent got a bell saying their listing agreement was signed
// and no way to reach it.
// ============================================================================

describe("[FIL] a contract signature notice links to the transaction", () => {
  const TXN = "3fbb0fac-796f-4e93-ba87-e399b55a3abf";
  const FI = "35ffc269-4240-400f-9a94-efdde2063094";

  const row = (over: Record<string, unknown> = {}) =>
    ({
      id: "n-1",
      user_id: "u-1",
      title: "Fully executed",
      body: "The listing agreement at 12 Palm Ct is fully executed.",
      type: "admin_alert",
      read_at: null,
      created_at: "2026-11-28T12:00:00Z",
      // The Vault broker route, verbatim.
      action_url: `/paperwork/review?contract=${FI}`,
      related_type: "form_instance",
      related_id: FI,
      metadata: { transaction_id: TXN, erl_event: "erl_document_executed" },
      ...over,
    }) as Parameters<typeof linkTargetFor>[0];

  it("[FIL-1] 🔑 it links to the transaction workspace", () => {
    expect(linkTargetFor(row())).toBe(`/workspace/${TXN}`);
  });

  it("[FIL-2] 🛑 NOT to the form instance, which has no route here", () => {
    expect(linkTargetFor(row())).not.toContain(FI);
  });

  it("[FIL-3] 🛑 and NOT to Vault's broker review queue", () => {
    // The producer's URL is never trusted — one row, two apps, two route
    // spaces. `/paperwork/review` would 404 here even if it were followed.
    expect(linkTargetFor(row())).not.toContain("/paperwork/review");
  });

  it("[FIL-4] every new lifecycle event links the same way", () => {
    for (const e of [
      "erl_recipient_signed",
      "erl_signing_completed",
      "erl_document_executed",
      "erl_delivery_failed",
      "erl_signing_declined",
      "erl_signing_voided",
    ]) {
      // jest's expect() takes no message argument — a second arg throws
      // rather than annotating, which is how FIL-4/5/6 first "failed".
      expect({ e, to: linkTargetFor(row({ metadata: { transaction_id: TXN, erl_event: e } })) })
        .toEqual({ e, to: `/workspace/${TXN}` });
    }
  });

  it("[FIL-5] 🛑 a missing or junk transaction id links NOWHERE, not somewhere invented", () => {
    for (const m of [
      undefined,
      null,
      {},
      { transaction_id: null },
      { transaction_id: "" },
      { transaction_id: "not-a-uuid" },
      { transaction_id: 42 },
    ]) {
      expect({ m, to: linkTargetFor(row({ metadata: m })) }).toEqual({ m, to: null });
    }
  });

  it("[FIL-6] 🛑 metadata cannot be used to inject a redirect", () => {
    // The branch builds the path itself from a UUID-matched id, so a hostile
    // metadata value cannot become the destination.
    for (const bad of [
      "//evil.com",
      "https://evil.com",
      "../../admin",
      "/workspace/x?next=https://evil.com",
    ]) {
      expect({ bad, to: linkTargetFor(row({ metadata: { transaction_id: bad } })) })
        .toEqual({ bad, to: null });
    }
  });

  it("[FIL-7] a transaction-typed row is unaffected", () => {
    // The pre-existing branch still wins and still reads related_id.
    expect(
      linkTargetFor(row({ related_type: "transaction", related_id: TXN })),
    ).toBe(`/workspace/${TXN}`);
  });
});

describe("required-training notices link to My Training", () => {
  const link = (action_url: string) =>
    linkTargetFor({ id: "n1", title: "Required training", type: "certification_assigned", action_url, related_type: null, related_id: null } as never);
  it("follows /training but not a look-alike or an external address", () => {
    expect(link("/training")).toBe("/training");
    expect(link("/trainingx")).toBeNull();
    expect(link("https://evil.example/training")).toBeNull();
  });
});
