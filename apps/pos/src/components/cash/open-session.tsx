import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CentsInput } from '@/components/shared/cents-input'
import { ConnectionChip } from '@/components/shared/connection-chip'
import { Logo } from '@/components/shared/logo'
import { useCashActions } from '@/hooks/use-cash-session'
import { parseApiError } from '@/lib/api-error'

/** Shown instead of the sale screen while no cash session is open. */
export function OpenSession({ storeId }: { storeId: string }) {
  const { t } = useTranslation('pos')
  const { open } = useCashActions(storeId)
  const [float, setFloat] = useState<number | null>(0)
  const [error, setError] = useState<string | null>(null)
  const fieldId = useId()

  function submit() {
    if (float === null || open.isPending) return
    setError(null)
    open.mutate(float, {
      onError: failure => {
        const { code, network } = parseApiError(failure)
        setError(
          network
            ? t('cash.needsInternet')
            : code === 'cash_register_busy'
              ? t('cash.registerBusy')
              : code === 'cash_session_already_open'
                ? t('cash.alreadyOpen')
                : t('cash.openFailed'),
        )
      },
    })
  }

  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <form
        onSubmit={event => {
          event.preventDefault()
          submit()
        }}
        className="grid w-full max-w-md animate-panel gap-5 rounded-xl border bg-card p-8"
      >
        <Logo />
        <div className="grid gap-1.5">
          <h1 className="font-semibold text-2xl tracking-tight">
            {t('cash.closedTitle')}
          </h1>
          <p className="text-muted-foreground">{t('cash.closedHint')}</p>
        </div>
        <div className="grid gap-2 font-medium text-sm">
          <label htmlFor={fieldId}>{t('cash.openingFloat')}</label>
          <CentsInput
            autoFocus
            value={float}
            onValueChange={setFloat}
            id={fieldId}
          />
        </div>
        {error && (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={float === null || open.isPending}
          className="press h-14 rounded-full bg-primary font-bold text-primary-foreground disabled:opacity-35"
        >
          {t('cash.open')}
        </button>
        <ConnectionChip />
      </form>
    </main>
  )
}
