import NiceModal, { useModal } from '@ebay/nice-modal-react'
import { Button } from '@repo/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@repo/ui/components/dialog'
import { useTranslation } from 'react-i18next'

export const MODAL_ID = 'confirm'

export interface ConfirmProps {
  title: string
  description: string
  confirmLabel: string
}

export const ConfirmModal = NiceModal.create(
  ({ title, description, confirmLabel }: ConfirmProps) => {
    const modal = useModal()
    const { t } = useTranslation('backoffice')
    const answer = (value: boolean) => {
      modal.resolve(value)
      modal.remove()
    }

    return (
      <Dialog
        open={modal.visible}
        onOpenChange={open => !open && answer(false)}
      >
        <DialogContent showCloseButton={false} className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="secondary"
              className="press rounded-full"
              onClick={() => answer(false)}
            >
              {t('actions.cancel')}
            </Button>
            <Button
              variant="destructive"
              className="press rounded-full"
              onClick={() => answer(true)}
            >
              {confirmLabel}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    )
  },
)
