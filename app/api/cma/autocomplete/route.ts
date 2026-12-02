// GET /api/cma/autocomplete?q=13724+SW+92nd
// Returns matching property addresses from Rentcast for autocomplete

import { NextRequest, NextResponse } from "next/server";
import { clientIp, requireRateLimit } from "@/lib/security";
import { requireAuth } from "@/lib/security/withAuth";
import { guardedRentcastFetch } from "@/lib/rentcast-quota";

// RENTCAST-QUOTA-1 stabilization: this endpoint spends the SHARED RentCast allowance
// (one key, 50 requests per period across Vault and the Agent Portal), so it now
// requires a signed-in session (cookie or Bearer, via withAuth). The CMA form calls
// it from the signed-in browser; anonymous traffic gets 401 and never reaches RentCast.

const RENTCAST_KEY = process.env.RENTCAST_API_KEY || "";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (auth.response) return auth.response;
  try {
    const q = new URL(req.url).searchParams.get("q")?.trim() || "";
    if (q.length < 5) {
      // Cheap early return — no Rentcast quota burnt — so do NOT
      // consume rate-limit slots on UI-pre-filtered short queries.
      return NextResponse.json([]);
    }

    if (!RENTCAST_KEY) {
      console.warn("[CMA Autocomplete] No RENTCAST_API_KEY configured");
      return NextResponse.json([]);
    }

    // ---- Rate limit: per-IP minute + day (Sprint 5C: L2; refactored Sprint 5D) ----
    // Protects paid Rentcast quota from automated abuse. Runs AFTER
    // the cheap q<5 short-circuit (which never hits Rentcast) and
    // BEFORE the Rentcast fetch (which does). Two sliding-window
    // buckets so short bursts AND sustained low-rate scraping are
    // both caught. Generic 429 — do not leak quota internals.
    const ip = clientIp(req.headers);
    const minuteLimit = await requireRateLimit(
      { name: "cma-autocomplete-ip", identifier: ip, limit: 30, window: "1 m" },
      req
    );
    if (minuteLimit.response) return minuteLimit.response;

    const dayLimit = await requireRateLimit(
      { name: "cma-autocomplete-day-ip", identifier: ip, limit: 300, window: "1 d" },
      req
    );
    if (dayLimit.response) return dayLimit.response;
    // -----------------------------------------------------------------------------

    const params = new URLSearchParams();
    params.set("address", q);
    params.set("limit", "8");

    // RENTCAST-QUOTA-1: refused (nothing sent) when the shared allowance is used or the period is unverified.
    const res = await guardedRentcastFetch("autocomplete", `https://api.rentcast.io/v1/properties?${params.toString()}`, {
      headers: { "X-Api-Key": RENTCAST_KEY },
    });
    if (res === null) return NextResponse.json([]);

    if (!res.ok) {
      console.warn("[CMA Autocomplete] Rentcast returned", res.status);
      return NextResponse.json([]);
    }

    let data: any;
    try {
      const text = await res.text();
      if (!text || text.trim().startsWith("<!")) return NextResponse.json([]);
      data = JSON.parse(text);
    } catch {
      return NextResponse.json([]);
    }

    if (!Array.isArray(data)) {
      return NextResponse.json([]);
    }

    const suggestions = data.map((p: any) => ({
      address: p.formattedAddress || `${p.addressLine1}, ${p.city}, ${p.state} ${p.zipCode}`,
      street: p.addressLine1 || "",
      city: p.city || "",
      state: p.state || "",
      zip: p.zipCode || "",
      beds: p.bedrooms || 0,
      baths: p.bathrooms || 0,
      sqft: p.squareFootage || 0,
      yearBuilt: p.yearBuilt || 0,
      propertyType: p.propertyType || "",
    }));

    return NextResponse.json(suggestions);
  } catch (err: any) {
    console.error("Autocomplete error:", err.message);
    return NextResponse.json([]);
  }
}
