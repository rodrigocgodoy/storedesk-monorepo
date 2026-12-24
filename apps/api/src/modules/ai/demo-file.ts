import type { DemoCachedAnswer } from './demo-types.js'

/** The text of `demo-cache.json` for a filled cache (stable key order). */
export const demoCacheFile = (
  cache: Record<string, DemoCachedAnswer>,
): string => {
  const answers = Object.fromEntries(
    Object.entries(cache).sort(([a], [b]) => a.localeCompare(b)),
  )
  return `${JSON.stringify({ answers }, null, 2)}\n`
}
