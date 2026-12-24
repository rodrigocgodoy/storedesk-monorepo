import { authClient } from '@repo/utils/auth-client'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { ConnectionChip } from '@/components/shared/connection-chip'
import { SaleScreen } from './sale-screen'

/** Makes sure a store is active before showing the sale screen. */
export function SalePage() {
  const { t } = useTranslation('pos')
  const { data: stores, isPending: storesPending } =
    authClient.useListOrganizations()
  const { data: active, isPending: activePending } =
    authClient.useActiveOrganization()

  useEffect(() => {
    if (storesPending || activePending || active || !stores?.length) return
    authClient.organization.setActive({ organizationId: stores[0].id })
  }, [stores, active, storesPending, activePending])

  // Keyed by store: switching stores starts from an empty cart.
  if (active) return <SaleScreen key={active.id} storeId={active.id} />

  const none = !storesPending && !activePending && !stores?.length
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-4 text-muted-foreground">
      <p>{none ? t('store.none') : t('store.loading')}</p>
      <ConnectionChip />
    </main>
  )
}
