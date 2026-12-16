import { createHash } from 'node:crypto'
import { getRedis } from '@/lib/ratelimit'

// The login service does not use up a token atomically: five submissions at the
// same instant were answered with four successes (measured 2026-12-15). So each
// submission first claims the token here, in one atomic step, and only the
// holder of the claim may go on. Only a fingerprint of the token is stored.
export const CLAIM_SECONDS = 60 // longer than the route may run, so a crashed request frees the link
const USED_SECONDS = 24 * 3600

const keyOf = (token: string) => `hf:setup-claim:${createHash('sha256').update(token).digest('hex')}`

/** `busy`: another submission is being handled. `unavailable`: cannot tell, so do not go on. */
export async function claimSetupToken(token: string): Promise<'claimed' | 'busy' | 'used' | 'unavailable'> {
  const redis = getRedis()
  if (!redis) return process.env.NODE_ENV === 'production' ? 'unavailable' : 'claimed'
  try {
    if (await redis.set(keyOf(token), 'busy', { nx: true, ex: CLAIM_SECONDS })) return 'claimed'
    return (await redis.get(keyOf(token))) === 'used' ? 'used' : 'busy'
  } catch {
    console.error('[security:setup-password] claim store unavailable')
    return 'unavailable'
  }
}

/** After the login service accepted the token (`used`), or to let the agent try again (`free`). */
export async function settleSetupToken(token: string, outcome: 'used' | 'free'): Promise<void> {
  const redis = getRedis()
  if (!redis) return
  try {
    if (outcome === 'used') await redis.set(keyOf(token), 'used', { ex: USED_SECONDS })
    else await redis.del(keyOf(token))
  } catch {
    // The claim expires by itself within a minute, and an accepted token is dead at the login service.
    console.error('[security:setup-password] claim not settled')
  }
}
