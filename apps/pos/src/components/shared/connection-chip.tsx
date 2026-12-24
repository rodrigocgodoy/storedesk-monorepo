import { cn } from '@repo/ui/lib/utils'
import { useTranslation } from 'react-i18next'
import { useConnected } from '@/hooks/use-online-status'
import { useOutboxCount, useSyncing } from '@/hooks/use-outbox'
import { Crossfade } from './crossfade'

export function ConnectionChip({ onAccent }: { onAccent?: boolean }) {
  const { t } = useTranslation('pos')
  // Offline when the browser says so, or when the API stopped answering.
  const online = useConnected()
  const queued = useOutboxCount()
  const sending = useSyncing()

  return (
    <div
      role="status"
      className={cn(
        'flex items-center gap-2.5 whitespace-nowrap font-medium text-xs',
        !onAccent && 'rounded-md border bg-card p-3',
        !onAccent && !online && 'border-warning/40',
      )}
    >
      <span
        aria-hidden
        className={cn(
          'size-2 shrink-0 rounded-full transition-colors duration-[var(--motion-fade)]',
          onAccent
            ? 'bg-primary-foreground'
            : online
              ? 'bg-success shadow-[0_0_0_4px] shadow-success/15'
              : 'bg-warning shadow-[0_0_0_4px] shadow-warning/15',
        )}
      />
      <Crossfade
        showSecond={!online}
        first={
          queued > 0
            ? t(sending ? 'connection.sending' : 'connection.queued', {
                count: queued,
              })
            : t('connection.online')
        }
        second={
          queued > 0
            ? t('connection.offlineQueue', { count: queued })
            : t('connection.offline')
        }
      />
    </div>
  )
}
