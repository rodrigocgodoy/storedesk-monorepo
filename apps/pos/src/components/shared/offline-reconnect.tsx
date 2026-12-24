import { authClient } from '@repo/utils/auth-client'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { useConnected } from '@/hooks/use-online-status'
import { useSignInPrompt } from '@/hooks/use-sign-in-prompt'
import { readSession, refreshAuthState } from '@/lib/session'

/**
 * After an offline start: when the API is back, the real session takes over in
 * place, with no reload. If the server no longer knows it, the cashier is asked
 * to sign in; the screen is never taken away from a sale in progress.
 */
export function OfflineReconnect() {
  const connected = useConnected()
  const queryClient = useQueryClient()
  const askToSignIn = useSignInPrompt()
  const done = useRef(false)

  useEffect(() => {
    if (!connected || done.current) return
    done.current = true
    void (async () => {
      try {
        const session = await readSession(() => authClient.getSession())
        if (session.data) {
          queryClient.setQueryData(['session'], session)
          refreshAuthState()
          void queryClient.invalidateQueries({ queryKey: ['pos'] })
          return
        }
        askToSignIn()
      } catch {
        // Gone again: the next reconnection tries once more.
        done.current = false
      }
    })()
  }, [connected, queryClient, askToSignIn])

  return null
}
