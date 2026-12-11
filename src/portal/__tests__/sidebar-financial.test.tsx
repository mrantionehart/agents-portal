/**
 * @jest-environment jsdom
 */
// ============================================================================
// FIN-CENTER-1 — the Financial / Commissions / CloseIQ entry points render
// ============================================================================
// The entry point is the AP2 sidebar (desktop and mobile drawer share it).
// Each item must render as a link to its route with a resolved icon, for an
// agent AND for a broker-tier role (none of them is broker-gated), and the
// Financial item lights up on /financial.
// ============================================================================

import React from "react";
import { render, screen } from "@testing-library/react";

let pathname = "/home";
jest.mock("next/navigation", () => ({
  usePathname: () => pathname,
}));

import Sidebar from "../Sidebar";

const ENTRIES: Array<[RegExp, string]> = [
  [/^financial$/i, "/financial"],
  [/^commissions$/i, "/commissions"],
  [/^closeiq$/i, "/closeiq"],
];

describe("Sidebar — FIN-CENTER-1 entries", () => {
  it.each(["agent", "broker", null])("role %s sees Financial, Commissions and CloseIQ links with icons", (role) => {
    render(<Sidebar role={role} />);
    for (const [name, href] of ENTRIES) {
      const link = screen.getByRole("link", { name });
      expect(link).toHaveAttribute("href", href);
      expect(link.querySelector("svg")).toBeTruthy();
    }
  });

  it("the three sit together between Library and Settings", () => {
    render(<Sidebar role="agent" />);
    const labels = screen.getAllByRole("link").map((a) => (a.textContent || "").trim()).filter(Boolean);
    const lib = labels.indexOf("Library");
    expect(labels.slice(lib, lib + 5)).toEqual(["Library", "Financial", "Commissions", "CloseIQ", "Settings"]);
  });

  it("Financial is the active item on /financial", () => {
    pathname = "/financial";
    render(<Sidebar role="agent" />);
    const active = screen.getByRole("link", { name: /^financial$/i });
    expect(active).toHaveAttribute("aria-current", "page");
    pathname = "/home";
  });
});
