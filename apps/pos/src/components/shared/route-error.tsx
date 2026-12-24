import { type ErrorComponentProps, useRouter } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { Logo } from './logo'

/** What the cashier sees when a screen cannot load (API down at start). */
export function RouteError({ reset }: ErrorComponentProps) {
  const { t } = useTranslation('pos')
  const router = useRouter()

  return (
    <main className="grid min-h-dvh place-items-center p-8">
      <div role="alert" className="grid max-w-md justify-items-start gap-4">
        <Logo />
        <h1 className="font-semibold text-2xl tracking-tight">
          {t('error.title')}
        </h1>
        <p className="text-muted-foreground">{t('error.body')}</p>
        <button
          type="button"
          // biome-ignore lint/a11y/noAutofocus: the only action on the page
          autoFocus
          onClick={() => {
            reset()
            void router.invalidate()
          }}
          className="press h-12 rounded-full bg-primary px-6 font-semibold text-primary-foreground"
        >
          {t('error.retry')}
        </button>
      </div>
    </main>
  )
}
