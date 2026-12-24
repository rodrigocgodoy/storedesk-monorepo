import { createQuickProduct } from '@repo/api-client/hooks'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@repo/ui/components/dialog'
import { useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CentsInput } from '@/components/shared/cents-input'
import { parseApiError } from '@/lib/api-error'
import type { CartLine } from '@/lib/cart'

interface QuickProductDialogProps {
  /** The scanned code nobody knows yet; null keeps the dialog closed. */
  code: string | null
  onClose: () => void
  onCreated: (line: CartLine) => void
}

/**
 * Owner/manager registers a product that is not in the catalog yet. One
 * request creates product, variant and barcode; the item then goes to the cart.
 */
export function QuickProductDialog({
  code,
  onClose,
  onCreated,
}: QuickProductDialogProps) {
  const { t } = useTranslation('pos')
  const id = useId()
  const [name, setName] = useState('')
  const [price, setPrice] = useState<number | null>(null)
  const [barcode, setBarcode] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (code === null) return
    setName('')
    setPrice(null)
    setBarcode(code)
    setError(null)
  }, [code])

  const valid =
    name.trim().length > 0 && price !== null && barcode.trim() !== ''

  async function submit() {
    if (!valid || pending || price === null) return
    setPending(true)
    setError(null)
    try {
      const { data } = await createQuickProduct({
        name: name.trim(),
        priceCents: price,
        barcode: barcode.trim(),
      })
      const variant = data.variants[0]
      if (!variant) throw new Error('empty product')
      onCreated({
        variantId: variant.id,
        name: data.name,
        color: null,
        size: null,
        variantName: variant.name,
        unit: data.unit,
        priceCents: variant.priceCents,
        // Born with zero stock: one unit may go in the cart. The payment
        // screen then allows the stock override for the manager on its own.
        quick: true,
        stockMilli: 1000,
        quantityMilli: 1000,
        discountCents: 0,
        imageUrl: null,
      })
      onClose()
    } catch (caught) {
      const problem = parseApiError(caught)
      setError(
        problem.network
          ? t('quick.errors.network')
          : problem.status === 409
            ? t('quick.errors.taken')
            : problem.status === 403
              ? t('quick.errors.forbidden')
              : t('quick.errors.generic'),
      )
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open={code !== null} onOpenChange={next => !next && onClose()}>
      <DialogContent className="max-w-sm gap-4 rounded-xl bg-card p-7">
        <DialogTitle className="font-semibold text-xl tracking-tight">
          {t('quick.title')}
        </DialogTitle>
        <DialogDescription className="text-muted-foreground">
          {t('quick.hint')}
        </DialogDescription>
        <form
          className="grid gap-4"
          onSubmit={event => {
            event.preventDefault()
            void submit()
          }}
        >
          <div className="grid gap-2 font-medium text-sm">
            <label htmlFor={`${id}-name`}>{t('quick.name')}</label>
            <input
              id={`${id}-name`}
              autoFocus
              maxLength={200}
              value={name}
              onChange={event => setName(event.target.value)}
              className="h-12 rounded-md border bg-card px-4 outline-none focus:border-primary"
            />
          </div>
          <div className="grid gap-2 font-medium text-sm">
            <label htmlFor={`${id}-price`}>{t('quick.price')}</label>
            <CentsInput
              id={`${id}-price`}
              value={price}
              onValueChange={setPrice}
            />
          </div>
          <div className="grid gap-2 font-medium text-sm">
            <label htmlFor={`${id}-code`}>{t('quick.code')}</label>
            <input
              id={`${id}-code`}
              maxLength={64}
              value={barcode}
              onChange={event => setBarcode(event.target.value)}
              className="h-12 rounded-md border bg-card px-4 tabular-nums outline-none focus:border-primary"
            />
          </div>
          {error && (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="press h-12 flex-1 rounded-full bg-secondary font-semibold"
            >
              {t('quick.cancel')}
            </button>
            <button
              type="submit"
              disabled={!valid || pending}
              className="press h-12 flex-[2] rounded-full bg-primary font-bold text-primary-foreground disabled:opacity-35"
            >
              {t('quick.save')}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
