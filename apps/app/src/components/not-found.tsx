import { Button } from '@repo/ui/components/button'
import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

/** An address that matches no screen, with a way back. */
export function NotFound() {
  const { t } = useTranslation('backoffice')

  return (
    <main className="grid min-h-[60vh] flex-1 place-items-center p-8">
      <div className="grid max-w-md justify-items-start gap-4">
        <span className="flex size-9 items-center justify-center rounded-sm bg-primary font-[650] text-md text-primary-foreground">
          S
        </span>
        <h1 className="font-[640] text-xl tracking-[-0.03em]">
          {t('notFound.title')}
        </h1>
        <p className="text-muted-foreground text-sm">{t('notFound.body')}</p>
        <Button asChild className="press h-[38px] rounded-full px-4">
          <Link to="/dashboard">{t('notFound.back')}</Link>
        </Button>
      </div>
    </main>
  )
}
