// ---------------------------------------------------------------------------
// POST /api/licenses/check
//
// RETIRED 2026-12-01 (LICENSE-CHECK-RETIRE-1): after the unchanged auth and
// tenant gates it reports the in-scope agent count and does NOTHING else —
// no license_status write, no license_notifications, no in-app notification,
// no push, no email. Licence status is Vault's registry verification.
//
// Auth: Supabase session cookie (portal) OR Bearer token (EASE).
// Body: { agent_id?: string }  — omit to scan all agents.
// ---------------------------------------------------------------------------
import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, adminClient } from '@/lib/security'

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// FINSEC closeout — who the caller may see. This route reads `profiles` with
// the service role, so RLS is NOT a boundary and every predicate is the
// route's own. Before: GET had no role check at all (its "Verify caller is
// broker/admin" read was never used) and returned every agent's license data
// in every tenant; POST let any signed-in user scan, notify and list every
// agent in every tenant.
//   • broker/admin: own tenant only; no tenant → 403.
//   • every other role: their own profile only (POST); GET is broker-only.
async function callerScope(
  admin: ReturnType<typeof getAdminClient>,
  userId: string
): Promise<{ isBroker: boolean; tenantId: string | null } | null> {
  const { data } = await admin.from('profiles').select('role, tenant_id').eq('id', userId).single();
  if (!data) return null;
  return {
    isBroker: data.role === 'broker' || data.role === 'admin',
    tenantId: (data.tenant_id as string | null) ?? null,
  };
}

function getAdminClient(userId?: string) {
  return adminClient('license-check-system-scan', { userId, context: 'POST /api/licenses/check' });
}


// ---------------------------------------------------------------------------
// Alert thresholds (days before expiration)
// ---------------------------------------------------------------------------
const LICENSE_THRESHOLDS = [60, 30, 7] as const;
const CE_THRESHOLDS = [60, 30, 7] as const;


// ---------------------------------------------------------------------------
// POST handler
// ---------------------------------------------------------------------------
export async function POST(request: NextRequest) {
  try {
    // FINSEC closeout — shared gate: 401 no session, 403 inactive/suspended/deleted.
    const auth = await requireAuth(request)
    if (auth.response) return auth.response
    const caller = { userId: auth.user.id }

    const body = await request.json().catch(() => ({}));
    const { agent_id } = body as { agent_id?: string };

    const admin = getAdminClient(caller.userId);
    const scope = await callerScope(admin, caller.userId);
    if (!scope || (scope.isBroker && !scope.tenantId)) {
      return NextResponse.json({ error: 'forbidden' }, { status: 403 });
    }
    if (!scope.isBroker && agent_id && agent_id !== caller.userId) {
      return NextResponse.json({ error: 'forbidden' }, { status: 403 });
    }

    // ------------------------------------------------------------------
    // 1. Fetch agent profiles with license data
    // ------------------------------------------------------------------
    let query = admin
      .from('profiles')
      .select('id, full_name, email, license_number, license_state, license_expiration_date, license_status, ce_hours_required, ce_hours_completed, ce_renewal_date, role')
      .in('role', ['agent', 'admin']);

    if (scope.isBroker) {
      query = query.eq('tenant_id', scope.tenantId as string);
      if (agent_id) query = query.eq('id', agent_id);
    } else {
      query = query.eq('id', caller.userId);
    }

    const { data: agents, error: agentErr } = await query;

    if (agentErr) {
      console.error('[licenses/check] Error fetching agents:', agentErr);
      return NextResponse.json(
        { error: 'Failed to fetch agent profiles', detail: agentErr.message },
        { status: 500 }
      );
    }

    // LICENSE-CHECK-RETIRE-1 (Broker of Record authorization 2026-12-01).
    // This scan used to REWRITE profiles.license_status from expiry dates
    // (overwriting the registry-verified `verified_active` with `active` /
    // `expiring_soon` / `expired`), insert license_notifications, create
    // in-app notifications, send Expo pushes and SendGrid emails. Licence
    // status is owned by Vault's daily state-registry verification; expiry
    // and CE reminders are Vault's LICENSE-NOTICES-1 (observe-only; live
    // delivery is not authorized). The scan is RETIRED: auth and the tenant
    // gates above are unchanged, the in-scope agent count is reported
    // (read-only), and NOTHING is written, notified, pushed or emailed.
    return NextResponse.json({
      retired: true,
      scanned: (agents ?? []).length,
      alerts_created: 0,
      message:
        'License scanning is retired. Licence status comes from the daily state-registry verification in Vault; reminders are prepared by the Broker of Record\'s License compliance view.',
    });
  } catch (err) {
    console.error('[licenses/check] Unhandled error:', err);
    return NextResponse.json(
      { error: 'internal server error' },
      { status: 500 }
    );
  }
}

// ---------------------------------------------------------------------------
// GET /api/licenses/check
// Returns license status overview for all agents (broker view)
// ---------------------------------------------------------------------------
export async function GET(request: NextRequest) {
  try {
    // FINSEC closeout — shared gate: 401 no session, 403 inactive/suspended/deleted.
    const auth = await requireAuth(request)
    if (auth.response) return auth.response
    const caller = { userId: auth.user.id }

    const admin = getAdminClient(caller.userId);

    // Verify caller is broker/admin (this check was read but never applied).
    const scope = await callerScope(admin, caller.userId);
    if (!scope || !scope.isBroker || !scope.tenantId) {
      return NextResponse.json({ error: 'forbidden' }, { status: 403 });
    }

    const { data: agents, error } = await admin
      .from('profiles')
      .select('id, full_name, email, license_number, license_state, license_expiration_date, license_status, ce_hours_required, ce_hours_completed, ce_renewal_date, role')
      .eq('tenant_id', scope.tenantId)
      .in('role', ['agent', 'admin'])
      .order('license_expiration_date', { ascending: true, nullsFirst: false });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const now = new Date();
    const summary = {
      total: agents?.length || 0,
      active: 0,
      expiring_soon: 0,
      expired: 0,
      unknown: 0,
      ce_incomplete: 0,
    };

    const enriched = (agents || []).map((agent: any) => {
      let days_until_expiration = null;
      let ce_completion_pct = 0;

      if (agent.license_expiration_date) {
        const expDate = new Date(agent.license_expiration_date);
        days_until_expiration = Math.ceil(
          (expDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)
        );
      }

      if (agent.ce_hours_required > 0) {
        ce_completion_pct = Math.round(
          ((agent.ce_hours_completed || 0) / agent.ce_hours_required) * 100
        );
      } else {
        ce_completion_pct = 100;
      }

      // Tally
      if (days_until_expiration !== null && days_until_expiration < 0) {
        summary.expired++;
      } else if (days_until_expiration !== null && days_until_expiration <= 60) {
        summary.expiring_soon++;
      } else if (days_until_expiration !== null) {
        summary.active++;
      } else {
        summary.unknown++;
      }

      if (ce_completion_pct < 100 && agent.ce_renewal_date) {
        summary.ce_incomplete++;
      }

      return {
        ...agent,
        days_until_expiration,
        ce_completion_pct,
      };
    });

    return NextResponse.json({ summary, agents: enriched });
  } catch (err) {
    console.error('[licenses/check] GET error:', err);
    return NextResponse.json({ error: 'internal server error' }, { status: 500 });
  }
}
