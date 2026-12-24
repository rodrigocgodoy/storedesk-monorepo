import type { ChatAnswer } from '@repo/ai'

/** The suggested questions of the public demo (texts live in `ai.demo.q.*`). */
export const DEMO_QUESTION_IDS = [
  'today',
  'week',
  'topProducts',
  'lowStock',
  'payments',
  'profit',
] as const

export type DemoQuestionId = (typeof DEMO_QUESTION_IDS)[number]

export type DemoChart = {
  type: 'bar' | 'line' | 'pie'
  xField: string
  yField: string
  data: Record<string, string | number>[]
}

export type DemoCachedAnswer = {
  status: ChatAnswer['status']
  answer: string
  chart: DemoChart | null
  /** Store-local date (YYYY-MM-DD) of the data the answer was written from. */
  asOf: string
}

/**
 * How long a cached answer stays true after a reseed.
 *
 * - `stable`: the facts do not depend on today's date. The demo catalog and
 *   its stock balances are the same at every reseed (each seeded sale is
 *   preceded by an adjustment that brings the goods in), so "what is running
 *   low" keeps the same answer.
 * - `daily`: the question is about a period that ends today ("today", "last 7
 *   days", "this month", "this week"). The seeded sales are keyed by calendar
 *   date, so a reseed on the SAME date gives the same numbers, but on another
 *   date the window moved. Such an answer is served only on its `asOf` date.
 */
export const DEMO_QUESTION_FACTS: Record<DemoQuestionId, 'stable' | 'daily'> = {
  today: 'daily',
  week: 'daily',
  topProducts: 'daily',
  lowStock: 'stable',
  payments: 'daily',
  profit: 'daily',
}

export const demoCacheKey = (id: string, locale: string) => `${id}:${locale}`
