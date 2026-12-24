import NiceModal, { useModal } from '@ebay/nice-modal-react'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@repo/ui/components/dialog'
import { X } from 'lucide-react'
import type { CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { VariantPicker } from '@/components/sale/variant-picker'
import type { PosProduct, PosVariant } from '@/lib/catalog'

export interface VariantPickerModalProps {
  product: PosProduct
  /** Offset from the screen center to the tapped card, in pixels. */
  from: { x: number; y: number }
  onAdd: (variant: PosVariant, quantityMilli: number) => void
  /** Where focus goes when the picker closes (Esc, close button or add). */
  onClosed?: () => void
}

export const VariantPickerModal = NiceModal.create(
  ({ product, from, onAdd, onClosed }: VariantPickerModalProps) => {
    const { t } = useTranslation('pos')
    const modal = useModal()

    const close = () => {
      modal.hide()
      modal.remove()
    }

    return (
      <Dialog open={modal.visible} onOpenChange={open => !open && close()}>
        <DialogContent
          showCloseButton={false}
          onCloseAutoFocus={event => {
            if (!onClosed) return
            event.preventDefault()
            onClosed()
          }}
          className="block max-w-[92vw] animate-pick rounded-xl bg-card p-2 data-[state=open]:animate-pick sm:max-w-170"
          style={
            {
              '--from-x': `${from.x}px`,
              '--from-y': `${from.y}px`,
            } as CSSProperties
          }
        >
          <DialogDescription className="sr-only">
            {t('catalog.hint')}
          </DialogDescription>
          <VariantPicker
            product={product}
            title={
              <DialogTitle className="font-semibold text-xl leading-tight tracking-tight">
                {product.name}
              </DialogTitle>
            }
            onAdd={(variant, quantityMilli) => {
              onAdd(variant, quantityMilli)
              close()
            }}
          />
          <DialogClose
            aria-label={t('picker.close')}
            className="press absolute top-4 right-4 grid size-10 place-items-center rounded-full bg-secondary text-muted-foreground"
          >
            <X className="size-4" />
          </DialogClose>
        </DialogContent>
      </Dialog>
    )
  },
)
