import { authClient } from '@repo/utils/auth-client'
import { createContext, useContext, useEffect } from 'react'
import { type Operator, saveOperator } from '@/lib/offline-session'

/** Set when the app opened with no API: the saved operator stands in. */
export const OfflineOperatorContext = createContext<Operator | null>(null)

export const useOfflineOperator = () => useContext(OfflineOperatorContext)

/** Keeps the device's copy of who is working, while the server answers. */
export function useSaveOperator(storeId: string, cashOpen: boolean) {
  const { data: session } = authClient.useSession()
  const { data: store } = authClient.useActiveOrganization()
  const { data: member } = authClient.useActiveMember()
  const userId = session?.user.id
  const userName = session?.user.name
  const expiresAt = session?.session.expiresAt
  const storeName = store?.id === storeId ? store.name : undefined
  const role = member?.role

  useEffect(() => {
    if (!cashOpen || !userId || !userName || !expiresAt) return
    if (!storeName || !role) return
    void saveOperator({
      userId,
      userName,
      storeId,
      storeName,
      role,
      expiresAt: new Date(expiresAt).toISOString(),
    })
  }, [cashOpen, userId, userName, expiresAt, storeId, storeName, role])
}
