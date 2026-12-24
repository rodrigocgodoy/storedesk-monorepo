import { useCallback, useRef } from 'react'
import { formatSaleCode } from '@/lib/sale'

interface Draft {
  clientRequestId: string
  code: string
  fingerprint: string
}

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

/**
 * One `clientRequestId` and sale code per sale. They survive retries and
 * approvals, and change only after a success, a price refresh, or when the
 * content of the sale is no longer the same.
 */
export function useSaleDraft(registerCode: string) {
  const draft = useRef<Draft | null>(null)

  const ensure = useCallback(
    (fingerprint: string) => {
      if (draft.current?.fingerprint !== fingerprint) {
        draft.current = {
          clientRequestId: crypto.randomUUID(),
          code: formatSaleCode(registerCode, nextSequence(registerCode)),
          fingerprint,
        }
      }
      return draft.current
    },
    [registerCode],
  )

  /** The server already has this code: take the next one, keep the request id. */
  const bumpCode = useCallback(() => {
    if (draft.current) {
      draft.current = {
        ...draft.current,
        code: formatSaleCode(registerCode, nextSequence(registerCode)),
      }
    }
  }, [registerCode])

  const renew = useCallback(() => {
    draft.current = null
  }, [])

  return { ensure, bumpCode, renew }
}

export type SaleDraft = ReturnType<typeof useSaleDraft>
