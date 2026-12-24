import type { GetDashboard200 } from '@repo/api-client/models'
import { roundHalfUp } from '@repo/money/money'
import { Money } from '@repo/ui/components/money'
import { cn } from '@repo/ui/lib/utils'
import { useTranslation } from 'react-i18next'
import { Panel } from '@/components/page'

const COLORS = {
  PIX: 'bg-primary',
  CREDIT_CARD: 'bg-foreground/80',
  DEBIT_CARD: 'bg-muted-foreground',
  CASH: 'bg-input',
}

export function PaymentMix({
  methods,
}: {
  methods: GetDashboard200['paymentMethods']
}) {
  const { t } = useTranslation('backoffice')
  const total = methods.reduce((sum, method) => sum + method.amountCents, 0)
  if (total <= 0) return null
  const sorted = [...methods].sort((a, b) => b.amountCents - a.amountCents)

  return (
    <Panel className="flex flex-col gap-4 p-5">
      <h2 className="font-semibold text-sm">{t('home.byMethod')}</h2>
      <div aria-hidden className="flex h-2.5 overflow-hidden rounded-full">
        {sorted.map(method => (
          <span
            key={method.method}
            className={COLORS[method.method]}
            style={{ width: `${(method.amountCents / total) * 100}%` }}
          />
        ))}
      </div>
      <ul className="flex flex-col gap-2 text-sm">
        {sorted.map(method => (
          <li key={method.method} className="flex items-center gap-2">
            <span
              aria-hidden
              className={cn('size-2.5 rounded-full', COLORS[method.method])}
            />
            {t(`paymentMethods.${method.method}`)}
            <span className="ml-auto tabular-nums">
              <Money cents={method.amountCents} />
            </span>
            <span className="w-10 text-right text-muted-foreground tabular-nums">
              {roundHalfUp(method.amountCents * 100, total)}%
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  )
}
