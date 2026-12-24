import { useGetProfitAndLoss } from '@repo/api-client/hooks'
import { Input } from '@repo/ui/components/input'
import { Money } from '@repo/ui/components/money'
import { Skeleton } from '@repo/ui/components/skeleton'
import { cn } from '@repo/ui/lib/utils'
import { useTranslation } from 'react-i18next'
import { EmptyState, ErrorState, Panel } from '@/components/page'
import { loadFailed } from '@/lib/load-failed'

function Line({
  label,
  cents,
  strong,
  indent,
}: {
  label: string
  cents: number
  strong?: boolean
  indent?: boolean
}) {
  return (
    <div
      className={cn(
        'flex justify-between gap-4 py-2',
        strong && 'border-border border-t font-semibold',
        indent && 'pl-4 text-muted-foreground',
      )}
    >
      <dt>{label}</dt>
      <dd className="tabular-nums">
        <Money cents={cents} />
      </dd>
    </div>
  )
}

/** Did the month leave money? Card fees only count here (ADR 0012). */
export function MonthView({
  month,
  onMonth,
}: {
  month: string
  onMonth: (month: string) => void
}) {
  const { t } = useTranslation('backoffice')
  const query = useGetProfitAndLoss({ month })
  const data = query.data?.data
  const empty =
    data &&
    !data.revenueCents &&
    !data.otherIncomeCents &&
    !data.expensesCents &&
    !data.cogsCents

  return (
    <>
      <Input
        type="month"
        aria-label={t('finance.month')}
        className="w-fit bg-card"
        value={month}
        onChange={event => event.target.value && onMonth(event.target.value)}
      />
      <Panel className="max-w-2xl p-5 text-sm">
        {loadFailed(query) ? (
          <ErrorState onRetry={() => query.refetch()} />
        ) : !data ? (
          <Skeleton className="h-64 w-full" />
        ) : empty ? (
          <EmptyState message={t('finance.monthEmpty')} />
        ) : (
          <>
            <p className="text-muted-foreground text-xs">
              {t('finance.pl.result')}
            </p>
            <p
              className={cn(
                'mb-4 font-[640] text-2xl tracking-[-0.03em] sm:text-3xl',
                data.resultCents < 0 ? 'text-destructive' : 'text-primary',
              )}
            >
              <Money cents={data.resultCents} />
            </p>
            <dl>
              <Line label={t('finance.pl.revenue')} cents={data.revenueCents} />
              <Line
                label={t('finance.pl.returns')}
                cents={data.returnsCents}
                indent
              />
              <Line
                label={t('finance.pl.cardFees')}
                cents={-data.cardFeeCents}
                indent
              />
              <Line
                label={t('finance.pl.netRevenue')}
                cents={data.netRevenueCents}
                strong
              />
              <Line
                label={t('finance.pl.cogs')}
                cents={-data.cogsCents}
                indent
              />
              <Line
                label={
                  data.marginBps === null
                    ? t('finance.pl.margin')
                    : t('finance.pl.marginOf', {
                        percent: (data.marginBps / 100).toLocaleString(),
                      })
                }
                cents={data.marginCents}
                strong
              />
              <Line
                label={t('finance.pl.otherIncome')}
                cents={data.otherIncomeCents}
              />
              <Line
                label={t('finance.pl.expenses')}
                cents={-data.expensesCents}
              />
              {data.expensesByCategory.map(item => (
                <Line
                  key={item.categoryId}
                  label={item.name}
                  cents={-item.amountCents}
                  indent
                />
              ))}
              <Line
                label={t('finance.pl.result')}
                cents={data.resultCents}
                strong
              />
            </dl>
          </>
        )}
      </Panel>
    </>
  )
}
