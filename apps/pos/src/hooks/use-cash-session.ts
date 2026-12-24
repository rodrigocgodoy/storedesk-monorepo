import {
  addCashMovement,
  closeCashSession,
  getCurrentCashSession,
  openCashSession,
} from '@repo/api-client/hooks'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isUnreachable, parseApiError } from '@/lib/api-error'
import { cashSessionSnapshotKey } from '@/lib/offline-session'
import { loadSnapshot, saveSnapshot } from '@/lib/outbox'
import { savedFirst } from '@/lib/saved-first'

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
async function fetchCurrent(storeId: string): Promise<PosCashSession | null> {
  const cacheKey = cashSessionSnapshotKey(storeId)
  try {
    const { data } = await getCurrentCashSession()
    const session: PosCashSession = {
      id: data.id,
      registerCode: data.registerCode,
      registerName: data.registerName,
      openedAt: data.openedAt,
      openingFloatCents: data.openingFloatCents,
      openedBy: 'openedBy' in data ? data.openedBy.name : null,
    }
    void saveSnapshot(cacheKey, session)
    return session
  } catch (error) {
    const problem = parseApiError(error)
    if (problem.code === 'cash_session_none_open') {
      void saveSnapshot(cacheKey, null)
      return null
    }
    // No network: keep selling on the session this device last saw open.
    if (isUnreachable(problem.status)) {
      const saved = await loadSnapshot<PosCashSession | null>(cacheKey)
      if (saved) return saved
    }
    throw error
  }
}

export function useCashSession(storeId: string) {
  const client = useQueryClient()
  return useQuery({
    queryKey: key(storeId),
    queryFn: () =>
      savedFirst({
        client,
        queryKey: key(storeId),
        snapshot: cashSessionSnapshotKey(storeId),
        fetch: () => fetchCurrent(storeId),
      }),
    staleTime: 30_000,
    retry: false,
    // A failed or hung read heals by itself.
    refetchInterval: query => (query.state.status === 'error' ? 8_000 : false),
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
        /** Manager PIN, after too many refused withdrawals. */
        approval?: { pin: string }
      }) =>
        addCashMovement(input.sessionId, {
          type: input.type,
          amountCents: input.amountCents,
          reason: input.reason,
          approval: input.approval,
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
      onSuccess: async () => {
        // Closed for sure: the device must not reopen it with no connection.
        await saveSnapshot(cashSessionSnapshotKey(storeId), null)
        await refresh()
      },
    }),
  }
}
