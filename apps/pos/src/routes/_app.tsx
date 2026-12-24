import { createFileRoute, Outlet, redirect } from '@tanstack/react-router'
import { OfflineReconnect } from '@/components/shared/offline-reconnect'
import { SessionWatch } from '@/components/shared/session-watch'
import { OfflineOperatorContext } from '@/hooks/use-operator'
import { useRecovery } from '@/hooks/use-recovery'
import { LATE, OPENING_DEADLINE_MS, within } from '@/lib/deadline'
import { loadOfflineOperator, type Operator } from '@/lib/offline-session'
import { markUnreachable } from '@/lib/reachability'
import { ensureSession, SessionUnavailableError } from '@/lib/session'

export const Route = createFileRoute('/_app')({
  beforeLoad: async ({ context, location }) => {
    let offlineOperator: Operator | null = null
    const saved = await loadOfflineOperator()
    try {
      const request = ensureSession(context.queryClient)
      // With copies on the device, a silent server is not waited for.
      const session = saved
        ? await within(request, OPENING_DEADLINE_MS)
        : await request
      if (session === LATE) {
        markUnreachable()
        return { offlineOperator: saved }
      }
      if (!session.data) {
        throw redirect({ to: '/login', search: { redirect: location.href } })
      }
    } catch (error) {
      if (!(error instanceof SessionUnavailableError && error.unreachable)) {
        throw error
      }
      // Read again: a sign-out may have finished while the server was asked.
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
