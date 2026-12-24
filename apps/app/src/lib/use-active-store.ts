import { authClient } from '@repo/utils/auth-client'

/**
 * The store the session is working in. Read from the store list plus the id on
 * the session, not from `useActiveOrganization`: that hook calls
 * get-full-organization, which carries members and invitations, and a cashier
 * has no business downloading them just to show the store name.
 */
export function useActiveStore() {
  const { data: stores, isPending: storesPending } =
    authClient.useListOrganizations()
  const { data: session, isPending: sessionPending } = authClient.useSession()
  const activeId = session?.session?.activeOrganizationId
  return {
    stores,
    active: stores?.find(store => store.id === activeId) ?? null,
    isPending: storesPending || sessionPending,
  }
}
