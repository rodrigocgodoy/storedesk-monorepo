import { authClient } from '@repo/utils/auth-client'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { OpenSession } from '@/components/cash/open-session'
import { ConnectionChip } from '@/components/shared/connection-chip'
import { OtherOperatorsNotice } from '@/components/shared/other-operators'
import { useCashSession } from '@/hooks/use-cash-session'
import { useOfflineOperator, useSaveOperator } from '@/hooks/use-operator'
import { useOutbox } from '@/hooks/use-outbox'
import { checkSignedIn, refreshAuthState } from '@/lib/session'
import { SaleScreen } from './sale-screen'

/** Makes sure a store is active before showing the sale screen. */
export function SalePage() {
  const { t } = useTranslation('pos')
  const {
    data: stores,
    isPending: storesPending,
    error: storesError,
  } = authClient.useListOrganizations()
  const { data: active, isPending: activePending } =
    authClient.useActiveOrganization()

  const offline = useOfflineOperator()

  useEffect(() => {
    if (storesPending || activePending || active || !stores?.length) return
    authClient.organization.setActive({ organizationId: stores[0].id })
  }, [stores, active, storesPending, activePending])

  // Keyed by store: switching stores starts from an empty cart.
  // Only a real empty list means "no store"; no answer yet means try again.
  const settled = !storesPending && !activePending
  const none = settled && !storesError && stores?.length === 0
  // A session that ended empties the store: the sale on screen stays, under the
  // request to sign in again.
  const known = useRef<string>(undefined)
  const storeId =
    active?.id ?? offline?.storeId ?? (none ? undefined : known.current)
  known.current = storeId

  const stuck = !storeId && settled && !none
  useEffect(() => {
    if (!stuck) return
    const retry = () => {
      void checkSignedIn()
      refreshAuthState()
    }
    const timer = setInterval(retry, 5_000)
    return () => clearInterval(timer)
  }, [stuck])

  if (storeId) return <CashGate key={storeId} storeId={storeId} />

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-4 text-muted-foreground">
      <p>{none ? t('store.none') : t('store.loading')}</p>
      <ConnectionChip />
    </main>
  )
}

/** No sale without an open cash session. */
function CashGate({ storeId }: { storeId: string }) {
  return (
    <>
      <OtherOperatorsNotice storeId={storeId} />
      <CashScreens storeId={storeId} />
    </>
  )
}

function CashScreens({ storeId }: { storeId: string }) {
  const { t } = useTranslation('pos')
  const {
    data: session,
    isPending,
    isError,
    errorUpdateCount,
    refetch,
  } = useCashSession(storeId)
  useSaveOperator(storeId, Boolean(session))
  // Queued sales are sent from here, with the cash session open or not.
  useOutbox(storeId)

  // A retry after a failure keeps the error screen instead of flashing back.
  if (isPending && errorUpdateCount === 0) {
    return (
      <main className="grid min-h-dvh place-items-center text-muted-foreground">
        {t('cash.loading')}
      </main>
    )
  }
  // A later read that fails keeps the screen: a sale may be in progress.
  if (session === undefined || (isError && session === null)) {
    return (
      <main className="grid min-h-dvh place-content-center justify-items-center gap-3">
        <p role="alert">{t('cash.loadFailed')}</p>
        <button
          type="button"
          onClick={() => refetch()}
          className="press h-10 rounded-full bg-secondary px-4 font-medium"
        >
          {t('catalog.retry')}
        </button>
      </main>
    )
  }
  if (!session) return <OpenSession storeId={storeId} />
  return <SaleScreen storeId={storeId} session={session} />
}
