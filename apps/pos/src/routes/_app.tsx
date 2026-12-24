import { createFileRoute, Outlet, redirect } from '@tanstack/react-router'
import { OfflineReconnect } from '@/components/shared/offline-reconnect'
import { SessionWatch } from '@/components/shared/session-watch'
import { OfflineOperatorContext } from '@/hooks/use-operator'
import { useRecovery } from '@/hooks/use-recovery'
import { loadOfflineOperator, type Operator } from '@/lib/offline-session'
import { markUnreachable } from '@/lib/reachability'
import { ensureSession, SessionUnavailableError } from '@/lib/session'

export const Route = createFileRoute('/_app')({
  beforeLoad: async ({ context, location }) => {
    let offlineOperator: Operator | null = null
    try {
      const session = await ensureSession(context.queryClient)
      if (!session.data) {
        throw redirect({ to: '/login', search: { redirect: location.href } })
      }
    } catch (error) {
      if (!(error instanceof SessionUnavailableError && error.unreachable)) {
        throw error
      }
      offlineOperator = await loadOfflineOperator()
      if (!offlineOperator) throw error
      markUnreachable()
    }
    return { offlineOperator }
  },
  component: AppLayout,
})

function AppLayout() {
  const { offlineOperator } = Route.useRouteContext()
  useRecovery()
  return (
    <OfflineOperatorContext.Provider value={offlineOperator}>
      <Outlet />
      <SessionWatch />
      {offlineOperator && <OfflineReconnect />}
    </OfflineOperatorContext.Provider>
  )
}
