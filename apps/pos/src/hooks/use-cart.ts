import { useCallback, useRef, useState } from 'react'
import { type CartAction, cartReducer } from '@/lib/cart'
import { loadCart, saveCart } from '@/lib/cart-storage'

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

  return { ...state, dispatch }
}
