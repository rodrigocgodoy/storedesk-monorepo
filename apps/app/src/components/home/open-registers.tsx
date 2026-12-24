import type { GetDashboard200 } from '@repo/api-client/models'
import { Money } from '@repo/ui/components/money'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@repo/ui/components/table'
import { cn } from '@repo/ui/lib/utils'
import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { Panel, TD, TH, TR } from '@/components/page'
import { useDateFormat } from '@/lib/dates'

export function OpenRegisters({
  sessions,
}: {
  sessions: GetDashboard200['openCashSessions']
}) {
  const { t } = useTranslation('backoffice')
  const format = useDateFormat()

  return (
    <Panel>
      <div className="flex items-baseline justify-between gap-3 px-4 pt-4 pb-2">
        <h2 className="font-semibold text-sm">{t('home.openRegisters')}</h2>
        <Link
          to="/registers"
          className="text-muted-foreground text-xs underline-offset-4 hover:underline"
        >
          {t('home.allSessions')}
        </Link>
      </div>
      {sessions.length === 0 ? (
        <p className="px-4 pb-4 text-muted-foreground text-sm">
          {t('home.noOpenRegisters')}
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow className={TR}>
              <TableHead className={TH}>
                {t('registers.columns.register')}
              </TableHead>
              <TableHead className={TH}>
                {t('registers.columns.opened')}
              </TableHead>
              <TableHead className={cn(TH, 'text-right')}>
                {t('home.salesCount')}
              </TableHead>
              <TableHead className={cn(TH, 'text-right')}>
                {t('home.revenue')}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sessions.map(session => (
              <TableRow key={session.id} className={TR}>
                <TableCell className={TD}>
                  <Link
                    to="/registers/$sessionId"
                    params={{ sessionId: session.id }}
                    className="font-medium underline-offset-4 hover:underline"
                  >
                    {session.registerName}
                  </Link>
                  <p className="text-muted-foreground text-xs">
                    {session.openedByName}
                  </p>
                </TableCell>
                <TableCell className={cn(TD, 'whitespace-nowrap')}>
                  {format.dateTime(session.openedAt)}
                </TableCell>
                <TableCell className={cn(TD, 'text-right tabular-nums')}>
                  {session.salesCount}
                </TableCell>
                <TableCell className={cn(TD, 'text-right tabular-nums')}>
                  <Money cents={session.revenueCents} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Panel>
  )
}
