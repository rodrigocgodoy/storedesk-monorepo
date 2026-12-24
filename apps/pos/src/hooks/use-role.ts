import { authClient } from '@repo/utils/auth-client'

/** Owner and manager act alone; a cashier needs a manager PIN for some things. */
export function useRole() {
  const { data } = authClient.useActiveMember()
  const role = data?.role ?? null
  return { role, canManage: role === 'owner' || role === 'manager' }
}
