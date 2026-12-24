import { formatQuantity, lineAmount } from '@repo/money/money'
import { Money } from '@repo/ui/components/money'
import type { PaperWidth } from '@repo/ui/lib/print-receipt'
import type { CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import type { OutboxEntry } from '@/lib/outbox'

const METHOD = {
  CASH: 'cash',
  PIX: 'pix',
  DEBIT_CARD: 'debit',
  CREDIT_CARD: 'credit',
} as const

/**
 * The receipt of a sale that is still in the offline queue, drawn from the
 * local entry. It is marked as pending: the server has not seen the sale yet.
 */
export function QueuedReceipt({
  entry,
  paper = 80,
}: {
  entry: OutboxEntry
  paper?: PaperWidth
}) {
  const { t, i18n } = useTranslation('pos')
  const { body } = entry
  const when = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(body.occurredAt ?? entry.createdAt))
  const items = body.items.map((item, index) => {
    const info = entry.receipt?.items[index]
    const gross = lineAmount(item.quantityMilli, item.unitPriceCents)
    return {
      ...item,
      description: info?.description ?? t('receipt.itemFallback'),
      unit: info?.unit ?? 'UNIT',
      discountCents: item.discountCents ?? 0,
      totalCents: gross - (item.discountCents ?? 0),
    }
  })
  const subtotal = items.reduce(
    (sum, item) => sum + item.totalCents + item.discountCents,
    0,
  )
  const itemDiscounts = items.reduce((sum, item) => sum + item.discountCents, 0)
  const orderDiscount = subtotal - itemDiscounts - entry.totalCents

  return (
    <article
      data-receipt
      style={{ '--receipt-paper': `${paper}mm` } as CSSProperties}
      className="receipt-sheet mx-auto w-[var(--receipt-paper)] max-w-full bg-white p-4 font-mono text-[12px] text-black leading-snug"
    >
      {entry.receipt?.storeName && (
        <p className="mb-2 text-center font-bold text-sm">
          {entry.receipt.storeName}
        </p>
      )}
      <p
        role="status"
        className="border border-black border-dashed p-1.5 text-center font-bold"
      >
        {t('receipt.pending')}
      </p>
      <p className="mt-1 text-center text-[11px]">{t('receipt.pendingHint')}</p>
      <hr className="my-2 border-black border-dashed" />
      <p className="flex justify-between">
        <span>{t('receipt.sale', { code: body.code })}</span>
        <span>{when}</span>
      </p>
      <p className="flex justify-between">
        <span>{entry.receipt?.registerCode}</span>
        <span>{entry.receipt?.operatorName ?? entry.operator?.name}</span>
      </p>
      <hr className="my-2 border-black border-dashed" />
      <ul className="grid gap-1">
        {items.map((item, index) => (
          <li
            // biome-ignore lint/suspicious/noArrayIndexKey: a variant may repeat on a sale
            key={`${item.variantId}-${index}`}
          >
            <span className="block">{item.description}</span>
            <span className="flex justify-between">
              <span>
                {formatQuantity(item.quantityMilli)}
                {item.unit === 'KG' ? ' kg' : ''} ×{' '}
                <Money cents={item.unitPriceCents} />
              </span>
              <span>
                <Money cents={item.totalCents + item.discountCents} />
              </span>
            </span>
            {item.discountCents > 0 && (
              <span className="flex justify-between">
                <span>{t('receipt.discount')}</span>
                <span>
                  −<Money cents={item.discountCents} />
                </span>
              </span>
            )}
          </li>
        ))}
      </ul>
      <hr className="my-2 border-black border-dashed" />
      <p className="flex justify-between">
        <span>{t('cart.subtotal')}</span>
        <span>
          <Money cents={subtotal} />
        </span>
      </p>
      {itemDiscounts > 0 && (
        <p className="flex justify-between">
          <span>{t('discount.discounts')}</span>
          <span>
            −<Money cents={itemDiscounts} />
          </span>
        </p>
      )}
      {orderDiscount > 0 && (
        <p className="flex justify-between">
          <span>{t('receipt.orderDiscount')}</span>
          <span>
            −<Money cents={orderDiscount} />
          </span>
        </p>
      )}
      <p className="flex justify-between font-bold text-sm">
        <span>{t('cart.total')}</span>
        <span>
          <Money cents={entry.totalCents} />
        </span>
      </p>
      <hr className="my-2 border-black border-dashed" />
      {body.payments.map((payment, index) => (
        <p
          // biome-ignore lint/suspicious/noArrayIndexKey: a fixed local list
          key={index}
          className="flex justify-between"
        >
          <span>
            {t(`payment.${METHOD[payment.method]}`)}
            {payment.installments && payment.installments > 1
              ? ` ${payment.installments}x`
              : ''}
          </span>
          <span>
            <Money cents={payment.tenderedCents ?? payment.amountCents} />
          </span>
        </p>
      ))}
      {entry.changeCents > 0 && (
        <p className="flex justify-between">
          <span>{t('payment.change')}</span>
          <span>
            <Money cents={entry.changeCents} />
          </span>
        </p>
      )}
      <p className="mt-3 text-center text-[10px]">{t('receipt.notFiscal')}</p>
    </article>
  )
}
