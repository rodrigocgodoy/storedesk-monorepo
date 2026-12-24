import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from '@repo/ui/components/sheet'
import { X } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

/** The floating right panel used for entry, adjustment and supplier. */
export function SideSheet({
  open,
  onClose,
  title,
  description,
  children,
}: {
  open: boolean
  onClose: () => void
  title: string
  description: string
  children: ReactNode
}) {
  const { t } = useTranslation('backoffice')
  return (
    <Sheet open={open} onOpenChange={next => !next && onClose()}>
      <SheetContent
        showCloseButton={false}
        className="gap-0 overflow-hidden rounded-xl border bg-card data-[side=right]:inset-y-2.5 data-[side=right]:right-2.5 data-[side=right]:h-auto data-[side=right]:w-[520px] data-[side=right]:max-w-[calc(100%-20px)] data-[side=right]:sm:max-w-[520px]"
      >
        <header className="flex items-start justify-between gap-3 border-border border-b p-5">
          <span>
            <SheetTitle className="font-[640] text-lg">{title}</SheetTitle>
            <SheetDescription className="text-xs">
              {description}
            </SheetDescription>
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('actions.close')}
            className="press flex size-8 items-center justify-center rounded-full bg-secondary"
          >
            <X aria-hidden className="size-4" />
          </button>
        </header>
        {children}
      </SheetContent>
    </Sheet>
  )
}
