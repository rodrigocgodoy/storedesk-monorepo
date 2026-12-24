import { createStore, del, entries, get, set } from 'idb-keyval'
import type { SaleBody } from './sale'

/**
 * Sales made without a connection (ADR 0004). They live in IndexedDB until
 * the server has them, so closing the tab or losing power loses nothing.
 */
export interface OutboxEntry {
  /** The `clientRequestId`: replaying the same id never creates a second sale. */
  id: string
  storeId: string
  body: SaleBody
  totalCents: number
  changeCents: number
  createdAt: string
  /**
   * What the receipt needs and the body does not carry: the item names, in the
   * same order as `body.items`. Absent on entries saved by older versions.
   */
  receipt?: {
    items: { description: string; unit: 'UNIT' | 'KG' }[]
    storeName?: string
    registerCode?: string
    operatorName?: string
  }
  /**
   * Who made the sale: it is only sent under their session. Absent on entries
   * saved by older versions, which anyone may send.
   */
  operator?: { id: string; name: string }
  /** `problem`: the server refused it for good; a person must look at it. */
  state: 'pending' | 'problem'
  problem?: { status: number; code: string | null }
}

let db: ReturnType<typeof createStore> | null = null
const store = () => {
  db ??= createStore('storedesk-pos', 'outbox')
  return db
}

const listeners = new Set<() => void>()
const notify = () => {
  for (const listener of listeners) listener()
}

/** Tells the other tabs of this device that the queue changed. */
const channel =
  typeof BroadcastChannel === 'undefined'
    ? null
    : new BroadcastChannel('storedesk-pos-outbox')
channel?.addEventListener('message', notify)

const emit = () => {
  notify()
  channel?.postMessage('changed')
}

export function onOutboxChange(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export async function listWholeOutbox(): Promise<OutboxEntry[]> {
  try {
    const all = await entries<string, OutboxEntry>(store())
    return all.map(([, value]) => value)
  } catch {
    // No IndexedDB (private mode, old browser): there is simply no queue.
    return []
  }
}

/** Oldest first: that is the order the cash drawer saw them. */
export async function listOutbox(storeId: string): Promise<OutboxEntry[]> {
  return (await listWholeOutbox())
    .filter(entry => entry.storeId === storeId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

export async function enqueueSale(entry: OutboxEntry): Promise<void> {
  await set(entry.id, entry, store())
  emit()
}

export async function getOutboxEntry(id: string): Promise<OutboxEntry | null> {
  try {
    return (await get<OutboxEntry>(id, store())) ?? null
  } catch {
    return null
  }
}

export async function removeFromOutbox(id: string): Promise<void> {
  await del(id, store())
  emit()
}

export async function updateOutbox(
  id: string,
  patch: Partial<Pick<OutboxEntry, 'state' | 'problem' | 'body'>>,
): Promise<void> {
  const current = await get<OutboxEntry>(id, store())
  if (!current) return
  await set(id, { ...current, ...patch }, store())
  emit()
}

/** Persisted copy of data the POS needs to start with no connection. */
let snap: ReturnType<typeof createStore> | null = null
const snapStore = () => {
  snap ??= createStore('storedesk-pos-snapshots', 'snapshots')
  return snap
}

export async function saveSnapshot(key: string, value: unknown) {
  try {
    await set(key, value, snapStore())
  } catch {
    // A full disk must not break a sale.
  }
}

export async function loadSnapshot<T>(key: string): Promise<T | undefined> {
  try {
    return await get<T>(key, snapStore())
  } catch {
    return undefined
  }
}

/** What the server answered for a queued sale once it was sent. */
export interface SentSale {
  id: string
  code: string
  hasStockConflict: boolean
}

const SENT_KEY = 'sent-sales'
const SENT_KEEP = 50

/**
 * Keeps the answer for the last queued sales that were sent, so a "sale done"
 * screen can show the final number after a reload or when another tab sent it.
 */
export async function saveSentSale(requestId: string, sent: SentSale) {
  const all = (await loadSnapshot<Record<string, SentSale>>(SENT_KEY)) ?? {}
  delete all[requestId]
  const recent = Object.entries({ ...all, [requestId]: sent }).slice(-SENT_KEEP)
  await saveSnapshot(SENT_KEY, Object.fromEntries(recent))
}

export async function loadSentSale(
  requestId: string,
): Promise<SentSale | undefined> {
  return (await loadSnapshot<Record<string, SentSale>>(SENT_KEY))?.[requestId]
}
