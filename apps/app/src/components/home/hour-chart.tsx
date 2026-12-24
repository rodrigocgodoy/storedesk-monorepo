import type { GetDashboard200 } from '@repo/api-client/models'
import { cn } from '@repo/ui/lib/utils'
import { useTranslation } from 'react-i18next'
import { Panel } from '@/components/page'
import { formatCents } from '@/lib/money'

/** Plain CSS bars: one per hour between the first and the last sale. */
export function HourChart({
  hours,
  today,
}: {
  hours: GetDashboard200['salesByHour']
  today: boolean
}) {
  const { t } = useTranslation('backoffice')
  if (hours.length === 0) return null

  const byHour = new Map(hours.map(entry => [entry.hour, entry]))
  const first = Math.min(...byHour.keys())
  const last = Math.max(...byHour.keys())
  const max = Math.max(...hours.map(entry => entry.revenueCents), 1)
  const now = new Date().getHours()
  const bars = Array.from({ length: last - first + 1 }, (_, index) => {
    const hour = first + index
    return byHour.get(hour) ?? { hour, salesCount: 0, revenueCents: 0 }
  })

  return (
    <Panel className="flex flex-col gap-3 p-5">
      <h2 className="font-semibold text-sm">{t('home.byHour')}</h2>
      <ul className="flex h-44 items-stretch gap-1.5">
        {bars.map(bar => {
          const label = t('home.hourBar', {
            hour: bar.hour,
            value: formatCents(bar.revenueCents),
            count: bar.salesCount,
          })
          return (
            <li
              key={bar.hour}
              title={label}
              className="flex min-w-0 flex-1 flex-col items-center gap-1.5"
            >
              <span aria-hidden className="flex w-full flex-1 items-end">
                <span
                  className={cn(
                    'w-full rounded-t-sm',
                    today && bar.hour === now ? 'bg-primary' : 'bg-input',
                  )}
                  style={{ height: `${(bar.revenueCents / max) * 100}%` }}
                />
              </span>
              <span aria-hidden className="text-2xs text-muted-foreground">
                {bar.hour}h
              </span>
              <span className="sr-only">{label}</span>
            </li>
          )
        })}
      </ul>
    </Panel>
  )
}
