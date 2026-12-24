import { getSaleReceipt } from '@repo/api-client/hooks'
import { formatCents, formatQuantity } from '@repo/money/money'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

const METHOD = {
  CASH: 'cash',
  PIX: 'pix',
  DEBIT_CARD: 'debit',
  CREDIT_CARD: 'credit',
} as const

/** The receipt for a sale, laid out for an 80 mm printer. No fiscal data. */
export function Receipt({ saleId }: { saleId: string }) {
  const { t, i18n } = useTranslation('pos')
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['pos', 'receipt', saleId],
    queryFn: async () => (await getSaleReceipt(saleId)).data,
    staleTime: Number.POSITIVE_INFINITY,
  })

  if (isPending) {
    return <p className="p-4 text-muted-foreground">{t('receipt.loading')}</p>
  }
  if (isError) {
    return (
      <div role="alert" className="grid justify-items-start gap-3 p-4">
        <p>{t('receipt.failed')}</p>
        <button
          type="button"
          onClick={() => refetch()}
          className="press h-10 rounded-full bg-secondary px-4 font-medium"
        >
          {t('catalog.retry')}
        </button>
      </div>
    )
  }

  const when = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(data.occurredAt))

  return (
    <article
      data-receipt
      className="receipt-sheet mx-auto w-[80mm] max-w-full bg-white p-4 font-mono text-[12px] text-black leading-snug"
    >
      <header className="grid justify-items-center text-center">
        <strong className="text-sm">{data.store.name}</strong>
        {data.store.legalName && <span>{data.store.legalName}</span>}
        {data.store.document && <span>{data.store.document}</span>}
        {data.store.address && <span>{data.store.address}</span>}
        {data.store.phone && <span>{data.store.phone}</span>}
      </header>
      <hr className="my-2 border-black border-dashed" />
      <p className="flex justify-between">
        <span>{t('receipt.sale', { code: data.code })}</span>
        <span>{when}</span>
      </p>
      <p className="flex justify-between">
        <span>{data.registerCode}</span>
        <span>{data.cashierName}</span>
      </p>
      {data.status === 'CANCELLED' && (
        <p className="mt-1 text-center font-bold">{t('receipt.cancelled')}</p>
      )}
      <hr className="my-2 border-black border-dashed" />
      <ul className="grid gap-1">
        {data.items.map(item => (
          <li
            key={`${item.description}-${item.unitPriceCents}-${item.quantityMilli}`}
          >
            <span className="block">{item.description}</span>
            <span className="flex justify-between">
              <span>
                {formatQuantity(item.quantityMilli)}
                {item.unit === 'KG' ? ' kg' : ''} ×{' '}
                {formatCents(item.unitPriceCents)}
              </span>
              <span>{formatCents(item.totalCents)}</span>
            </span>
            {item.discountCents > 0 && (
              <span className="flex justify-between">
                <span>{t('receipt.discount')}</span>
                <span>−{formatCents(item.discountCents)}</span>
              </span>
            )}
          </li>
        ))}
      </ul>
      <hr className="my-2 border-black border-dashed" />
      <p className="flex justify-between">
        <span>{t('cart.subtotal')}</span>
        <span>{formatCents(data.subtotalCents)}</span>
      </p>
      {data.itemDiscountCents + data.orderDiscountCents > 0 && (
        <p className="flex justify-between">
          <span>{t('discount.discounts')}</span>
          <span>
            −{formatCents(data.itemDiscountCents + data.orderDiscountCents)}
          </span>
        </p>
      )}
      <p className="flex justify-between font-bold text-sm">
        <span>{t('cart.total')}</span>
        <span>{formatCents(data.totalCents)}</span>
      </p>
      <hr className="my-2 border-black border-dashed" />
      {data.payments.map(payment => (
        <p
          key={`${payment.method}-${payment.amountCents}-${payment.tenderedCents ?? ''}`}
          className="flex justify-between"
        >
          <span>
            {t(`payment.${METHOD[payment.method]}`)}
            {payment.installments > 1 ? ` ${payment.installments}x` : ''}
          </span>
          <span>
            {formatCents(payment.tenderedCents ?? payment.amountCents)}
          </span>
        </p>
      ))}
      {data.changeCents > 0 && (
        <p className="flex justify-between">
          <span>{t('payment.change')}</span>
          <span>{formatCents(data.changeCents)}</span>
        </p>
      )}
      {data.store.footer && (
        <p className="mt-3 text-center">{data.store.footer}</p>
      )}
      <p className="mt-3 text-center text-[10px]">{t('receipt.notFiscal')}</p>
    </article>
  )
}
