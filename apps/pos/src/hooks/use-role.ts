import { authClient } from '@repo/utils/auth-client'
import { useOfflineOperator } from './use-operator'

/** Owner and manager act alone; a cashier needs a manager PIN for some things. */
export function useRole() {
  const { data } = authClient.useActiveMember()
  const offline = useOfflineOperator()
  const role = data?.role ?? offline?.role ?? null
  return { role, canManage: role === 'owner' || role === 'manager' }
}
