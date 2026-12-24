import { useTranslation } from 'react-i18next'
import { Logo } from './logo'

export function OpeningScreen() {
  const { t } = useTranslation('pos')
  return (
    <main className="grid min-h-dvh place-content-center justify-items-center gap-3">
      <Logo />
      <p className="text-muted-foreground">{t('cash.loading')}</p>
    </main>
  )
}
