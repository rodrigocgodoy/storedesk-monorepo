import { useGetCashSession } from '@repo/api-client/hooks'
import { Button } from '@repo/ui/components/button'
import { Money } from '@repo/ui/components/money'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ChevronLeft } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { ClosingSummary } from '@/components/ai/closing-summary'
import {
  EmptyState,
  ErrorState,
  Page,
  PageHead,
  Panel,
  PILL,
  TableSkeleton,
} from '@/components/page'
import { CloseSession } from '@/components/registers/close-session'
import { Difference } from '@/components/registers/difference'
import { RoleGate } from '@/components/role-gate'
import { apiProblem } from '@/lib/api-error'
import { useDateFormat } from '@/lib/dates'
import { formatCents } from '@/lib/money'

export const Route = createFileRoute('/_app/registers/$sessionId')({
  component: SessionRoute,
})

function SessionRoute() {
  const { sessionId } = Route.useParams()
  return (
    <RoleGate allow="manager">
      <SessionPage sessionId={sessionId} />
    </RoleGate>
  )
}

function Figure({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <Panel className="p-4">
      <p className="text-muted-foreground text-xs">{label}</p>
      <div className="mt-1 font-[640] text-lg tabular-nums">{value}</div>
    </Panel>
  )
}

export function SessionPage({ sessionId }: { sessionId: string }) {
  const { t } = useTranslation('backoffice')
  const format = useDateFormat()
  const query = useGetCashSession(sessionId)
  const session = query.data?.data

  const back = (
    <Link
      to="/registers"
      className="mb-1 inline-flex items-center gap-1 text-muted-foreground text-xs hover:text-foreground"
    >
      <ChevronLeft aria-hidden className="size-3.5" />
      {t('registers.title')}
    </Link>
  )

  if (query.isError) {
    return (
      <Page>
        <PageHead title={t('registers.title')} back={back} />
        <Panel>
          {apiProblem(query.error).status === 404 ? (
            <EmptyState message={t('registers.notFound')} />
          ) : (
            <ErrorState onRetry={() => query.refetch()} />
          )}
        </Panel>
      </Page>
    )
  }

  if (!session) {
    return (
      <Page>
        <Panel>
          <TableSkeleton />
        </Panel>
      </Page>
    )
  }

  const money = (cents: number | null | undefined) =>
    cents === null || cents === undefined ? '—' : formatCents(cents)
  const movements = session.movements.filter(
    movement => movement.type === 'WITHDRAWAL' || movement.type === 'SUPPLY',
  )
  const opened = t('registers.openedBy', {
    name: session.openedBy.name,
    when: format.dateTime(session.openedAt),
  })
  const closed = session.closedAt
    ? t('registers.closedBy', {
        name: session.closedBy?.name ?? '—',
        when: format.dateTime(session.closedAt),
      })
    : t('registers.status.OPEN')

  return (
    <Page>
      <PageHead
        title={session.registerName}
        subtitle={`${opened} · ${closed}`}
        back={back}
      >
        <Button asChild variant="secondary" className={PILL}>
          <Link to="/sales" search={{ session: session.id }}>
            {t('registers.seeSales', { count: session.salesCount })}
          </Link>
        </Button>
        {session.status === 'OPEN' && <CloseSession session={session} />}
      </PageHead>

      <div className="grid grid-cols-2 gap-3 min-[1180px]:grid-cols-5">
        <Figure
          label={t('registers.openingFloat')}
          value={money(session.openingFloatCents)}
        />
        <Figure
          label={t('registers.columns.expected')}
          value={money(session.expectedCents)}
        />
        <Figure
          label={t('registers.columns.counted')}
          value={money(session.countedCents)}
        />
        <Figure
          label={t('registers.columns.difference')}
          value={<Difference cents={session.differenceCents} />}
        />
        <Figure
          label={t('registers.columns.grossProfit')}
          value={money(session.grossProfitCents)}
        />
      </div>

      {session.status !== 'OPEN' && <ClosingSummary sessionId={session.id} />}

      <div className="grid items-start gap-4 min-[1180px]:grid-cols-2">
        <Panel className="p-4">
          <h2 className="mb-2 font-semibold text-sm">
            {t('registers.byMethod')}
          </h2>
          {session.paymentsByMethod.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              {t('registers.noSales')}
            </p>
          ) : (
            <ul className="flex flex-col gap-1.5 text-sm">
              {session.paymentsByMethod.map(payment => (
                <li key={payment.method} className="flex justify-between gap-3">
                  <span>{t(`paymentMethods.${payment.method}`)}</span>
                  <span className="tabular-nums">
                    <Money cents={payment.amountCents} />
                  </span>
                </li>
              ))}
            </ul>
          )}
          {session.cancelledSalesCount > 0 && (
            <p className="mt-3 text-muted-foreground text-xs">
              {t('registers.cancelled', {
                count: session.cancelledSalesCount,
              })}
            </p>
          )}
        </Panel>

        <Panel className="p-4">
          <h2 className="mb-2 font-semibold text-sm">
            {t('registers.movements')}
          </h2>
          {movements.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              {t('registers.noMovements')}
            </p>
          ) : (
            <ul className="flex flex-col gap-2 text-sm">
              {movements.map(movement => (
                <li key={movement.id} className="flex justify-between gap-3">
                  <span>
                    {t(
                      `registers.movementTypes.${movement.type as 'WITHDRAWAL' | 'SUPPLY'}`,
                    )}
                    <span className="block text-muted-foreground text-xs">
                      {format.dateTime(movement.occurredAt)}
                      {movement.userName && ` · ${movement.userName}`}
                      {movement.reason && ` · ${movement.reason}`}
                    </span>
                  </span>
                  <span className="tabular-nums">
                    <Money cents={movement.amountCents} />
                  </span>
                </li>
              ))}
            </ul>
          )}
          {session.closingNotes && (
            <p className="mt-3 border-border border-t pt-3 text-sm">
              <span className="block text-muted-foreground text-xs">
                {t('registers.closingNotes')}
              </span>
              {session.closingNotes}
            </p>
          )}
        </Panel>
      </div>
    </Page>
  )
}
