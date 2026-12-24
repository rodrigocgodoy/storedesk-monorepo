import { useGetAiStatus } from '@repo/api-client/hooks'
import { useStoreRole } from '@/lib/use-store-role'

/**
 * Whether the AI is on for this installation. Only the owner and the manager
 * ask: the cashier never sees the AI, so no call leaves for them.
 */
export function useAiStatus() {
  const { canManage } = useStoreRole()
  const query = useGetAiStatus({
    query: { enabled: canManage, retry: false, staleTime: 60_000 },
  })
  return {
    status: query.data?.data,
    isPending: canManage && query.isPending,
    isError: query.isError,
    refetch: query.refetch,
    /** False until the API says `enabled`: the AI never shows on a guess. */
    enabled: query.data?.data.enabled === true,
    canManage,
  }
}
