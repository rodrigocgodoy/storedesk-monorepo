import type { GetDashboard200 } from '@repo/api-client/models'
import { roundHalfUp } from '@repo/money/money'
import { Money, NoWrap } from '@repo/ui/components/money'
import { cn } from '@repo/ui/lib/utils'
import { useTranslation } from 'react-i18next'
import { Panel } from '@/components/page'
import { formatCents } from '@/lib/money'

/** The four numbers of the period, with the sales total as the main one. */
export function Summary({
  data,
  period,
}: {
  data: GetDashboard200
  period: 'today' | '7d' | 'month'
}) {
  const { t, i18n } = useTranslation('backoffice')
  const margin =
    data.revenueCents > 0
      ? (
          roundHalfUp(data.grossProfitCents * 1000, data.revenueCents) / 10
        ).toLocaleString(i18n.resolvedLanguage)
      : null

  const percent = new Intl.NumberFormat(i18n.resolvedLanguage, {
    style: 'percent',
    maximumFractionDigits: 1,
    signDisplay: 'exceptZero',
  })
  /** Change against the previous period; nothing to compare with when it had none. */
  const change = (current: number, previous: number) =>
    previous > 0 ? (
      <p
        className={cn(
          'text-xs tabular-nums',
          current < previous ? 'text-destructive' : 'text-muted-foreground',
        )}
      >
        {t(`home.compare.${period}`, {
          value: percent.format((current - previous) / previous),
        })}
      </p>
    ) : (
      <p className="text-muted-foreground text-xs">{t('home.compare.none')}</p>
    )
  const { previous } = data

  const figures = [
    {
      label: t('home.grossProfit'),
      value: formatCents(data.grossProfitCents),
      change: change(data.grossProfitCents, previous.grossProfitCents),
      note:
        margin === null
          ? t('home.grossProfitHelp')
          : t('home.margin', { value: margin }),
    },
    {
      label: t('home.salesCount'),
      value: data.salesCount.toLocaleString(i18n.resolvedLanguage),
      change: change(data.salesCount, previous.salesCount),
      note: t('home.salesCountHelp'),
    },
    {
      label: t('home.averageTicket'),
      value: formatCents(data.averageTicketCents),
      change: change(data.averageTicketCents, previous.averageTicketCents),
      note: t('home.averageTicketHelp'),
    },
  ]

  return (
    <Panel className="grid grid-cols-[1.4fr_1fr_1fr_1fr] divide-x divide-border max-[1180px]:grid-cols-2 max-[430px]:grid-cols-1 max-[1180px]:divide-x-0 max-[430px]:divide-y">
      {/* The total scales with its own column, so a long amount never runs
          into the next figure. */}
      <div className="@container min-w-0 p-5">
        <p className="text-muted-foreground text-xs">{t('home.revenue')}</p>
        <p className="font-[680] text-[clamp(2rem,14cqw,3.5rem)] text-primary tabular-nums leading-[1.15] tracking-[-0.04em]">
          <Money cents={data.revenueCents} />
        </p>
        <p className="text-muted-foreground text-xs">
          {data.returnsCents > 0 ? (
            <>
              {t('home.returnsNote')} <Money cents={data.returnsCents} />
            </>
          ) : (
            t('home.revenueHelp')
          )}
        </p>
        {change(data.revenueCents, previous.revenueCents)}
      </div>
      {figures.map(figure => (
        <div key={figure.label} className="min-w-0 p-5">
          <p className="text-muted-foreground text-xs">{figure.label}</p>
          <p className="font-[640] text-xl">
            <NoWrap>{figure.value}</NoWrap>
          </p>
          <p className="text-muted-foreground text-xs">{figure.note}</p>
          {figure.change}
        </div>
      ))}
    </Panel>
  )
}
