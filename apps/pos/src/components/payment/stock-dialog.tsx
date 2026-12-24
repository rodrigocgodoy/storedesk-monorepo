import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@repo/ui/components/dialog'
import { useTranslation } from 'react-i18next'

interface StockDialogProps {
  open: boolean
  /** Names of the items the server says have no stock. */
  names: string[]
  canOverride: boolean
  onOverride: () => void
  onCancel: () => void
}

/** The server refused the sale for lack of stock. A manager may allow it. */
export function StockDialog({
  open,
  names,
  canOverride,
  onOverride,
  onCancel,
}: StockDialogProps) {
  const { t } = useTranslation('pos')
  return (
    <Dialog open={open} onOpenChange={next => !next && onCancel()}>
      <DialogContent className="max-w-sm gap-4 rounded-xl bg-card p-7">
        <DialogTitle className="font-semibold text-xl tracking-tight">
          {t('stock.title')}
        </DialogTitle>
        <DialogDescription className="text-muted-foreground">
          {t(canOverride ? 'stock.hintManager' : 'stock.hintCashier')}
        </DialogDescription>
        <ul className="list-disc pl-5 text-sm">
          {names.map(name => (
            <li key={name}>{name}</li>
          ))}
        </ul>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="press h-12 flex-1 rounded-full bg-secondary font-semibold"
          >
            {t('stock.back')}
          </button>
          <button
            type="button"
            onClick={onOverride}
            className="press h-12 flex-[2] rounded-full bg-primary font-bold text-primary-foreground"
          >
            {t(canOverride ? 'stock.sellAnyway' : 'stock.callManager')}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
