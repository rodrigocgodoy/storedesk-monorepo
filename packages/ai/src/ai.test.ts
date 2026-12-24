import { describe, expect, it } from 'vitest'
import { toApiSchema } from './client.js'
import {
  FakeAiClient,
  fakeJson,
  fakeText,
  fakeToolUse,
  fakeUsage,
} from './fake.js'
import {
  addUsage,
  costMicroUsd,
  emptyUsage,
  maxCostMicroUsd,
  usdToMicro,
} from './models.js'
import { MAX_TOOL_ROUNDS, runChat, type ToolRunner } from './run-chat.js'

const answer = {
  status: 'answered',
  answer: 'You sold 3 items.',
  chart: null,
}

const base = (
  client: FakeAiClient,
  runTool = async () => ({ content: '{}', isError: false }),
) => ({
  client,
  model: 'claude-haiku-5-5',
  maxTokens: 1000,
  question: 'How much did I sell today?',
  locale: 'en',
  today: '2026-12-24',
  runTool,
})

describe('cost math', () => {
  it('prices Haiku per million tokens, rounded up', () => {
    // 100K input x $0.10/MTok + 100K output x $0.50/MTok = $0.06
    expect(
      costMicroUsd('claude-haiku-5-5', {
        inputTokens: 100_000,
        outputTokens: 100_000,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      }),
    ).toBe(60_000)
    expect(
      costMicroUsd('claude-haiku-5-5', { ...emptyUsage(), inputTokens: 1 }),
    ).toBe(1)
  })

  it('uses the long-prompt tier above 100K tokens', () => {
    const usage = { ...emptyUsage(), inputTokens: 200_000 }
    expect(costMicroUsd('claude-haiku-5-5', usage)).toBe(100_000)
  })

  it('never under-counts an unknown model', () => {
    const usage = { ...emptyUsage(), inputTokens: 1000, outputTokens: 1000 }
    expect(costMicroUsd('mystery', usage)).toBeGreaterThanOrEqual(
      costMicroUsd('claude-sonnet-5-6', usage),
    )
  })

  it('estimates the worst case and converts dollars', () => {
    expect(maxCostMicroUsd('claude-haiku-5-5', 10_000, 1000)).toBe(1500)
    expect(usdToMicro(2)).toBe(2_000_000)
    expect(addUsage(fakeUsage(), fakeUsage()).inputTokens).toBe(2000)
  })
})

describe('toApiSchema', () => {
  it('drops keywords the structured output does not accept', () => {
    const out = toApiSchema({
      type: 'object',
      $schema: 'x',
      properties: { a: { type: 'string', minLength: 1, maxLength: 5 } },
    })
    expect(JSON.stringify(out)).not.toMatch(/minLength|maxLength|\$schema/)
    expect(JSON.stringify(out)).toContain('"type":"string"')
  })
})

describe('FakeAiClient', () => {
  it('fails loudly when it runs out of steps and records requests', async () => {
    const client = new FakeAiClient([fakeText('hi')])
    const req = { model: 'm', maxTokens: 1, system: 's', messages: [] }
    await client.createMessage(req)
    expect(client.calls).toHaveLength(1)
    await expect(client.createMessage(req)).rejects.toThrow(/no scripted/)
  })
})

describe('runChat', () => {
  it('returns the validated answer', async () => {
    const r = await runChat(base(new FakeAiClient([fakeJson(answer)])))
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.answer.answer).toBe('You sold 3 items.')
      expect(r.rounds).toBe(1)
    }
  })

  it('runs the tool loop and sums usage', async () => {
    const seen: string[] = []
    const client = new FakeAiClient([
      fakeToolUse('sales_summary', { period: 'today' }, 't1'),
      fakeJson(answer),
    ])
    const r = await runChat(
      base(client, async (_id: string, name: string) => {
        seen.push(name)
        return { content: '{"total":1}', isError: false }
      }),
    )
    expect(r.ok).toBe(true)
    expect(seen).toEqual(['sales_summary'])
    if (r.ok) {
      expect(r.toolCalls).toEqual([{ id: 't1', name: 'sales_summary' }])
      expect(r.usage.inputTokens).toBe(2000)
    }
    // the second request carries the tool result
    expect(JSON.stringify(client.calls[1]?.messages)).toContain('tool_result')
  })

  it('stops on refusal and max_tokens without running tools', async () => {
    const refusal = await runChat(
      base(new FakeAiClient([fakeText('', { stopReason: 'refusal' })])),
    )
    expect(refusal).toMatchObject({ ok: false, reason: 'refusal' })
    const cut = await runChat(
      base(new FakeAiClient([fakeText('{', { stopReason: 'max_tokens' })])),
    )
    expect(cut).toMatchObject({ ok: false, reason: 'max_tokens' })
  })

  it('rejects an answer that is not valid JSON or breaks the schema', async () => {
    const bad = await runChat(base(new FakeAiClient([fakeText('not json')])))
    expect(bad).toMatchObject({ ok: false, reason: 'invalid' })
    const wrong = await runChat(
      base(new FakeAiClient([fakeJson({ status: 'x' })])),
    )
    expect(wrong).toMatchObject({ ok: false, reason: 'invalid' })
  })

  it('gives up after too many tool rounds', async () => {
    const steps = Array.from({ length: MAX_TOOL_ROUNDS + 1 }, (_, i) =>
      fakeToolUse('sales_summary', { period: 'today' }, `t${i}`),
    )
    const r = await runChat(base(new FakeAiClient(steps)))
    expect(r).toMatchObject({ ok: false, reason: 'too_many_rounds' })
  })
})
