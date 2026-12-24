import { useTranslation } from 'react-i18next'
import { useDemoMode } from '@/hooks/use-demo-config'

/** What a closed action says in the demo: a short, visible hint. */
export function DemoOff({ className }: { className?: string }) {
  const { t } = useTranslation('demo')
  if (!useDemoMode()) return null
  return (
    <p
      data-testid="demo-off"
      className={className ?? 'text-muted-foreground text-sm'}
    >
      {t('actionDisabled')}
    </p>
  )
}
