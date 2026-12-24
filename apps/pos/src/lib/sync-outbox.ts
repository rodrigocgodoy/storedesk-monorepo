import { createSale } from '@repo/api-client/hooks'
import { parseApiError } from './api-error'
import {
  listOutbox,
  type OutboxEntry,
  removeFromOutbox,
  updateOutbox,
} from './outbox'
import { replayDiffers } from './replay'
import { formatSaleCode } from './sale'

export interface SyncResult {
  sent: number
  conflicts: number
  problems: number
  /** Stopped early: no network, server down or signed out. */
  stopped: boolean
}

let running: Promise<SyncResult> | null = null

/** What the server answered for a queued sale sent from this tab. */
export interface SentSale {
  id: string
  code: string
  hasStockConflict: boolean
}

const sentSales = new Map<string, SentSale>()
const sentListeners = new Set<() => void>()

export function onSaleSent(listener: () => void) {
  sentListeners.add(listener)
  return () => {
    sentListeners.delete(listener)
  }
}

export const getSentSale = (requestId: string) => sentSales.get(requestId)

/** Statuses that say "the sale itself is wrong"; anything else is retried. */
const isFinalRefusal = (status: number) =>
  status === 422 || status === 400 || status === 404 || status === 409

async function replay(
  entry: OutboxEntry,
): Promise<'sent' | 'conflict' | 'problem' | 'stop'> {
  let body = entry.body
  for (let tries = 0; tries < 5; tries++) {
    try {
      const response = await createSale(body)
      const { data } = response
      if (response.status === 200 && replayDiffers(body, data)) {
        // Sending it away would lose these items: a person has to look.
        await updateOutbox(entry.id, {
          state: 'problem',
          problem: { status: 200, code: 'sale_already_recorded' },
        })
        return 'problem'
      }
      await removeFromOutbox(entry.id)
      sentSales.set(entry.id, {
        id: data.id,
        code: data.code,
        hasStockConflict: data.hasStockConflict,
      })
      for (const listener of sentListeners) listener()
      return data.hasStockConflict ? 'conflict' : 'sent'
    } catch (error) {
      const problem = parseApiError(error)
      if (problem.network || problem.status >= 500 || problem.status === 429) {
        return 'stop'
      }
      if (problem.status === 401 || problem.status === 403) return 'stop'
      if (problem.code === 'sale_code_taken') {
        // Another device used this number: keep the request id, change the code.
        const prefix = body.code.split('-')[0] ?? 'PDV'
        body = {
          ...body,
          code: formatSaleCode(prefix, Math.floor(Math.random() * 900_000) + 1),
        }
        await updateOutbox(entry.id, { body })
        continue
      }
      if (isFinalRefusal(problem.status)) {
        await updateOutbox(entry.id, {
          state: 'problem',
          problem: { status: problem.status, code: problem.code },
        })
        return 'problem'
      }
      return 'stop'
    }
  }
  return 'stop'
}

/** Sends the queue in order, once at a time. Safe to call from anywhere. */
export function syncOutbox(storeId: string): Promise<SyncResult> {
  running ??= (async () => {
    const result: SyncResult = {
      sent: 0,
      conflicts: 0,
      problems: 0,
      stopped: false,
    }
    try {
      for (const entry of await listOutbox(storeId)) {
        if (entry.state !== 'pending') continue
        const outcome = await replay(entry)
        if (outcome === 'stop') {
          result.stopped = true
          break
        }
        if (outcome === 'problem') result.problems++
        else {
          result.sent++
          if (outcome === 'conflict') result.conflicts++
        }
      }
    } finally {
      running = null
    }
    return result
  })()
  return running
}
