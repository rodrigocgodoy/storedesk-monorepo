import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@repo/ui/components/dialog'
import { useTranslation } from 'react-i18next'
import type { useSignOut } from '@/hooks/use-sign-out'

export function SignOutDialog({
  flow,
  hasOpenSale = false,
}: {
  flow: ReturnType<typeof useSignOut>
  hasOpenSale?: boolean
}) {
  const { t } = useTranslation('pos')
  const queued = flow.warning?.queued ?? 0

  return (
    <Dialog
      open={flow.warning !== null}
      onOpenChange={open => !open && flow.cancel()}
    >
      <DialogContent className="max-w-md">
        <DialogTitle>
          {queued > 0
            ? t('store.signOutQueued.title', { count: queued })
            : t('store.signOutConfirm.title')}
        </DialogTitle>
        <DialogDescription>
          {queued > 0 && <span>{t('store.signOutQueued.body')} </span>}
          {hasOpenSale && <span>{t('store.signOutConfirm.body')}</span>}
        </DialogDescription>
        <DialogFooter>
          <button
            type="button"
            // biome-ignore lint/a11y/noAutofocus: the safe answer is the default
            autoFocus
            onClick={flow.cancel}
            className="press h-11 rounded-full bg-secondary px-5 font-medium"
          >
            {t('store.signOutConfirm.stay')}
          </button>
          <button
            type="button"
            onClick={() => void flow.confirm()}
            className="press h-11 rounded-full bg-primary px-5 font-semibold text-primary-foreground"
          >
            {t('store.signOutConfirm.leave')}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
