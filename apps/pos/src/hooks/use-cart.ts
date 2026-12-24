import { useCallback, useMemo, useRef, useState } from 'react'
import { type CartAction, cartReducer } from '@/lib/cart'
import { loadCart, saveCart } from '@/lib/cart-storage'
import type { SaleIdStore } from './use-sale-draft'

/**
 * Cart in local state, kept in localStorage under `storageKey` so a reload (or
 * a crash) does not lose the open sale or the sales on hold. `dispatch` reads
 * the latest state synchronously (barcode scans can resolve back to back) and
 * reports whether anything changed.
 */
export function useCart(storageKey: string) {
  const [state, setState] = useState(() => loadCart(storageKey))
  const latest = useRef(state)

  const dispatch = useCallback(
    (action: CartAction) => {
      const next = cartReducer(latest.current, action)
      const changed = next !== latest.current
      latest.current = next
      if (changed) saveCart(storageKey, next)
      setState(next)
      return changed
    },
    [storageKey],
  )

  /** Reads and writes the sale id kept with the cart, always the latest one. */
  const saleId = useMemo<SaleIdStore>(
    () => ({
      read: () => latest.current.draft,
      write: draft => dispatch({ type: 'draft', draft }),
    }),
    [dispatch],
  )

  return { ...state, dispatch, saleId }
}
