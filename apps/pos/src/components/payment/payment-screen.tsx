import { formatCents, formatQuantity } from '@repo/money/money'
import { cn } from '@repo/ui/lib/utils'
import { ChevronLeft, Delete } from 'lucide-react'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { ConnectionChip } from '@/components/shared/connection-chip'
import { useOnlineStatus } from '@/hooks/use-online-status'
import {
  type CartLine,
  itemCount,
  lineTotalCents,
  totalCents,
} from '@/lib/cart'

const METHODS = ['cash', 'pix', 'debit', 'credit'] as const
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0']

/**
 * Static layout from the mockup. Payments are the next milestone: every control
 * is disabled and nothing is sent to the API.
 */
export function PaymentScreen({
  lines,
  onBack,
}: {
  lines: CartLine[]
  onBack: () => void
}) {
  const { t } = useTranslation('pos')
  const online = useOnlineStatus()
  const total = formatCents(totalCents(lines))

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onBack()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onBack])

  return (
    <main className="h-dvh overflow-hidden">
      <div className="grid h-full animate-panel grid-cols-[1.1fr_1fr]">
        <section className="relative flex min-h-0 flex-col bg-primary px-14 pt-8.5 pb-10 text-primary-foreground max-[1180px]:px-8.5 max-[1180px]:pt-7">
          <button
            type="button"
            onClick={onBack}
            className="press flex h-10 items-center gap-2 self-start rounded-full bg-primary-foreground/8 pr-4 pl-2.5 font-semibold hover:bg-primary-foreground/15"
          >
            <ChevronLeft aria-hidden className="size-4" />
            {t('payment.back')}
          </button>
          <div className="absolute top-10 right-14 max-[1180px]:top-9 max-[1180px]:right-8.5">
            <ConnectionChip onAccent />
          </div>

          <p className="mt-auto font-medium text-md opacity-70">
            {t('payment.remaining')}
          </p>
          <p className="my-2 whitespace-nowrap font-bold text-hero leading-none tracking-tighter">
            {total}
          </p>
          <p className="mb-auto text-md opacity-70">
            {t('payment.saleTotal', {
              items: t('cart.items', { count: itemCount(lines) }),
            })}
          </p>

          <div className="grid min-h-0 grid-cols-2 gap-7 max-[1180px]:grid-cols-1">
            <div>
              <h2 className="mb-1.5 font-semibold text-2xs uppercase tracking-widest opacity-70">
                {t('payment.payments')}
              </h2>
              <p className="flex justify-between border-primary-foreground/15 border-b py-2 text-sm opacity-70">
                <span>{t('payment.noPayments')}</span>
                <span aria-hidden>—</span>
              </p>
            </div>
            <div className="max-[1180px]:hidden">
              <h2 className="mb-1.5 font-semibold text-2xs uppercase tracking-widest opacity-70">
                {t('payment.items')}
              </h2>
              <ul className="max-h-42 overflow-auto">
                {lines.map(line => (
                  <li
                    key={line.variantId}
                    className="flex justify-between gap-3.5 border-primary-foreground/15 border-b py-2 text-sm"
                  >
                    <span className="min-w-0">
                      {formatQuantity(line.quantityMilli)}
                      {line.unit === 'KG' ? ' kg' : '×'} {line.name}
                    </span>
                    <strong className="whitespace-nowrap">
                      {formatCents(lineTotalCents(line))}
                    </strong>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <section className="flex min-h-0 flex-col gap-3.5 px-14 py-8.5 max-[1180px]:px-8.5 max-[1180px]:py-7">
          <p
            role="status"
            className="rounded-lg border border-warning/50 bg-warning/10 px-4 py-3 font-medium text-warning"
          >
            {t('payment.nextMilestone')}
          </p>
          <fieldset
            aria-label={t('payment.method')}
            className="grid grid-cols-4 gap-1.5 rounded-full border bg-card p-1"
          >
            {METHODS.map((method, index) => (
              <button
                key={method}
                type="button"
                disabled
                className={cn(
                  'flex h-11.5 flex-col items-center justify-center rounded-full font-semibold text-muted-foreground leading-tight',
                  index === 0 && 'bg-foreground text-background',
                )}
              >
                {t(`payment.${method}`)}
                {method === 'pix' && !online && (
                  <span className="font-normal text-2xs">
                    {t('payment.needsInternet')}
                  </span>
                )}
              </button>
            ))}
          </fieldset>
          <div>
            <p className="text-muted-foreground text-sm">
              {t('payment.received')}
            </p>
            <p className="font-semibold text-3xl leading-tight tracking-tighter">
              {total}
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              disabled
              className="h-10 rounded-full bg-secondary px-4.5 font-semibold opacity-60"
            >
              {t('payment.exact')}
            </button>
          </div>
          <p className="flex items-baseline justify-between rounded-lg border bg-card px-5 py-3">
            <span className="text-muted-foreground">{t('payment.change')}</span>
            <strong className="font-semibold text-2xl text-success">
              {formatCents(0)}
            </strong>
          </p>
          <div className="grid min-h-0 flex-1 grid-cols-3 gap-2">
            {KEYS.map(key => (
              <button
                key={key}
                type="button"
                disabled
                className="rounded-lg bg-card font-medium text-xl opacity-50"
              >
                {key}
              </button>
            ))}
            <button
              type="button"
              disabled
              aria-label={t('payment.erase')}
              className="grid place-items-center rounded-lg bg-card opacity-50"
            >
              <Delete aria-hidden className="size-5" />
            </button>
          </div>
          <button
            type="button"
            disabled
            className="h-15.5 shrink-0 rounded-full bg-primary font-bold text-md text-primary-foreground opacity-35"
          >
            {t('payment.confirm', { amount: total })}
          </button>
        </section>
      </div>
    </main>
  )
}
