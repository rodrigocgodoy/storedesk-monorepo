import type { GetAiStatus200 } from '@repo/api-client/models'
import { NoWrap } from '@repo/ui/components/money'
import { useTranslation } from 'react-i18next'
import { Panel } from '@/components/page'
import { formatMicroUsd } from '@/lib/ai'

/** What the plan allows this period, and what has been used so far. */
export function UsageCard({ status }: { status: GetAiStatus200 }) {
  const { t, i18n } = useTranslation('assistant')
  const spendShare =
    status.spend.limitMicroUsd > 0
      ? Math.min(
          100,
          (status.spend.usedMicroUsd / status.spend.limitMicroUsd) * 100,
        )
      : 0

  return (
    <Panel data-testid="ai-usage" className="grid gap-3 p-4">
      <h2 className="font-semibold text-sm">
        {t('usage.title', { period: status.period })}
      </h2>
      <ul className="grid gap-1.5 text-sm sm:grid-cols-2">
        {status.usage.map(item => (
          <li key={item.metric} className="flex justify-between gap-3">
            <span className="text-muted-foreground">
              {t(`usage.metrics.${item.metric}`)}
            </span>
            <NoWrap>
              {item.limit === null
                ? t('usage.unlimitedCount', { used: item.used })
                : t('usage.count', { used: item.used, limit: item.limit })}
            </NoWrap>
          </li>
        ))}
      </ul>
      <div className="grid gap-1.5">
        <div className="flex justify-between gap-3 text-sm">
          <span className="text-muted-foreground">{t('usage.spend')}</span>
          <NoWrap>
            {t('usage.spendValue', {
              used: formatMicroUsd(status.spend.usedMicroUsd, i18n.language),
              limit: formatMicroUsd(status.spend.limitMicroUsd, i18n.language),
            })}
          </NoWrap>
        </div>
        <div
          role="progressbar"
          aria-label={t('usage.spend')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(spendShare)}
          className="h-1.5 overflow-hidden rounded-full bg-secondary"
        >
          <div
            className="h-full rounded-full bg-primary"
            style={{ width: `${spendShare}%` }}
          />
        </div>
      </div>
    </Panel>
  )
}
