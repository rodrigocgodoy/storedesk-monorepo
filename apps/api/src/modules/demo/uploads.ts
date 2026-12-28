import { DomainError } from '@/utils/domain-error.js'
import { isDemoMode } from './guard.js'

/** Demo uploads: images only (the storage module already checks), small, few. */
export const DEMO_UPLOAD_MAX_BYTES = 2 * 1024 * 1024
export const DEMO_UPLOADS_PER_DAY = 20

/**
 * Size limit of one upload: the configured one, lowered to 2 MB in demo mode.
 */
export function effectiveUploadMaxBytes(configured: number): number {
  return isDemoMode() ? Math.min(configured, DEMO_UPLOAD_MAX_BYTES) : configured
}

/** Uploads asked per address, per UTC day. In memory: the demo runs one API. */
const counters = new Map<string, number>()
let counterDay = ''

function dayOf(now: number): string {
  return new Date(now).toISOString().slice(0, 10)
}

/** Forgets every counter (the daily reset, and tests). */
export function resetDemoUploadCounters(): void {
  counters.clear()
  counterDay = ''
}

/**
 * Demo mode only: counts one upload for this address and refuses with 429
 * `demo_upload_limit` after `DEMO_UPLOADS_PER_DAY`. No-op outside demo mode.
 */
export function countDemoUpload(address: string, now = Date.now()): void {
  if (!isDemoMode()) return
  const day = dayOf(now)
  if (day !== counterDay) {
    counters.clear()
    counterDay = day
  }
  const used = counters.get(address) ?? 0
  if (used >= DEMO_UPLOADS_PER_DAY) {
    throw new DomainError(429, 'demo:uploadLimit', {
      code: 'demo_upload_limit',
      limit: DEMO_UPLOADS_PER_DAY,
    })
  }
  counters.set(address, used + 1)
}
