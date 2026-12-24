import { getSaleReceipt } from '@repo/api-client/hooks'
import { formatQuantity } from '@repo/money/money'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@repo/ui/components/dialog'
import { PaperToggle, usePaperWidth } from '@repo/ui/components/receipt-paper'
import {
  type ReturnReceiptData,
  ReturnReceiptSheet,
} from '@repo/ui/components/return-receipt-sheet'
import { formatCents } from '@repo/ui/lib/money'
import { printReceipt } from '@repo/ui/lib/print-receipt'
import { useQuery } from '@tanstack/react-query'
import { Printer } from 'lucide-react'
import { useTranslation } from 'react-i18next'

/** What the dialog needs from a saved return; the store comes from the sale receipt. */
export interface PrintableReturn {
  saleId: string
  saleCode: string
  createdAt: string
  refundMethod: ReturnReceiptData['refundMethod']
  reason: string
  totalCents: number
  items: ReturnReceiptData['items']
}

/** Preview and print of a return receipt, on an 80 or 58 mm roll. */
export function ReturnReceiptDialog({
  value,
  onClose,
}: {
  value: PrintableReturn | null
  onClose: () => void
}) {
  const { t, i18n } = useTranslation('pos')
  const [paper, setPaper] = usePaperWidth()
  const store = useQuery({
    queryKey: ['pos', 'receipt', value?.saleId],
    enabled: value !== null,
    queryFn: async () => (await getSaleReceipt(value?.saleId ?? '')).data,
    staleTime: Number.POSITIVE_INFINITY,
  })

  return (
    <Dialog open={value !== null} onOpenChange={open => !open && onClose()}>
      <DialogContent className="max-h-[92dvh] max-w-md grid-rows-[auto_auto_minmax(0,1fr)_auto_auto] gap-3 overflow-hidden rounded-xl bg-card p-5">
        <DialogTitle className="font-semibold text-lg tracking-tight">
          {t('returns.receipt.heading')}
        </DialogTitle>
        <DialogDescription className="sr-only">
          {t('receipt.notFiscal')}
        </DialogDescription>
        <div className="min-h-0 overflow-auto rounded-md border bg-white">
          {store.isPending && (
            <p className="p-4 text-muted-foreground">{t('receipt.loading')}</p>
          )}
          {store.isError && (
            <div role="alert" className="grid justify-items-start gap-3 p-4">
              <p>{t('receipt.failed')}</p>
              <button
                type="button"
                onClick={() => store.refetch()}
                className="press h-10 rounded-full bg-secondary px-4 font-medium"
              >
                {t('catalog.retry')}
              </button>
            </div>
          )}
          {value && store.data && (
            <ReturnReceiptSheet
              paper={paper}
              locale={i18n.language}
              formatCents={formatCents}
              formatQuantity={formatQuantity}
              data={{
                store: store.data.store,
                saleCode: value.saleCode,
                createdAt: value.createdAt,
                refundMethod: value.refundMethod,
                reason: value.reason,
                totalCents: value.totalCents,
                items: value.items,
              }}
              labels={{
                title: t('returns.receipt.title'),
                sale: code => t('receipt.sale', { code }),
                reason: t('returns.receipt.reason'),
                method: t('returns.receipt.method'),
                methods: {
                  CASH: t('returns.methods.CASH'),
                  PIX: t('returns.methods.PIX'),
                  CARD_REVERSAL: t('returns.methods.CARD_REVERSAL'),
                },
                total: t('returns.receipt.total'),
                damaged: t('returns.receipt.damaged'),
                notFiscal: t('receipt.notFiscal'),
              }}
            />
          )}
        </div>
        <PaperToggle
          value={paper}
          onChange={setPaper}
          label={t('receipt.paper')}
        />
        <button
          type="button"
          disabled={!store.data}
          onClick={() => printReceipt(paper)}
          className="press flex h-12 items-center justify-center gap-2 rounded-full bg-primary font-bold text-primary-foreground disabled:opacity-35"
        >
          <Printer aria-hidden className="size-4" />
          {t('receipt.print')}
        </button>
      </DialogContent>
    </Dialog>
  )
}
