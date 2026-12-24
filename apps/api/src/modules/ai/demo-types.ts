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
}

export const demoCacheKey = (id: string, locale: string) => `${id}:${locale}`
