/**
 * Request limits applied when `DEMO_MODE=true`. They only ever lower the
 * configured values, never raise them. Numbers are per address per minute.
 */
export const DEMO_LIMITS = {
  /** Anonymous requests and sign-in routes. */
  max: 60,
  /** Requests of a signed-in session (a few visitors may share one address). */
  sessionMax: 600,
} as const

export function effectiveLimits(
  limits: { max: number; sessionMax: number },
  demoMode: boolean,
): { max: number; sessionMax: number } {
  if (!demoMode) return limits
  return {
    max: Math.min(limits.max, DEMO_LIMITS.max),
    sessionMax: Math.min(limits.sessionMax, DEMO_LIMITS.sessionMax),
  }
}
