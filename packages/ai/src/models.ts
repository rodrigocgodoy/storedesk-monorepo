/**
 * Model ids and the price table. Prices are US$ per million tokens, checked in
 * the official pricing page on 2026-12-24. Cost is always an ESTIMATE computed
 * from the `usage` the API returns; the real bill is the Anthropic console.
 */

export type AiFeature = 'chat' | 'extraction' | 'summary' | 'restock'

export const DEFAULT_MODEL = 'claude-haiku-5-5'

type Rate = {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
}

type ModelPrice = {
  /** Rate for prompts up to `longPromptAbove` tokens (or all, if no tier). */
  base: Rate
  longPromptAbove?: number
  long?: Rate
}

export const PRICES: Record<string, ModelPrice> = {
  'claude-opus-5-6': {
    base: { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  },
  'claude-sonnet-5-6': {
    base: { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  },
  'claude-haiku-5-5': {
    base: { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
    longPromptAbove: 100_000,
    long: { input: 0.5, output: 2.5, cacheRead: 0.05, cacheWrite: 0.625 },
  },
}

export type AiUsage = {
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
}

export const emptyUsage = (): AiUsage => ({
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
})

export const addUsage = (a: AiUsage, b: AiUsage): AiUsage => ({
  inputTokens: a.inputTokens + b.inputTokens,
  outputTokens: a.outputTokens + b.outputTokens,
  cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
  cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
})

export const isKnownModel = (model: string): boolean => model in PRICES

const priciest = PRICES['claude-opus-5-6'] as ModelPrice

const rateFor = (model: string, promptTokens: number): Rate => {
  // Unknown model: price it like the most expensive one (never under-count).
  const price = PRICES[model] ?? priciest
  if (
    price.long &&
    price.longPromptAbove &&
    promptTokens > price.longPromptAbove
  )
    return price.long
  return price.base
}

/**
 * Cost in micro-US$ (1 US$ = 1_000_000). `tokens x US$/MTok` is already
 * micro-US$, so no division is needed. Rounded UP so spend is never under-counted.
 */
export const costMicroUsd = (model: string, usage: AiUsage): number => {
  const promptTokens =
    usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens
  const r = rateFor(model, promptTokens)
  return Math.ceil(
    usage.inputTokens * r.input +
      usage.outputTokens * r.output +
      usage.cacheReadTokens * r.cacheRead +
      usage.cacheWriteTokens * r.cacheWrite,
  )
}

/** Worst-case cost of one call, used to reserve budget BEFORE calling. */
export const maxCostMicroUsd = (
  model: string,
  maxInputTokens: number,
  maxOutputTokens: number,
): number =>
  costMicroUsd(model, {
    inputTokens: maxInputTokens,
    outputTokens: maxOutputTokens,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  })

export const usdToMicro = (usd: number): number => Math.round(usd * 1_000_000)
