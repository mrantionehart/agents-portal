// ============================================================================
// AGENT-CE-1 · /settings/continuing-education
// ============================================================================
// Reached from the Settings hub's "Continuing Education" card (agents only).
// The (portal) layout redirects a signed-out visitor to /login; Vault refuses
// a non-agent token with 403 on every CE call.
// ============================================================================
'use client'

import ContinuingEducation from '@/src/portal/ce/ContinuingEducation'

export default function ContinuingEducationPage() {
  return <ContinuingEducation />
}
