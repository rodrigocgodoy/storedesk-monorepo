import {
  addCashMovement,
  closeCashSession,
  getCurrentCashSession,
  openCashSession,
} from '@repo/api-client/hooks'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { parseApiError } from '@/lib/api-error'

export interface PosCashSession {
  id: string
  registerCode: string
  registerName: string
  openedAt: string
  openingFloatCents: number
  openedBy: string | null
}

const key = (storeId: string) => ['pos', storeId, 'cash-session'] as const

/**
 * Only what a cashier may see. Expected cash and the difference are dropped
 * here on purpose: the close is blind and nothing downstream can leak them.
 */
async function fetchCurrent(): Promise<PosCashSession | null> {
  try {
    const { data } = await getCurrentCashSession()
    return {
      id: data.id,
      registerCode: data.registerCode,
      registerName: data.registerName,
      openedAt: data.openedAt,
      openingFloatCents: data.openingFloatCents,
      openedBy: 'openedBy' in data ? data.openedBy.name : null,
    }
  } catch (error) {
    if (parseApiError(error).code === 'cash_session_none_open') return null
    throw error
  }
}

export function useCashSession(storeId: string) {
  return useQuery({
    queryKey: key(storeId),
    queryFn: fetchCurrent,
    staleTime: 30_000,
    retry: false,
  })
}

export function useCashActions(storeId: string) {
  const client = useQueryClient()
  const refresh = () => client.invalidateQueries({ queryKey: key(storeId) })

  return {
    open: useMutation({
      mutationFn: (openingFloatCents: number) =>
        openCashSession({ openingFloatCents }),
      onSuccess: refresh,
    }),
    move: useMutation({
      mutationFn: (input: {
        sessionId: string
        type: 'SUPPLY' | 'WITHDRAWAL'
        amountCents: number
        reason: string
      }) =>
        addCashMovement(input.sessionId, {
          type: input.type,
          amountCents: input.amountCents,
          reason: input.reason,
        }),
    }),
    close: useMutation({
      mutationFn: (input: {
        sessionId: string
        countedCents: number
        notes?: string
      }) =>
        closeCashSession(input.sessionId, {
          countedCents: input.countedCents,
          notes: input.notes,
        }),
      onSuccess: refresh,
    }),
  }
}
