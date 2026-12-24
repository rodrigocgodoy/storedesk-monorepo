import { authClient } from '@repo/utils/auth-client'
import { useTranslation } from 'react-i18next'
import { useOfflineOperator } from '@/hooks/use-operator'
import { useOutboxEntries } from '@/hooks/use-outbox'

/** Says whose queued sales are waiting for their operator to sign in. */
export function OtherOperatorsNotice({ storeId }: { storeId: string }) {
  const { t } = useTranslation('pos')
  const { pending } = useOutboxEntries(storeId)
  const { data: session } = authClient.useSession()
  const offline = useOfflineOperator()
  const userId = session?.user.id ?? offline?.userId

  const others = new Map<string, { name: string; count: number }>()
  for (const { operator } of pending) {
    if (!operator || !userId || operator.id === userId) continue
    const found = others.get(operator.id)
    if (found) found.count++
    else others.set(operator.id, { name: operator.name, count: 1 })
  }
  if (others.size === 0) return null

  return (
    <div
      role="status"
      data-testid="other-operators"
      className="pointer-events-none fixed inset-x-0 top-2 z-40 grid justify-items-center gap-1"
    >
      {[...others].map(([id, { name, count }]) => (
        <p
          key={id}
          className="rounded-full border border-warning/50 bg-card px-4 py-1.5 font-medium text-sm text-warning"
        >
          {t('outbox.waitingFor', { count, name })}
        </p>
      ))}
    </div>
  )
}
