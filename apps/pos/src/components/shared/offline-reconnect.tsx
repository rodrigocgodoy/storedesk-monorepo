import { authClient } from '@repo/utils/auth-client'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { useConnected } from '@/hooks/use-online-status'
import { clearOperator } from '@/lib/offline-session'
import { readSession } from '@/lib/session'

/**
 * After an offline start: when the API is back, the real session takes over in
 * place, with no reload. If the server no longer knows it, the cashier is asked
 * to sign in; the screen is never taken away from a sale in progress.
 */
export function OfflineReconnect() {
  const { t } = useTranslation('pos')
  const connected = useConnected()
  const queryClient = useQueryClient()
  const router = useRouter()
  const done = useRef(false)

  useEffect(() => {
    if (!connected || done.current) return
    done.current = true
    void (async () => {
      try {
        const session = await readSession(() => authClient.getSession())
        if (session.data) {
          queryClient.setQueryData(['session'], session)
          for (const signal of [
            '$sessionSignal',
            '$listOrg',
            '$activeOrgSignal',
            '$activeMemberSignal',
          ]) {
            authClient.$store.notify(signal)
          }
          void queryClient.invalidateQueries({ queryKey: ['pos'] })
          return
        }
        await clearOperator()
        toast.warning(t('offline.signInAgain'), {
          duration: Number.POSITIVE_INFINITY,
          action: {
            label: t('offline.signIn'),
            onClick: () => {
              queryClient.removeQueries({ queryKey: ['session'] })
              void router.navigate({ to: '/login' })
            },
          },
        })
      } catch {
        // Gone again: the next reconnection tries once more.
        done.current = false
      }
    })()
  }, [connected, queryClient, router, t])

  return null
}
