import {
  useListCashSessions,
  useListFinancialEntries,
  useListSales,
} from '@repo/api-client/hooks'
import type { GetDashboard200 } from '@repo/api-client/models'
import { Skeleton } from '@repo/ui/components/skeleton'
import { cn } from '@repo/ui/lib/utils'
import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ErrorState, Panel } from '@/components/page'
import { dayBound } from '@/lib/dates'
import { loadFailed } from '@/lib/load-failed'
import { formatCents } from '@/lib/money'
import { variantLabel } from '@/lib/variant-label'

const ROW = 'flex flex-col gap-0.5 py-2.5'
const LINK = 'font-medium underline-offset-4 hover:underline'

function Dot({ tone, children }: { tone: string; children: ReactNode }) {
  return (
    <span className="flex items-center gap-2">
      <span aria-hidden className={cn('size-1.5 rounded-full', tone)} />
      {children}
    </span>
  )
}

/** What somebody has to act on, whatever period the numbers above show. */
export function Attention({
  lowStock,
  from,
}: {
  lowStock: GetDashboard200['lowStock']
  from: string
}) {
  const { t } = useTranslation('backoffice')
  const review = useListSales({ needsReview: 'true', pageSize: 1 })
  const overdue = useListFinancialEntries({
    direction: 'PAYABLE',
    overdue: 'true',
    pageSize: 1,
  })
  const differences = useListCashSessions({
    status: 'CLOSED',
    onlyDifferences: 'true',
    from: dayBound(from.slice(0, 10), '00:00:00'),
    pageSize: 3,
  })
  const queries = [review, overdue, differences]

  const toReview = review.data?.data.total ?? 0
  const late = overdue.data?.data.total ?? 0
  const sessions = differences.data?.data.items ?? []
  const nothing = !toReview && !late && !lowStock.total && !sessions.length

  return (
    <Panel className="p-5">
      <h2 className="font-semibold text-sm">{t('home.attention')}</h2>
      {queries.some(loadFailed) ? (
        <ErrorState
          onRetry={() => {
            for (const query of queries) query.refetch()
          }}
        />
      ) : queries.some(query => query.isPending) ? (
        <Skeleton className="mt-3 h-20 w-full" />
      ) : nothing ? (
        <p className="pt-2 text-muted-foreground text-sm">
          {t('home.nothingPending')}
        </p>
      ) : (
        <ul className="divide-y divide-border text-sm">
          {toReview > 0 && (
            <li className={ROW}>
              <Dot tone="bg-warning">
                <Link to="/sales" search={{ tab: 'review' }} className={LINK}>
                  {t('home.salesToReview', { count: toReview })}
                </Link>
              </Dot>
            </li>
          )}
          {sessions.map(session => (
            <li key={session.id} className={ROW}>
              <Dot
                tone={
                  (session.differenceCents ?? 0) < 0
                    ? 'bg-destructive'
                    : 'bg-warning'
                }
              >
                <Link
                  to="/registers/$sessionId"
                  params={{ sessionId: session.id }}
                  className={LINK}
                >
                  {t(
                    (session.differenceCents ?? 0) < 0
                      ? 'home.closedShort'
                      : 'home.closedOver',
                    {
                      register: session.registerName,
                      value: formatCents(
                        Math.abs(session.differenceCents ?? 0),
                      ),
                    },
                  )}
                </Link>
              </Dot>
            </li>
          ))}
          {late > 0 && (
            <li className={ROW}>
              <Dot tone="bg-destructive">
                <Link
                  to="/finance"
                  search={{ tab: 'entries', overdue: true }}
                  className={LINK}
                >
                  {t('home.overduePayables', { count: late })}
                </Link>
              </Dot>
            </li>
          )}
          {lowStock.total > 0 && (
            <li className={ROW}>
              <Dot tone="bg-warning">
                <Link to="/stock" search={{ tab: 'low' }} className={LINK}>
                  {t('home.lowStock', { count: lowStock.total })}
                </Link>
              </Dot>
              <ul className="pl-3.5 text-muted-foreground text-xs">
                {lowStock.items.slice(0, 3).map(item => (
                  <li key={item.variantId}>
                    {item.productName} · {variantLabel(item)}
                    {item.quantityMilli <= 0 && ` · ${t('stockState.out')}`}
                  </li>
                ))}
              </ul>
            </li>
          )}
        </ul>
      )}
    </Panel>
  )
}
