import Anthropic from '@anthropic-ai/sdk'
import type {
  AiBlock,
  AiClient,
  AiRequest,
  AiResponse,
  AiStopReason,
} from './client.js'
import { toApiSchema } from './client.js'

const STOP: Record<string, AiStopReason> = {
  end_turn: 'end_turn',
  tool_use: 'tool_use',
  max_tokens: 'max_tokens',
  refusal: 'refusal',
  schema_enforcement_failed: 'schema_enforcement_failed',
}

/**
 * Real client. Rules taken from the official docs (checked 2026-12-24):
 * - `output_config: { effort, format: { type: 'json_schema', schema } }`;
 * - never send `budget_tokens`, `temperature` or `thinking: disabled`;
 * - `cache_control: ephemeral` on the fixed prefix (the system prompt);
 * - the caller checks `stopReason` before reading content.
 */
export class AnthropicAiClient implements AiClient {
  readonly kind = 'anthropic' as const
  private readonly sdk: Anthropic

  constructor(apiKey: string) {
    this.sdk = new Anthropic({ apiKey, timeout: 60_000, maxRetries: 2 })
  }

  async createMessage(
    request: AiRequest,
    signal?: AbortSignal,
  ): Promise<AiResponse> {
    const params: Record<string, unknown> = {
      model: request.model,
      max_tokens: request.maxTokens,
      system: [
        {
          type: 'text',
          text: request.system,
          cache_control: { type: 'ephemeral' },
        },
      ],
      messages: request.messages,
    }
    if (request.tools?.length) {
      params.tools = request.tools.map(t => ({
        name: t.name,
        description: t.description,
        input_schema: toApiSchema(t.inputSchema),
        strict: true,
      }))
      params.tool_choice = { type: 'auto' }
    }
    const outputConfig: Record<string, unknown> = {}
    if (request.effort) outputConfig.effort = request.effort
    if (request.outputSchema)
      outputConfig.format = {
        type: 'json_schema',
        schema: toApiSchema(request.outputSchema),
      }
    if (Object.keys(outputConfig).length) params.output_config = outputConfig

    // The SDK types move fast; the body above follows the documented shape.
    const res = await this.sdk.messages.create(
      params as unknown as Anthropic.MessageCreateParamsNonStreaming,
      { signal },
    )

    return {
      content: res.content as unknown as AiBlock[],
      stopReason: STOP[res.stop_reason ?? ''] ?? 'other',
      model: res.model,
      usage: {
        inputTokens: res.usage.input_tokens ?? 0,
        outputTokens: res.usage.output_tokens ?? 0,
        cacheReadTokens: res.usage.cache_read_input_tokens ?? 0,
        cacheWriteTokens: res.usage.cache_creation_input_tokens ?? 0,
      },
    }
  }
}
