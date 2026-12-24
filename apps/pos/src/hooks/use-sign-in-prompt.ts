import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { clearOperator } from '@/lib/offline-session'

export const SIGN_IN_PROMPT_ID = 'session-ended'

/**
 * Asks for a new sign-in without taking the screen away: a sale in progress is
 * the cashier's to finish (it goes to the queue).
 */
export function useSignInPrompt() {
  const { t } = useTranslation('pos')
  const queryClient = useQueryClient()
  const router = useRouter()

  return useCallback(() => {
    // The server does not know this person: no offline start for them.
    void clearOperator()
    toast.warning(t('offline.signInAgain'), {
      id: SIGN_IN_PROMPT_ID,
      duration: Number.POSITIVE_INFINITY,
      action: {
        label: t('offline.signIn'),
        onClick: () => {
          queryClient.removeQueries({ queryKey: ['session'] })
          void router.navigate({ to: '/login' })
        },
      },
    })
  }, [queryClient, router, t])
}
