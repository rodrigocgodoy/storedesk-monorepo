import { authClient } from '@repo/utils/auth-client'
import {
  createFileRoute,
  ErrorComponent,
  Outlet,
  redirect,
  useRouter,
} from '@tanstack/react-router'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { identifyUser } from '@/analytics'
import { ImpersonationBanner } from '@/components/impersonation-banner'
import { AppShell } from '@/components/shell/app-shell'
import { ensureSession, SessionUnavailableError } from '@/lib/session'
import { setObservabilityUser } from '@/observability'

export const Route = createFileRoute('/_app')({
  beforeLoad: async ({ context, location }) => {
    const session = await ensureSession(context.queryClient)

    if (!session.data) {
      // Preserva o destino (ex.: /accept-invitation/:id) para voltar após login.
      throw redirect({ to: '/login', search: { redirect: location.href } })
    }

    return {
      user: session.data.user,
    }
  },
  errorComponent: ({ error }) =>
    error instanceof SessionUnavailableError ? (
      <SessionUnavailable />
    ) : (
      <ErrorComponent error={error} />
    ),
  component: RouteComponent,
})

/** The API is busy or unreachable: keep the user signed in and offer a retry. */
function SessionUnavailable() {
  const { t } = useTranslation('backoffice')
  const router = useRouter()
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="font-semibold text-xl">{t('sessionUnavailable.title')}</h1>
      <p className="text-muted-foreground text-sm">
        {t('sessionUnavailable.description')}
      </p>
      <button
        type="button"
        className="rounded-full border px-4 py-2 text-sm"
        onClick={() => router.invalidate()}
      >
        {t('sessionUnavailable.retry')}
      </button>
    </div>
  )
}

/**
 * Rede de segurança: garante que há uma organização ativa. A org pessoal é
 * auto-criada no signup, mas a sessão inicial pode vir sem `activeOrganizationId`
 * (race entre criar o usuário e a sessão). Se não houver org ativa e o usuário
 * tiver pelo menos uma, ativa a primeira.
 */
function useEnsureActiveOrganization() {
  const { data: orgs, isPending: orgsPending } =
    authClient.useListOrganizations()
  const { data: active, isPending: activePending } =
    authClient.useActiveOrganization()

  useEffect(() => {
    if (orgsPending || activePending) return
    if (!active && orgs && orgs.length > 0) {
      authClient.organization.setActive({ organizationId: orgs[0].id })
    }
  }, [orgs, active, orgsPending, activePending])
}

/**
 * Identifica o usuário no PostHog e no Sentry quando a sessão está disponível.
 * No-op quando cada um está desligado.
 *
 * Os dois recebem coisas diferentes de propósito: o PostHog é ferramenta de
 * produto e precisa de e-mail/nome para a análise fazer sentido; o Sentry
 * recebe só o `id`, porque ali o objetivo é "quantos usuários esse erro
 * atingiu" — e-mail em relatório de erro é dado pessoal sem contrapartida.
 */
function useAnalyticsIdentify() {
  const { data: session } = authClient.useSession()
  const user = session?.user
  useEffect(() => {
    if (user) identifyUser({ id: user.id, email: user.email, name: user.name })
    setObservabilityUser(user?.id ?? null)
  }, [user])
}

function RouteComponent() {
  useEnsureActiveOrganization()
  useAnalyticsIdentify()
  return (
    <>
      <ImpersonationBanner />
      <AppShell>
        <Outlet />
      </AppShell>
    </>
  )
}
