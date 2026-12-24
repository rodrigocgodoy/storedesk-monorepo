import { Button } from '@repo/ui/components/button'
import { Link } from '@tanstack/react-router'
import { ShieldAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Page, Panel, TableSkeleton } from '@/components/page'
import { INHERITED_PAGES } from '@/lib/config'
import { useStoreRole } from '@/lib/use-store-role'

type Reason = 'ownerOnly' | 'managerOnly' | 'notInDemo'

/** Says why a screen is closed, instead of sending the person elsewhere. */
export function NoAccess({ reason }: { reason: Reason }) {
  const { t } = useTranslation('backoffice')

  return (
    <Page>
      <Panel className="grid justify-items-start gap-3 p-6">
        <ShieldAlert aria-hidden className="size-5 text-muted-foreground" />
        <div role="alert" className="grid gap-1">
          <h1 className="font-[640] text-lg tracking-[-0.03em]">
            {t(
              reason === 'notInDemo'
                ? 'access.unavailableTitle'
                : 'access.title',
            )}
          </h1>
          <p className="max-w-md text-muted-foreground text-sm">
            {t(`access.${reason}`)}
          </p>
        </div>
        <Button asChild className="press h-[38px] rounded-full px-4">
          <Link to="/dashboard">{t('access.back')}</Link>
        </Button>
      </Panel>
    </Page>
  )
}

/**
 * Shows the screen only to the roles allowed. The API still refuses the
 * writes: this only decides what is shown, and says why when it is closed.
 */
export function RoleGate({
  allow,
  children,
}: {
  allow: 'owner' | 'manager'
  children: ReactNode
}) {
  const { canManage, isOwner, isPending } = useStoreRole()

  if (isPending) {
    return (
      <Page>
        <Panel>
          <TableSkeleton />
        </Panel>
      </Page>
    )
  }
  const allowed = allow === 'owner' ? isOwner : canManage
  return allowed ? children : <NoAccess reason={`${allow}Only`} />
}

/** A screen that is outside the demo: closed for every role. */
export function InheritedPage({ children }: { children: ReactNode }) {
  return INHERITED_PAGES ? children : <NoAccess reason="notInDemo" />
}
