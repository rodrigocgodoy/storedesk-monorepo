import { authClient } from '@repo/utils/auth-client'
import type { StoreRole } from '@repo/utils/permissions'

/**
 * Role of the signed-in member in the active store. It only decides what to
 * show: the API enforces the permissions.
 */
export function useStoreRole() {
  const { data, isPending } = authClient.useActiveMember()
  const role = data?.role as StoreRole | undefined
  return {
    role,
    isPending,
    canManage: role === 'owner' || role === 'manager',
    isOwner: role === 'owner',
  }
}
