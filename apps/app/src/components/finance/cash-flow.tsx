import { useGetCashFlow } from '@repo/api-client/hooks'
import type { GetCashFlow200 } from '@repo/api-client/models'
import { Button } from '@repo/ui/components/button'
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
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DateField } from '@/components/finance/date-field'
import {
  EmptyState,
  ErrorState,
  Panel,
  TableSkeleton,
  TD,
  TH,
  TR,
} from '@/components/page'
import { useDateFormat } from '@/lib/dates'
import { localDay } from '@/lib/finance'
import { loadFailed } from '@/lib/load-failed'
import { formatCents } from '@/lib/money'

const MAX_DAYS = 93
type Day = GetCashFlow200['days'][number]

const forecast = (day: Day) => day.forecastInCents - day.forecastOutCents
const realized = (day: Day) => day.realizedInCents - day.realizedOutCents
const moved = (day: Day) =>
  day.forecastInCents +
    day.forecastOutCents +
    day.realizedInCents +
    day.realizedOutCents >
  0

/** One day: forecast and realized balance, above or below the zero line. */
function Bars({ days }: { days: Day[] }) {
  const { t } = useTranslation('backoffice')
  const format = useDateFormat()
  const max = Math.max(
    1,
    ...days.map(day => Math.abs(forecast(day))),
    ...days.map(day => Math.abs(realized(day))),
  )
  const bar = (value: number, color: string) => (
    <span className="flex h-full flex-1 flex-col">
      <span className="flex flex-1 items-end">
        <span
          className={cn('w-full rounded-t-sm', color)}
          style={{ height: `${value > 0 ? (value / max) * 100 : 0}%` }}
        />
      </span>
      <span className="flex flex-1 items-start border-border border-t">
        <span
          className="w-full rounded-b-sm bg-destructive"
          style={{ height: `${value < 0 ? (-value / max) * 100 : 0}%` }}
        />
      </span>
    </span>
  )

  return (
    <div className="p-5">
      <p className="flex gap-4 pb-3 text-muted-foreground text-xs">
        <span className="flex items-center gap-1.5">
          <span aria-hidden className="size-2 rounded-full bg-input" />
          {t('finance.flow.forecast')}
        </span>
        <span className="flex items-center gap-1.5">
          <span aria-hidden className="size-2 rounded-full bg-primary" />
          {t('finance.flow.realized')}
        </span>
      </p>
      {/* The table below says the same in numbers. */}
      <div aria-hidden className="flex h-40 gap-px">
        {days.map(day => (
          <span
            key={day.date}
            className="flex h-full flex-1 gap-px"
            title={`${format.day(day.date)}: ${formatCents(forecast(day))} / ${formatCents(realized(day))}`}
          >
            {bar(forecast(day), 'bg-input')}
            {bar(realized(day), 'bg-primary')}
          </span>
        ))}
      </div>
    </div>
  )
}

export function CashFlow({
  from,
  to,
  onRange,
}: {
  from?: string
  to?: string
  onRange: (range: { from?: string; to?: string }) => void
}) {
  const { t } = useTranslation('backoffice')
  const format = useDateFormat()
  const start = from ?? localDay(-15)
  const end = to ?? localDay(30)
  const last = localDay(MAX_DAYS - 1, new Date(`${start}T12:00:00`))
  const valid = start <= end && end <= last
  const [showAll, setShowAll] = useState(false)
  const query = useGetCashFlow(
    { from: start, to: end },
    { query: { enabled: valid } },
  )
  const data = query.data?.data
  let balance = data?.openingBalanceCents ?? 0
  const rows = (data?.days ?? []).map(day => {
    balance += forecast(day)
    return { day, balance }
  })

  const hidden = rows.filter(row => !moved(row.day)).length
  const shown = showAll ? rows : rows.filter(row => moved(row.day))

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        {(
          [
            ['from', start],
            ['to', end],
          ] as const
        ).map(([key, value]) => (
          <DateField
            key={key}
            label={t(`finance.entries.${key}`)}
            value={value}
            onChange={next => onRange({ from: start, to: end, [key]: next })}
          />
        ))}
        <p className="text-muted-foreground text-xs">
          {t('finance.flow.hint')}
        </p>
      </div>

      {!valid ? (
        <Panel>
          <EmptyState message={t('finance.flow.invalidRange')} />
        </Panel>
      ) : loadFailed(query) ? (
        <Panel>
          <ErrorState onRetry={() => query.refetch()} />
        </Panel>
      ) : !data ? (
        <Panel>
          <TableSkeleton />
        </Panel>
      ) : !data.days.some(moved) && data.openingBalanceCents === 0 ? (
        <Panel>
          <EmptyState message={t('finance.flow.empty')} />
        </Panel>
      ) : (
        <>
          <Panel className="grid gap-3 p-5 sm:grid-cols-3">
            <div>
              <p className="text-muted-foreground text-xs">
                {t('finance.flow.opening')}
              </p>
              <p
                className={cn(
                  'font-[640] text-2xl',
                  data.openingBalanceCents < 0 && 'text-destructive',
                )}
              >
                <Money cents={data.openingBalanceCents} />
              </p>
              <p className="text-muted-foreground text-xs">
                {t('finance.flow.openingHint')}
              </p>
            </div>
            {(['forecast', 'realized'] as const).map(kind => {
              const income = data.totals[`${kind}InCents`]
              const outcome = data.totals[`${kind}OutCents`]
              return (
                <div key={kind}>
                  <p className="text-muted-foreground text-xs">
                    {t(`finance.flow.${kind}`)}
                  </p>
                  <p className="font-[640] text-2xl">
                    <Money cents={income - outcome} />
                  </p>
                  <p className="text-muted-foreground text-xs">
                    {t('finance.flow.inOut', {
                      in: formatCents(income),
                      out: formatCents(outcome),
                    })}
                  </p>
                </div>
              )
            })}
          </Panel>
          <Panel>
            <Bars days={data.days} />
          </Panel>
          <Panel>
            {hidden > 0 || showAll ? (
              <div className="flex flex-wrap items-center justify-between gap-2 border-border border-b px-4 py-3 text-muted-foreground text-xs">
                <p>
                  {!showAll
                    ? t('finance.flow.hiddenDays', { count: hidden })
                    : t('finance.flow.allDaysShown')}
                </p>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-pressed={showAll}
                  onClick={() => setShowAll(value => !value)}
                >
                  {showAll
                    ? t('finance.flow.hideEmptyDays')
                    : t('finance.flow.showAllDays')}
                </Button>
              </div>
            ) : null}
            <Table>
              <TableHeader>
                <TableRow className="border-border">
                  <TableHead className={TH}>{t('finance.flow.day')}</TableHead>
                  {(
                    [
                      'forecastIn',
                      'forecastOut',
                      'realizedIn',
                      'realizedOut',
                      'balance',
                    ] as const
                  ).map(column => (
                    <TableHead key={column} className={cn(TH, 'text-right')}>
                      {t(`finance.flow.columns.${column}`)}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map(({ day, balance }) => (
                  <TableRow key={day.date} className={TR}>
                    <TableCell className={TD}>{format.day(day.date)}</TableCell>
                    {[
                      day.forecastInCents,
                      day.forecastOutCents,
                      day.realizedInCents,
                      day.realizedOutCents,
                      balance,
                    ].map((value, column) => (
                      <TableCell
                        // biome-ignore lint/suspicious/noArrayIndexKey: fixed columns
                        key={column}
                        className={cn(
                          TD,
                          'whitespace-nowrap text-right tabular-nums',
                          value < 0 && 'text-destructive',
                        )}
                      >
                        <Money cents={value} />
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Panel>
        </>
      )}
    </>
  )
}
