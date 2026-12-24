import { createSale } from '@repo/api-client/hooks'
import { authClient } from '@repo/utils/auth-client'
import { parseApiError } from './api-error'
import {
  listOutbox,
  type OutboxEntry,
  removeFromOutbox,
  type SentSale,
  saveSentSale,
  updateOutbox,
} from './outbox'
import { replayDiffers } from './replay'
import { formatSaleCode } from './sale'
import { readSession } from './session'
import { reportSessionEnded } from './session-ended'

export interface SyncResult {
  sent: number
  conflicts: number
  problems: number
  /** Stopped early: no network, server down or signed out. */
  stopped: boolean
}

let running: Promise<SyncResult> | null = null
const runningListeners = new Set<() => void>()
const setRunning = (next: Promise<SyncResult> | null) => {
  running = next
  for (const listener of runningListeners) listener()
}

export const isSyncing = () => running !== null
export function onSyncingChange(listener: () => void) {
  runningListeners.add(listener)
  return () => {
    runningListeners.delete(listener)
  }
}

/** Waits between attempts while the server is in trouble: 10 s, 20 s, 30 s. */
const BACKOFF_MS = 10_000
const MAX_BACKOFF_MS = 30_000
let failures = 0
let retryAt = 0

export const syncIsDue = () => Date.now() >= retryAt
export function resetSyncBackoff() {
  failures = 0
  retryAt = 0
}
function backOff() {
  failures++
  retryAt = Date.now() + Math.min(MAX_BACKOFF_MS, BACKOFF_MS * failures)
}
window.addEventListener('online', resetSyncBackoff)

const nothing = (): SyncResult => ({
  sent: 0,
  conflicts: 0,
  problems: 0,
  stopped: false,
})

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
      const sent = {
        id: data.id,
        code: data.code,
        hasStockConflict: data.hasStockConflict,
      }
      // Kept before the entry goes away, so no screen sees "gone, not sent".
      await saveSentSale(entry.id, sent)
      await removeFromOutbox(entry.id)
      sentSales.set(entry.id, sent)
      for (const listener of sentListeners) listener()
      return data.hasStockConflict ? 'conflict' : 'sent'
    } catch (error) {
      const problem = parseApiError(error)
      if (problem.network || problem.status >= 500 || problem.status === 429) {
        return 'stop'
      }
      if (problem.status === 401) {
        reportSessionEnded()
        return 'stop'
      }
      if (problem.status === 403) return 'stop'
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

/** The signed-in person's id; `null` when the server knows of nobody. */
async function currentUserId() {
  const session = await readSession(() => authClient.getSession(), {
    retries: 0,
  })
  return session.data?.user.id ?? null
}

/** How long to wait when only other people's sales are left. */
const OTHERS_WAIT_MS = 30_000

/**
 * The pending sales this session may send: each one goes under the operator
 * who made it. `null` when it is not known who is signed in.
 */
async function sendable(entries: OutboxEntry[]) {
  if (!entries.some(entry => entry.operator)) return entries
  try {
    const userId = await currentUserId()
    if (!userId) {
      reportSessionEnded()
      return null
    }
    return entries.filter(
      entry => !entry.operator || entry.operator.id === userId,
    )
  } catch {
    return null
  }
}

/**
 * Sends the queue in order, once at a time. Safe to call from anywhere: a call
 * made while one is running waits for it and reports nothing, so each result is
 * announced once.
 */
export function syncOutbox(storeId: string): Promise<SyncResult> {
  if (running) return running.then(nothing)
  const run = (async () => {
    const result = nothing()
    try {
      const pending = (await listOutbox(storeId)).filter(
        entry => entry.state === 'pending',
      )
      const mine = await sendable(pending)
      if (!mine) result.stopped = true
      for (const entry of mine ?? []) {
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
      if (result.stopped) backOff()
      else {
        resetSyncBackoff()
        if (mine && mine.length < pending.length) {
          retryAt = Date.now() + OTHERS_WAIT_MS
        }
      }
    } finally {
      setRunning(null)
    }
    return result
  })()
  setRunning(run)
  return run
}
