import { authClient } from '@repo/utils/auth-client'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import {
  clearOperator,
  clearSignOutPending,
  markSignOutPending,
} from '@/lib/offline-session'
import { listOutbox } from '@/lib/outbox'
import { syncOutbox } from '@/lib/sync-outbox'
import { useConnected } from './use-online-status'

/**
 * "Sign out" from any screen of a store. Queued sales are sent first when
 * possible; whatever stays (and an open sale) is confirmed before leaving.
 */
export function useSignOut(storeId: string, hasOpenSale = false) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const connected = useConnected()
  const [busy, setBusy] = useState(false)
  const [warning, setWarning] = useState<{ queued: number } | null>(null)

  async function signOut() {
    // The device forgets the operator first; if the API is away, the server
    // session is ended as soon as it answers again.
    await clearOperator()
    markSignOutPending()
    try {
      const { error } = await authClient.signOut()
      if (!error) clearSignOutPending()
    } catch {
      // Stays pending.
    }
    queryClient.clear()
    router.navigate({ to: '/login' })
  }

  async function request() {
    if (busy) return
    setBusy(true)
    try {
      if (connected && (await listOutbox(storeId)).length > 0) {
        await syncOutbox(storeId).catch(() => {})
      }
      const queued = (await listOutbox(storeId)).length
      if (queued > 0 || hasOpenSale) setWarning({ queued })
      else await signOut()
    } finally {
      setBusy(false)
    }
  }

  return {
    busy,
    warning,
    request,
    confirm: signOut,
    cancel: () => setWarning(null),
  }
}
