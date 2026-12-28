import { formatCents } from '@repo/ui/lib/money'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { StoreMenu } from '@/components/sale/store-menu'
import { CentsInput } from '@/components/shared/cents-input'
import { ConnectionChip } from '@/components/shared/connection-chip'
import { Logo } from '@/components/shared/logo'
import { SignOutDialog } from '@/components/shared/sign-out-dialog'
import { useCashActions, useRegisters } from '@/hooks/use-cash-session'
import { useRole } from '@/hooks/use-role'
import { useSignOut } from '@/hooks/use-sign-out'
import { type ApiProblem, parseApiError } from '@/lib/api-error'
import { MAX_CASH_CENTS } from '@/lib/cash-limits'
import { closeNotice, useCloseNotice } from '@/lib/close-notice'

/** Shown instead of the sale screen while no cash session is open. */
export function OpenSession({ storeId }: { storeId: string }) {
  const { t, i18n } = useTranslation('pos')
  const { open } = useCashActions(storeId)
  const [float, setFloat] = useState<number | null>(0)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [registerId, setRegisterId] = useState('')
  const [holder, setHolder] = useState<ApiProblem['holder']>(null)
  const { canManage } = useRole()
  const leaving = useSignOut(storeId)
  const justClosed = useCloseNotice()
  const fieldId = useId()
  const previewId = useId()
  const registerFieldId = useId()
  // Once the default register was busy, the picker stays for this screen.
  const [picker, setPicker] = useState(false)
  const registers = useRegisters(storeId, picker)
  const tooHigh = float !== null && float > MAX_CASH_CENTS

  function submit() {
    if (float === null || tooHigh || open.isPending) return
    setError(null)
    setBusy(false)
    closeNotice.dismiss()
    open.mutate(
      { openingFloatCents: float, ...(registerId ? { registerId } : {}) },
      {
        onError: failure => {
          const problem = parseApiError(failure)
          const { code, network } = problem
          setHolder(problem.holder)
          setBusy(code === 'cash_register_busy')
          if (code === 'cash_register_busy') setPicker(true)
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
      },
    )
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
        <div className="flex items-center justify-between gap-3">
          <Logo />
          {/* Names the active store and lets an operator who belongs to
              several stores switch before opening a register there. */}
          <div data-testid="open-session-store">
            <StoreMenu storeId={storeId} locked={false} hasOpenSale={false} />
          </div>
        </div>
        {justClosed && (
          <div
            role="status"
            data-testid="register-closed"
            className="grid gap-1 rounded-md border bg-secondary p-4"
          >
            <p className="font-semibold">{t('cash.closedDone')}</p>
            <p className="text-muted-foreground text-sm">
              {t('cash.closedDoneHint')}
            </p>
          </div>
        )}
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
            aria-describedby={previewId}
          />
          <p
            id={previewId}
            aria-live="polite"
            className="font-normal text-muted-foreground text-sm"
          >
            {float === null
              ? t('cash.floatEmpty')
              : t('cash.floatPreview', { amount: formatCents(float) })}
          </p>
          {tooHigh && (
            <p role="alert" className="text-destructive">
              {t('cash.amountTooHigh', { max: formatCents(MAX_CASH_CENTS) })}
            </p>
          )}
        </div>
        {picker && registers.data && registers.data.length > 1 && (
          <div className="grid gap-2 font-medium text-sm">
            <label htmlFor={registerFieldId}>{t('cash.otherRegister')}</label>
            <select
              id={registerFieldId}
              value={registerId}
              onChange={event => setRegisterId(event.target.value)}
              className="h-12 w-full rounded-md border bg-card px-3 text-base outline-none focus:border-primary"
            >
              <option value="">—</option>
              {registers.data.map(item => (
                <option key={item.id} value={item.id}>
                  {t('cash.registerOption', {
                    code: item.code,
                    name: item.name,
                  })}
                </option>
              ))}
            </select>
          </div>
        )}
        {picker && registers.isError && (
          <p role="alert" className="text-destructive text-sm">
            {t('cash.registerOptionsFailed')}
          </p>
        )}
        {error && (
          <div role="alert" className="grid gap-1 text-destructive text-sm">
            <p>{error}</p>
            {busy && (
              <>
                {holder && (
                  <p>
                    {t(
                      holder.name
                        ? 'cash.registerBusyBy'
                        : 'cash.registerBusySince',
                      {
                        register: holder.registerCode,
                        name: holder.name,
                        when: new Date(holder.openedAt).toLocaleString(
                          i18n.resolvedLanguage,
                          {
                            day: '2-digit',
                            month: '2-digit',
                            hour: '2-digit',
                            minute: '2-digit',
                          },
                        ),
                      },
                    )}
                  </p>
                )}
                <p>
                  {t(
                    canManage
                      ? 'cash.registerBusyClose'
                      : 'cash.registerBusyHelp',
                  )}
                </p>
              </>
            )}
          </div>
        )}
        <button
          type="submit"
          disabled={float === null || tooHigh || open.isPending}
          className="press h-14 rounded-full bg-primary font-bold text-primary-foreground disabled:opacity-35"
        >
          {t('cash.open')}
        </button>
        <button
          type="button"
          disabled={leaving.busy}
          onClick={() => void leaving.request()}
          className="press h-11 rounded-full bg-secondary font-medium text-sm disabled:opacity-35"
        >
          {t('store.signOut')}
        </button>
        <ConnectionChip />
      </form>
      <SignOutDialog flow={leaving} />
    </main>
  )
}
