import { createFileRoute, Outlet, redirect } from '@tanstack/react-router'
import { ConnectionChip } from '@/components/shared/connection-chip'
import { safeRedirect, sessionQuery } from '@/lib/session'

export const Route = createFileRoute('/_auth')({
  validateSearch: (search: Record<string, unknown>): { redirect?: string } => ({
    redirect: safeRedirect(search.redirect),
  }),
  beforeLoad: async ({ context, search }) => {
    const session = await context.queryClient.ensureQueryData(sessionQuery)
    if (session.data) throw redirect({ href: search.redirect || '/' })
  },
  component: AuthLayout,
})

function AuthLayout() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 p-4">
      <Outlet />
      <ConnectionChip />
    </main>
  )
}
