import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { Logo } from './logo'

/** An address that matches no screen, with a way back to the cashier. */
export function NotFound() {
  const { t } = useTranslation('pos')

  return (
    <main className="grid min-h-dvh place-items-center p-8">
      <div className="grid max-w-md justify-items-start gap-4">
        <Logo />
        <h1 className="font-semibold text-2xl tracking-tight">
          {t('notFound.title')}
        </h1>
        <p className="text-muted-foreground">{t('notFound.body')}</p>
        <Link
          to="/"
          className="press inline-flex h-12 items-center rounded-full bg-primary px-6 font-semibold text-primary-foreground"
        >
          {t('notFound.back')}
        </Link>
      </div>
    </main>
  )
}
