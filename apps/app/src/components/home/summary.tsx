import type { GetDashboard200 } from '@repo/api-client/models'
import { roundHalfUp } from '@repo/money/money'
import { useTranslation } from 'react-i18next'
import { Panel } from '@/components/page'
import { formatCents } from '@/lib/money'

/** The four numbers of the period, with the sales total as the main one. */
export function Summary({ data }: { data: GetDashboard200 }) {
  const { t, i18n } = useTranslation('backoffice')
  const margin =
    data.revenueCents > 0
      ? (
          roundHalfUp(data.grossProfitCents * 1000, data.revenueCents) / 10
        ).toLocaleString(i18n.resolvedLanguage)
      : null

  const figures = [
    {
      label: t('home.grossProfit'),
      value: formatCents(data.grossProfitCents),
      note:
        margin === null
          ? t('home.grossProfitHelp')
          : t('home.margin', { value: margin }),
    },
    {
      label: t('home.salesCount'),
      value: data.salesCount.toLocaleString(i18n.resolvedLanguage),
      note: t('home.salesCountHelp'),
    },
    {
      label: t('home.averageTicket'),
      value: formatCents(data.averageTicketCents),
      note: t('home.averageTicketHelp'),
    },
  ]

  return (
    <Panel className="grid grid-cols-[1.4fr_1fr_1fr_1fr] divide-x divide-border max-[1180px]:grid-cols-2 max-[1180px]:divide-x-0">
      <div className="p-5">
        <p className="text-muted-foreground text-xs">{t('home.revenue')}</p>
        <p className="font-[680] text-3xl text-primary tabular-nums tracking-[-0.04em]">
          {formatCents(data.revenueCents)}
        </p>
      </div>
      {figures.map(figure => (
        <div key={figure.label} className="p-5">
          <p className="text-muted-foreground text-xs">{figure.label}</p>
          <p className="font-[640] text-xl tabular-nums">{figure.value}</p>
          <p className="text-muted-foreground text-xs">{figure.note}</p>
        </div>
      ))}
    </Panel>
  )
}
