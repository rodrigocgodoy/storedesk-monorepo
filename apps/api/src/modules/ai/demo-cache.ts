/**
 * Cached answers of the public demo (zero cost per visit).
 *
 * The answers live in `demo-cache.json`, a file committed to the repository and
 * written ONLY by `pnpm --filter @repo/api ai:fill-demo-cache`, which runs each
 * suggested question once with a real model key. Until then the file is empty
 * on purpose: nothing in it is written by hand, so no answer can be invented.
 *
 * The cache is never in the database, so the daily reset (which truncates every
 * table) cannot clear it. Whether an answer is still TRUE after a reseed is a
 * separate question: see `DEMO_QUESTION_FACTS` and `cachedAnswerFor`.
 *
 * Keys are `<questionId>:<locale>`.
 */
import raw from './demo-cache.json' with { type: 'json' }
import {
  DEMO_QUESTION_FACTS,
  type DEMO_QUESTION_IDS,
  type DemoCachedAnswer,
  demoCacheKey,
} from './demo-types.js'

const STATUSES = new Set([
  'answered',
  'no_data',
  'out_of_scope',
  'needs_clarification',
])

/** Keeps only well-formed entries: a hand-damaged file must not break boot. */
export function parseDemoCache(
  value: unknown,
): Record<string, DemoCachedAnswer> {
  const answers = (value as { answers?: unknown } | null)?.answers
  const out: Record<string, DemoCachedAnswer> = {}
  if (!answers || typeof answers !== 'object') return out
  for (const [key, entry] of Object.entries(answers)) {
    const e = entry as Partial<DemoCachedAnswer> | null
    if (
      e &&
      typeof e.answer === 'string' &&
      typeof e.status === 'string' &&
      STATUSES.has(e.status) &&
      typeof e.asOf === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(e.asOf)
    )
      out[key] = {
        status: e.status,
        answer: e.answer,
        chart: e.chart ?? null,
        asOf: e.asOf,
      }
  }
  return out
}

/** Mutable on purpose: tests put an answer in without a model run. */
export const DEMO_CACHE: Record<string, DemoCachedAnswer> = parseDemoCache(raw)

/**
 * The cached answer when it is still true on `today` (store-local date), else
 * undefined: `stable` questions are always served, `daily` ones only on the
 * date their data was read.
 */
export function cachedAnswerFor(
  id: (typeof DEMO_QUESTION_IDS)[number],
  locale: string,
  today: string,
): DemoCachedAnswer | undefined {
  const entry = DEMO_CACHE[demoCacheKey(id, locale)]
  if (!entry) return undefined
  if (DEMO_QUESTION_FACTS[id] === 'stable') return entry
  return entry.asOf === today ? entry : undefined
}
