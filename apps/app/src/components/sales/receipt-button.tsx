import { useGetSaleReceipt } from '@repo/api-client/hooks'
import { Button } from '@repo/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@repo/ui/components/dialog'
import { ReceiptSheet } from '@repo/ui/components/receipt-sheet'
import { Printer, ReceiptText } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ErrorState, PILL, TableSkeleton } from '@/components/page'
import { formatCents, formatQuantity } from '@/lib/money'

/** The receipt as the register prints it, with the same wording. */
function ReceiptPreview({ saleId }: { saleId: string }) {
  const { t, i18n } = useTranslation('pos')
  const query = useGetSaleReceipt(saleId)

  if (query.isError) return <ErrorState onRetry={() => query.refetch()} />
  if (!query.data) return <TableSkeleton />

  return (
    <ReceiptSheet
      data={query.data.data}
      locale={i18n.language}
      formatCents={formatCents}
      formatQuantity={formatQuantity}
      labels={{
        sale: code => t('receipt.sale', { code }),
        cancelled: t('receipt.cancelled'),
        discount: t('receipt.discount'),
        discounts: t('discount.discounts'),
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

export function ReceiptButton({ saleId }: { saleId: string }) {
  const { t } = useTranslation('pos')
  const [open, setOpen] = useState(false)

  return (
    <>
      <Button
        variant="secondary"
        className={PILL}
        onClick={() => setOpen(true)}
      >
        <ReceiptText aria-hidden className="size-4" />
        {t('receipt.view')}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[92dvh] max-w-md grid-rows-[auto_minmax(0,1fr)_auto] gap-3 overflow-hidden rounded-xl bg-card p-5">
          <DialogTitle className="font-semibold text-lg">
            {t('receipt.title')}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {t('receipt.notFiscal')}
          </DialogDescription>
          <div className="min-h-0 overflow-auto rounded-md border border-border">
            {open && <ReceiptPreview saleId={saleId} />}
          </div>
          <Button className={PILL} onClick={() => window.print()}>
            <Printer aria-hidden className="size-4" />
            {t('receipt.print')}
          </Button>
        </DialogContent>
      </Dialog>
    </>
  )
}
