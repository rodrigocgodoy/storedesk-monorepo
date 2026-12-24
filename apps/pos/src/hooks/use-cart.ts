import { useCallback, useRef, useState } from 'react'
import { type CartAction, cartReducer, emptyCart } from '@/lib/cart'

/**
 * Cart in local state. `dispatch` reads the latest state synchronously (barcode
 * scans can resolve back to back) and reports whether anything changed.
 */
export function useCart() {
  const [state, setState] = useState(emptyCart)
  const latest = useRef(emptyCart)

  const dispatch = useCallback((action: CartAction) => {
    const next = cartReducer(latest.current, action)
    const changed = next !== latest.current
    latest.current = next
    setState(next)
    return changed
  }, [])

  return { ...state, dispatch }
}
