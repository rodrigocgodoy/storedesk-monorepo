import { Button } from '@repo/ui/components/button'
import { Link } from '@tanstack/react-router'
import { Sparkles } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Panel } from '@/components/page'

/** The AI is off on this installation: say so, and point at what still works. */
export function AiOff({ compact = false }: { compact?: boolean }) {
  const { t } = useTranslation('assistant')
  return (
    <Panel
      data-testid="ai-off"
      className="grid justify-items-start gap-3 p-5"
      role="status"
    >
      <Sparkles aria-hidden className="size-5 text-muted-foreground" />
      <div className="grid gap-1">
        <h2 className="font-semibold text-sm">{t('off.title')}</h2>
        <p className="max-w-lg text-muted-foreground text-sm">
          {t(compact ? 'off.bodyShort' : 'off.body')}
        </p>
      </div>
      {!compact && (
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="secondary" className="press rounded-full">
            <Link to="/products">{t('off.products')}</Link>
          </Button>
          <Button asChild variant="secondary" className="press rounded-full">
            <Link to="/stock" search={{ tab: 'low' }}>
              {t('off.stock')}
            </Link>
          </Button>
          <Button asChild variant="secondary" className="press rounded-full">
            <Link to="/registers">{t('off.registers')}</Link>
          </Button>
        </div>
      )}
    </Panel>
  )
}
