import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { useConnected } from '@/hooks/use-online-status'
import { checkSignedIn, refreshAuthState } from '@/lib/session'

/** When the API answers again, read everything again: no manual reload. */
export function useRecovery() {
  const connected = useConnected()
  const queryClient = useQueryClient()
  const wasConnected = useRef(connected)

  useEffect(() => {
    if (connected && !wasConnected.current) {
      // The session may have ended while the device was away.
      void checkSignedIn()
      refreshAuthState()
      void queryClient.invalidateQueries({ queryKey: ['pos'] })
    }
    wasConnected.current = connected
  }, [connected, queryClient])
}
