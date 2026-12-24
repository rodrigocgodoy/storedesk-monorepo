import { formatCents } from '@repo/money/money'
import { Check } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { ConnectionChip } from '@/components/shared/connection-chip'
import type { SavedSale } from '@/lib/submit-sale'

/** The sale is saved: total, change and a way to start the next one. */
export function DoneScreen({
  sale,
  onNewSale,
}: {
  sale: SavedSale
  onNewSale: () => void
}) {
  const { t } = useTranslation('pos')
  const next = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    next.current?.focus()
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Enter' && !event.repeat) onNewSale()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onNewSale])

  return (
    <main className="grid h-dvh animate-panel place-items-center bg-primary text-primary-foreground">
      <div className="absolute top-8 right-10">
        <ConnectionChip onAccent />
      </div>
      <div className="grid w-full max-w-lg justify-items-center gap-5 px-6 text-center">
        <span className="grid size-16 place-items-center rounded-full bg-primary-foreground text-primary">
          <Check aria-hidden className="size-8" />
        </span>
        <h1 className="font-bold text-3xl tracking-tight">{t('done.title')}</h1>
        <p className="opacity-70">{t('done.code', { code: sale.code })}</p>
        <dl className="grid w-full gap-3">
          <div className="flex items-baseline justify-between border-primary-foreground/15 border-b pb-3">
            <dt className="opacity-70">{t('done.total')}</dt>
            <dd className="font-bold text-3xl tracking-tighter">
              {formatCents(sale.totalCents)}
            </dd>
          </div>
          <div className="flex items-baseline justify-between">
            <dt className="opacity-70">{t('payment.change')}</dt>
            <dd
              data-testid="change"
              className="rounded-md bg-primary-foreground px-3 py-1 font-bold text-2xl text-primary"
            >
              {formatCents(sale.changeCents)}
            </dd>
          </div>
        </dl>
        {sale.hasStockConflict && (
          <p role="status" className="text-sm opacity-80">
            {t('done.stockConflict')}
          </p>
        )}
        <button
          ref={next}
          type="button"
          onClick={onNewSale}
          className="press h-14 w-full rounded-full bg-primary-foreground font-bold text-primary"
        >
          {t('done.newSale')}
        </button>
      </div>
    </main>
  )
}
