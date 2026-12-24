import type { AiBlock, AiClient, AiRequest, AiResponse } from './client.js'
import type { AiUsage } from './models.js'

export const fakeUsage = (over: Partial<AiUsage> = {}): AiUsage => ({
  inputTokens: 1000,
  outputTokens: 200,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  ...over,
})

export const fakeText = (
  text: string,
  over: Partial<AiResponse> = {},
): AiResponse => ({
  content: [{ type: 'text', text }],
  stopReason: 'end_turn',
  usage: fakeUsage(),
  model: 'claude-haiku-5-5',
  ...over,
})

export const fakeJson = (value: unknown, over: Partial<AiResponse> = {}) =>
  fakeText(JSON.stringify(value), over)

export const fakeToolUse = (
  name: string,
  input: unknown,
  id = 'toolu_fake_1',
): AiResponse => ({
  content: [{ type: 'tool_use', id, name, input } as AiBlock],
  stopReason: 'tool_use',
  usage: fakeUsage(),
  model: 'claude-haiku-5-5',
})

type Step = AiResponse | Error | ((request: AiRequest) => AiResponse)

/**
 * Scripted client: returns the queued steps in order and records every request.
 * Running out of steps fails the test loudly (it means the code called the
 * model more than the test expected).
 */
export class FakeAiClient implements AiClient {
  readonly kind = 'fake' as const
  readonly calls: AiRequest[] = []
  private readonly steps: Step[]

  constructor(steps: Step[] = []) {
    this.steps = [...steps]
  }

  push(...steps: Step[]) {
    this.steps.push(...steps)
  }

  async createMessage(request: AiRequest): Promise<AiResponse> {
    this.calls.push(structuredClone(request))
    const step = this.steps.shift()
    if (!step) throw new Error('FakeAiClient: no scripted response left')
    if (step instanceof Error) throw step
    return typeof step === 'function' ? step(request) : step
  }
}
