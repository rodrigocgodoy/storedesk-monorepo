import { Money } from '@repo/ui/components/money'
import { Check, Receipt as ReceiptIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ConnectionChip } from '@/components/shared/connection-chip'
import { useQueuedSale } from '@/hooks/use-queued-sale'
import type { SavedSale } from '@/lib/submit-sale'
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
  const [receiptOpen, setReceiptOpen] = useState(false)

  // Follows the sale in the queue, whichever tab sends it and across reloads.
  const queue = useQueuedSale(sale.id, sale.queued === true)
  const sent = queue.status === 'sent' ? queue.sent : undefined
  const refused = queue.status === 'refused'
  const waiting = sale.queued && queue.status === 'waiting'
  const finalCode = sent?.code ?? sale.code
  // The receipt in view follows the sale: provisional while it waits, the
  // server's the moment it is recorded, with no need to open it again.
  const savedId = sale.queued ? sent?.id : sale.id
  const queuedEntry =
    receiptOpen && queue.status === 'waiting' ? queue.entry : null
  const receipt = receiptOpen && savedId !== undefined

  // Only once, on mount: focusing again when the receipt dialog opens would
  // put the focus inside the page Radix has just marked aria-hidden.
  useEffect(() => {
    next.current?.focus()
  }, [])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Enter' || event.repeat || receiptOpen) return
      // A focused button handles its own Enter ("Ver recibo" must open the
      // receipt, not start a new sale).
      const target = event.target
      if (
        target instanceof HTMLElement &&
        target.closest('button, a, input, select, textarea')
      ) {
        return
      }
      onNewSale()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onNewSale, receiptOpen])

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
        <p className="opacity-70">{t('done.code', { code: finalCode })}</p>
        <dl className="grid w-full gap-3">
          <div className="flex items-baseline justify-between border-primary-foreground/15 border-b pb-3">
            <dt className="opacity-70">{t('done.total')}</dt>
            <dd className="font-bold text-3xl tracking-tighter">
              <Money cents={sale.totalCents} />
            </dd>
          </div>
          <div className="flex items-baseline justify-between">
            <dt className="opacity-70">{t('payment.change')}</dt>
            <dd
              data-testid="change"
              className="rounded-md bg-primary-foreground px-3 py-1 font-bold text-2xl text-primary"
            >
              <Money cents={sale.changeCents} />
            </dd>
          </div>
        </dl>
        {(sale.hasStockConflict || sent?.hasStockConflict) && (
          <p role="status" className="text-sm opacity-80">
            {t('done.stockConflict')}
          </p>
        )}
        {sale.queued && queue.status !== 'unknown' && (
          <p
            role="status"
            className="max-w-sm rounded-lg bg-primary-foreground/10 px-4 py-2 text-sm"
          >
            {t(
              refused ? 'done.refused' : waiting ? 'done.queued' : 'done.sent',
            )}
          </p>
        )}
        {sent && sent.code !== sale.code && (
          <p role="status" className="max-w-sm text-sm">
            {t('done.codeChanged', { code: sent.code })}
          </p>
        )}
        {!refused && queue.status !== 'unknown' && (
          <button
            type="button"
            onClick={() => setReceiptOpen(true)}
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
        saleId={receipt ? (savedId ?? null) : null}
        queued={queuedEntry}
        onClose={() => setReceiptOpen(false)}
      />
    </main>
  )
}
