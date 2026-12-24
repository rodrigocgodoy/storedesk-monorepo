import { type CartLine, type CartState, emptyCart, type SaleId } from './cart'

/** One cart per cash session on this device: a new session starts empty. */
export const cartStorageKey = (storeId: string, sessionId: string) =>
  `pos:cart:${storeId}:${sessionId}`

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

function isLine(value: unknown): value is CartLine {
  if (!value || typeof value !== 'object') return false
  const line = value as Record<string, unknown>
  return (
    typeof line.variantId === 'string' &&
    typeof line.name === 'string' &&
    (line.unit === 'UNIT' || line.unit === 'KG') &&
    isNumber(line.priceCents) &&
    isNumber(line.stockMilli) &&
    isNumber(line.quantityMilli) &&
    line.quantityMilli > 0 &&
    isNumber(line.discountCents)
  )
}

const saleId = (value: unknown): SaleId | undefined => {
  const id = value as Partial<SaleId> | null | undefined
  return typeof id?.clientRequestId === 'string' && typeof id.code === 'string'
    ? { clientRequestId: id.clientRequestId, code: id.code }
    : undefined
}

function parse(raw: string): CartState | null {
  const data: unknown = JSON.parse(raw)
  if (!data || typeof data !== 'object') return null
  const state = data as Record<string, unknown>
  if (!Array.isArray(state.lines) || !Array.isArray(state.held)) return null
  if (!isNumber(state.orderDiscountCents) || !isNumber(state.nextNumber)) {
    return null
  }
  if (!state.lines.every(isLine)) return null
  const held = state.held as Record<string, unknown>[]
  const heldOk = held.every(
    sale =>
      sale &&
      isNumber(sale.number) &&
      isNumber(sale.orderDiscountCents) &&
      Array.isArray(sale.lines) &&
      sale.lines.every(isLine),
  )
  if (!heldOk) return null
  const cart = data as CartState
  return {
    ...cart,
    draft: saleId(cart.draft),
    held: cart.held.map(sale => ({ ...sale, draft: saleId(sale.draft) })),
  }
}

/** A broken or foreign value never blocks the cashier: start empty. */
export function loadCart(key: string): CartState {
  try {
    const raw = localStorage.getItem(key)
    return (raw && parse(raw)) || emptyCart
  } catch {
    return emptyCart
  }
}

export function saveCart(key: string, state: CartState) {
  try {
    const empty =
      state.lines.length === 0 &&
      state.held.length === 0 &&
      state.orderDiscountCents === 0
    if (empty) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(state))
  } catch {
    // Storage full or blocked: the sale still works, it just is not kept.
  }
}

/**
 * Drops the carts of earlier cash sessions of this store. A new session
 * starts empty, so the old keys are only clutter in the browser storage.
 */
export function pruneOldCarts(storeId: string, currentKey: string) {
  try {
    const prefix = `pos:cart:${storeId}:`
    const stale: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (key?.startsWith(prefix) && key !== currentKey) stale.push(key)
    }
    for (const key of stale) localStorage.removeItem(key)
  } catch {
    // Storage blocked: nothing to clean.
  }
}
