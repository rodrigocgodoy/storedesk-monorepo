import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@repo/ui/components/dialog'
import { PaperToggle, usePaperWidth } from '@repo/ui/components/receipt-paper'
import { printReceipt } from '@repo/ui/lib/print-receipt'
import { Printer } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { OutboxEntry } from '@/lib/outbox'
import { QueuedReceipt } from './queued-receipt'
import { Receipt } from './receipt'

interface ReceiptDialogProps {
  saleId: string | null
  /** A sale still in the offline queue: shown from the local entry. */
  queued?: OutboxEntry | null
  onClose: () => void
}

/** Receipt preview with a print button. Printing hides everything but the receipt. */
export function ReceiptDialog({
  saleId,
  queued = null,
  onClose,
}: ReceiptDialogProps) {
  const { t } = useTranslation('pos')
  const [paper, setPaper] = usePaperWidth()
  return (
    <Dialog
      open={saleId !== null || queued !== null}
      onOpenChange={open => !open && onClose()}
    >
      <DialogContent className="max-h-[92dvh] max-w-md grid-rows-[auto_auto_minmax(0,1fr)_auto_auto] gap-3 overflow-hidden rounded-xl bg-card p-5">
        <DialogTitle className="font-semibold text-lg tracking-tight">
          {t('receipt.title')}
        </DialogTitle>
        <DialogDescription className="sr-only">
          {t('receipt.notFiscal')}
        </DialogDescription>
        <div className="min-h-0 overflow-auto rounded-md border bg-white">
          {queued ? (
            <QueuedReceipt entry={queued} paper={paper} />
          ) : (
            saleId && <Receipt saleId={saleId} paper={paper} />
          )}
        </div>
        <PaperToggle
          value={paper}
          onChange={setPaper}
          label={t('receipt.paper')}
        />
        <button
          type="button"
          onClick={() => printReceipt(paper)}
          className="press flex h-12 items-center justify-center gap-2 rounded-full bg-primary font-bold text-primary-foreground"
        >
          <Printer aria-hidden className="size-4" />
          {t('receipt.print')}
        </button>
      </DialogContent>
    </Dialog>
  )
}
