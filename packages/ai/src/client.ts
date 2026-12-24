import type { AiUsage } from './models.js'

/**
 * Provider-neutral surface the app talks to. Two implementations: the real
 * Anthropic one and a scripted fake used by every test (zero cost).
 */

/** A raw content block. Kept loose on purpose: with thinking on, the API wants
 * assistant blocks (including thinking) passed back untouched in the tool loop. */
export type AiBlock = { type: string; [key: string]: unknown }

export type AiMessage = {
  role: 'user' | 'assistant'
  content: string | AiBlock[]
}

export type AiToolDef = {
  name: string
  description: string
  /** JSON Schema object for the tool input. */
  inputSchema: Record<string, unknown>
}

export type AiRequest = {
  model: string
  maxTokens: number
  /** Fixed instructions. Never put user data here (prompt-injection rule). */
  system: string
  messages: AiMessage[]
  tools?: AiToolDef[]
  /** JSON Schema for structured output (final answer). */
  outputSchema?: Record<string, unknown>
  effort?: 'low' | 'medium' | 'high'
}

export type AiStopReason =
  | 'end_turn'
  | 'tool_use'
  | 'max_tokens'
  | 'refusal'
  | 'schema_enforcement_failed'
  | 'other'

export type AiResponse = {
  content: AiBlock[]
  stopReason: AiStopReason
  usage: AiUsage
  /** The model that actually answered. */
  model: string
}

export interface AiClient {
  readonly kind: 'anthropic' | 'fake'
  createMessage(request: AiRequest, signal?: AbortSignal): Promise<AiResponse>
}

export const textOf = (content: AiBlock[]): string =>
  content
    .filter(b => b.type === 'text' && typeof b.text === 'string')
    .map(b => b.text as string)
    .join('')

export type AiToolUse = { id: string; name: string; input: unknown }

export const toolUsesOf = (content: AiBlock[]): AiToolUse[] =>
  content
    .filter(b => b.type === 'tool_use')
    .map(b => ({
      id: String(b.id),
      name: String(b.name),
      input: b.input,
    }))

/** Keywords the API does not enforce (and may not accept): the server's Zod
 * validates them for real, so they are removed from what is sent. */
const UNSUPPORTED = new Set([
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'minLength',
  'maxLength',
  'minItems',
  'maxItems',
  'multipleOf',
  '$schema',
])

export const toApiSchema = (schema: unknown): Record<string, unknown> => {
  const walk = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(walk)
    if (node && typeof node === 'object') {
      const out: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(node)) {
        if (UNSUPPORTED.has(k)) continue
        out[k] = walk(v)
      }
      return out
    }
    return node
  }
  return walk(schema) as Record<string, unknown>
}
