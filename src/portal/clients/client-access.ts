// ============================================================================
// Who may see a client_profiles row, and which rows belong on a working list
// ============================================================================
// The database enforces this for a signed-in caller (policies cp_agent_select_tenant and
// cp_broker_tenant_all). These are the SAME rules in code, so a route that reads with another
// client, or a policy that ever fails open, still shows an agent only their own clients.
//
//   • assigned to the caller, or
//   • claimed by the caller AND not since assigned to anyone else, or
//   • offered in the dispo feed.
//
// Contacts that came only from older lead lists (source = historical_lead_list) are broker-only
// until someone is assigned. They stay out of every working list; a broker's search finds them.
// ============================================================================

export const HISTORICAL_SOURCE = "historical_lead_list";

export interface ClientOwnership {
  assigned_agent_id: string | null;
  claimed_by: string | null;
  visibility: string | null;
  status: string | null;
}

export const isBrokerTier = (role: string | null | undefined): boolean =>
  role === "broker" || role === "admin" || role === "office_manager";

/** A claim stops counting once the client is assigned to someone else. */
export function ownsClient(p: ClientOwnership, callerId: string): boolean {
  if (!callerId) return false;
  if (p.assigned_agent_id === callerId) return true;
  return !p.assigned_agent_id && p.claimed_by === callerId && p.visibility === "assigned_agent" && p.status === "claimed";
}

export function agentCanSeeClient(p: ClientOwnership, callerId: string): boolean {
  return ownsClient(p, callerId) || (p.visibility === "dispo_feed" && p.status === "dispo");
}

/** PostgREST `or` filters for the same rules. callerId comes from the verified session only. */
export const ownedClientsOr = (callerId: string): string =>
  `assigned_agent_id.eq.${callerId},and(assigned_agent_id.is.null,claimed_by.eq.${callerId},visibility.eq.assigned_agent,status.eq.claimed)`;

export const agentVisibleClientsOr = (callerId: string): string =>
  `${ownedClientsOr(callerId)},and(visibility.eq.dispo_feed,status.eq.dispo)`;

/** Broker lists: everyone except historical contacts nobody has been assigned. */
export const WORKING_CLIENTS_OR = `source.is.null,source.neq.${HISTORICAL_SOURCE},assigned_agent_id.not.is.null`;
