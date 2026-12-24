import { useCallback, useMemo } from 'react'
import type { SaleId } from '@/lib/cart'
import { formatSaleCode } from '@/lib/sale'

const counterKey = (registerCode: string) => `pos:sale-seq:${registerCode}`

function nextSequence(registerCode: string, bump = 1): number {
  const stored = Number(localStorage.getItem(counterKey(registerCode)))
  // First use on this device: start from the clock so two devices rarely meet.
  const base =
    Number.isFinite(stored) && stored > 0
      ? stored
      : Math.floor(Date.now() / 60_000) % 1_000_000
  const next = base + bump
  localStorage.setItem(counterKey(registerCode), String(next))
  return next
}

/** Where the id of the open sale is kept: the saved cart. */
export interface SaleIdStore {
  read: () => SaleId | undefined
  write: (id: SaleId | undefined) => void
}

/**
 * One `clientRequestId` and sale code per sale. They are saved with the cart, so
 * a retry, an approval or a reload after a stalled request sends the same ids
 * and the server cannot charge the sale twice. They change only after a success,
 * a price refresh or when the cart is cleared.
 */
export function useSaleDraft(registerCode: string, store: SaleIdStore) {
  const newCode = useCallback(
    () => formatSaleCode(registerCode, nextSequence(registerCode)),
    [registerCode],
  )

  return useMemo(
    () => ({
      ensure(): SaleId {
        const saved = store.read()
        if (saved) return saved
        const id = { clientRequestId: crypto.randomUUID(), code: newCode() }
        store.write(id)
        return id
      },
      /** The server already has this code: take the next one, keep the request id. */
      bumpCode() {
        const saved = store.read()
        if (saved) store.write({ ...saved, code: newCode() })
      },
      renew: () => store.write(undefined),
    }),
    [store, newCode],
  )
}

export type SaleDraft = ReturnType<typeof useSaleDraft>
