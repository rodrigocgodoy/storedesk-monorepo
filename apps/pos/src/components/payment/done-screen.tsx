import { formatCents } from '@repo/ui/lib/money'
import { Check, Receipt as ReceiptIcon } from 'lucide-react'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { ConnectionChip } from '@/components/shared/connection-chip'
import { getOutboxEntry, type OutboxEntry } from '@/lib/outbox'
import type { SavedSale } from '@/lib/submit-sale'
import { getSentSale, onSaleSent } from '@/lib/sync-outbox'
import { ReceiptDialog } from './receipt-dialog'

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
  const [receipt, setReceipt] = useState(false)
  const [queuedEntry, setQueuedEntry] = useState<OutboxEntry | null>(null)

  // Set once the queue has delivered the sale this screen is showing.
  const sent = useSyncExternalStore(onSaleSent, () =>
    sale.queued ? getSentSale(sale.id) : undefined,
  )
  const waiting = sale.queued && !sent

  async function openReceipt() {
    if (waiting) setQueuedEntry(await getOutboxEntry(sale.id))
    else setReceipt(true)
  }

  // Only once, on mount: focusing again when the receipt dialog opens would
  // put the focus inside the page Radix has just marked aria-hidden.
  useEffect(() => {
    next.current?.focus()
  }, [])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Enter' && !event.repeat && !receipt && !queuedEntry)
        onNewSale()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onNewSale, receipt, queuedEntry])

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
        <p className="opacity-70">
          {t('done.code', { code: sent?.code ?? sale.code })}
        </p>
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
        {(sale.hasStockConflict || sent?.hasStockConflict) && (
          <p role="status" className="text-sm opacity-80">
            {t('done.stockConflict')}
          </p>
        )}
        {sale.queued && (
          <p
            role="status"
            className="max-w-sm rounded-lg bg-primary-foreground/10 px-4 py-2 text-sm"
          >
            {t(waiting ? 'done.queued' : 'done.sent')}
          </p>
        )}
        {(!sale.queued || sale.id) && (
          <button
            type="button"
            onClick={() => void openReceipt()}
            className="press flex h-12 items-center gap-2 rounded-full bg-primary-foreground/10 px-6 font-semibold hover:bg-primary-foreground/20"
          >
            <ReceiptIcon aria-hidden className="size-4" />
            {t('receipt.view')}
          </button>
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
      <ReceiptDialog
        saleId={receipt ? (sent?.id ?? sale.id) : null}
        queued={queuedEntry}
        onClose={() => {
          setReceipt(false)
          setQueuedEntry(null)
        }}
      />
    </main>
  )
}
