import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { useApiReachable } from '@/lib/reachability'
import { refreshAuthState } from '@/lib/session'

/** When the API answers again, read everything again: no manual reload. */
export function useRecovery() {
  const reachable = useApiReachable()
  const queryClient = useQueryClient()
  const wasReachable = useRef(reachable)

  useEffect(() => {
    if (reachable && !wasReachable.current) {
      refreshAuthState()
      void queryClient.invalidateQueries({ queryKey: ['pos'] })
    }
    wasReachable.current = reachable
  }, [reachable, queryClient])
}
