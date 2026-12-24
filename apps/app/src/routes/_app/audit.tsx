import { useListAuditLogs } from '@repo/api-client/hooks'
import { Badge } from '@repo/ui/components/badge'
import { Button } from '@repo/ui/components/button'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@repo/ui/components/table'
import { cn } from '@repo/ui/lib/utils'
import { authClient } from '@repo/utils/auth-client'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ChevronLeft } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import {
  EmptyState,
  Page,
  PageHead,
  Panel,
  PILL,
  TableSkeleton,
  TD,
  TH,
  TR,
} from '@/components/page'
import { RoleGate } from '@/components/role-gate'
export const Route = createFileRoute('/_app/audit')({
  component: () => (
    <RoleGate allow="owner">
      <AuditPage />
    </RoleGate>
  ),
})

function AuditPage() {
  const { t, i18n } = useTranslation('audit')
  const { data, isLoading } = useListAuditLogs()
  const { data: session } = authClient.useSession()
  const entries = data?.data.entries ?? []

  const when = (iso: string) =>
    new Date(iso).toLocaleString(i18n.resolvedLanguage)
  const actionLabel = (action: string) =>
    t(`actions.${action.replaceAll('.', '_')}`, { defaultValue: action })

  return (
    <Page>
      <PageHead title={t('title')} subtitle={t('description')}>
        <Button asChild variant="secondary" className={PILL}>
          <Link to="/dashboard">
            <ChevronLeft aria-hidden className="size-4" />
            {t('back')}
          </Link>
        </Button>
      </PageHead>

      <Panel>
        {isLoading ? (
          <TableSkeleton />
        ) : entries.length === 0 ? (
          <EmptyState message={t('empty')} />
        ) : (
          <Table>
            <TableHeader>
              <TableRow className={TR}>
                <TableHead className={TH}>{t('columns.when')}</TableHead>
                <TableHead className={TH}>{t('columns.action')}</TableHead>
                <TableHead className={TH}>{t('columns.actor')}</TableHead>
                <TableHead className={TH}>{t('columns.target')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {entries.map(e => (
                <TableRow key={e.id} className={TR}>
                  <TableCell
                    className={cn(
                      TD,
                      'whitespace-nowrap text-muted-foreground',
                    )}
                  >
                    {when(e.createdAt)}
                  </TableCell>
                  <TableCell className={TD}>
                    <Badge variant="secondary">{actionLabel(e.action)}</Badge>
                  </TableCell>
                  <TableCell className={TD}>
                    {e.actorId === session?.user.id
                      ? t('you')
                      : (e.actorName ?? e.actorId?.slice(0, 8) ?? '—')}
                  </TableCell>
                  <TableCell className={TD}>
                    {e.targetLabel ?? e.targetId ?? '—'}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Panel>
    </Page>
  )
}
