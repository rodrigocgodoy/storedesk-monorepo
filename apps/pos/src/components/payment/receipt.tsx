import { getSaleReceipt } from '@repo/api-client/hooks'
import { formatQuantity } from '@repo/money/money'
import { ReceiptSheet } from '@repo/ui/components/receipt-sheet'
import { formatCents } from '@repo/ui/lib/money'
import type { PaperWidth } from '@repo/ui/lib/print-receipt'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

/** Loads the receipt of a sale and lays it out with the shared sheet. */
export function Receipt({
  saleId,
  paper,
}: {
  saleId: string
  paper?: PaperWidth
}) {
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

  return (
    <ReceiptSheet
      data={data}
      paper={paper}
      locale={i18n.language}
      formatCents={formatCents}
      formatQuantity={formatQuantity}
      labels={{
        sale: code => t('receipt.sale', { code }),
        cancelled: t('receipt.cancelled'),
        discount: t('receipt.discount'),
        discounts: t('discount.discounts'),
        orderDiscount: t('receipt.orderDiscount'),
        subtotal: t('cart.subtotal'),
        total: t('cart.total'),
        change: t('payment.change'),
        notFiscal: t('receipt.notFiscal'),
        methods: {
          CASH: t('payment.cash'),
          PIX: t('payment.pix'),
          DEBIT_CARD: t('payment.debit'),
          CREDIT_CARD: t('payment.credit'),
        },
      }}
    />
  )
}
