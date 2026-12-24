import { DialogCloseLabelContext } from '@repo/ui/components/dialog'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

/** Translates the close button of every shared dialog. */
export function CloseLabel({ children }: { children: ReactNode }) {
  const { t } = useTranslation('pos')
  return (
    <DialogCloseLabelContext.Provider value={t('picker.close')}>
      {children}
    </DialogCloseLabelContext.Provider>
  )
}
