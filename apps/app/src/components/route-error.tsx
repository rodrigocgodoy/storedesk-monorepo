import { Button } from '@repo/ui/components/button'
import { type ErrorComponentProps, useRouter } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

/** What any screen shows when it cannot load (API down, bad answer). */
export function RouteError({ reset }: ErrorComponentProps) {
  const { t } = useTranslation('backoffice')
  const router = useRouter()

  return (
    <main className="grid min-h-[60vh] flex-1 place-items-center p-8">
      <div role="alert" className="grid max-w-md justify-items-start gap-4">
        <span className="flex size-9 items-center justify-center rounded-sm bg-primary font-[650] text-md text-primary-foreground">
          S
        </span>
        <h1 className="font-[640] text-xl tracking-[-0.03em]">
          {t('error.title')}
        </h1>
        <p className="text-muted-foreground text-sm">{t('error.body')}</p>
        <Button
          autoFocus
          className="press h-[38px] rounded-full px-4"
          onClick={() => {
            reset()
            void router.invalidate()
          }}
        >
          {t('error.retry')}
        </Button>
      </div>
    </main>
  )
}
