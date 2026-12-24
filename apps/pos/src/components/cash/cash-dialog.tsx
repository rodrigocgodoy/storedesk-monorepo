import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@repo/ui/components/dialog'
import { formatCents } from '@repo/ui/lib/money'
import { cn } from '@repo/ui/lib/utils'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { ApprovalDialog } from '@/components/shared/approval-dialog'
import { CentsInput } from '@/components/shared/cents-input'
import { type PosCashSession, useCashActions } from '@/hooks/use-cash-session'
import { parseApiError } from '@/lib/api-error'
import { MAX_CASH_CENTS } from '@/lib/cash-limits'
import { closeNotice } from '@/lib/close-notice'

type Mode = 'SUPPLY' | 'WITHDRAWAL' | 'CLOSE'
const MODES: Mode[] = ['SUPPLY', 'WITHDRAWAL', 'CLOSE']

interface CashDialogProps {
  storeId: string
  session: PosCashSession
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Closing is refused while sales wait to be sent (set by the offline queue). */
  closeBlocked?: boolean
}

/**
 * Supply, withdrawal and blind close. The close never shows what the drawer
 * should hold: the cashier counts and types what is there.
 */
export function CashDialog({
  storeId,
  session,
  open,
  onOpenChange,
  closeBlocked = false,
}: CashDialogProps) {
  const { t } = useTranslation('pos')
  const { move, close } = useCashActions(storeId)
  const [mode, setMode] = useState<Mode>('SUPPLY')
  const [amount, setAmount] = useState<number | null>(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [closed, setClosed] = useState(false)
  const [confirming, setConfirming] = useState(false)
  /** The server asks for a manager PIN before this withdrawal. */
  const [approval, setApproval] = useState<{
    invalid?: boolean
    wait?: number
  } | null>(null)
  const amountId = useId()

  const isClose = mode === 'CLOSE'
  const pending = move.isPending || close.isPending
  const tooHigh = amount !== null && amount > MAX_CASH_CENTS
  const valid =
    amount !== null &&
    !tooHigh &&
    (isClose ? amount >= 0 : amount > 0 && reason.trim().length > 0)

  function reset(next: Mode) {
    setMode(next)
    setAmount(null)
    setReason('')
    setError(null)
    setConfirming(false)
    setApproval(null)
  }

  function fail(failure: unknown) {
    const { code, network, retryAfterSeconds } = parseApiError(failure)
    if (code === 'approval_required') return setApproval({})
    if (code === 'approval_invalid_pin') return setApproval({ invalid: true })
    if (code === 'approval_rate_limited') {
      return setApproval({ wait: retryAfterSeconds ?? 60 })
    }
    setApproval(null)
    setError(
      network
        ? t('cash.needsInternet')
        : code === 'cash_count_breakdown_mismatch'
          ? t('cash.countMismatch')
          : code === 'cash_withdrawal_above_drawer'
            ? t('cash.aboveDrawer')
            : t('cash.actionFailed'),
    )
  }

  function submit() {
    if (!valid || amount === null || pending) return
    setError(null)
    if (isClose) {
      // The close cannot be undone: read the counted total back first.
      if (!confirming) {
        setConfirming(true)
        return
      }
      close.mutate(
        { sessionId: session.id, countedCents: amount },
        {
          onSuccess: () => {
            setClosed(true)
            // The dialog goes away with the session: the opening screen
            // shows the confirmation.
            closeNotice.show()
          },
          onError: fail,
        },
      )
      return
    }
    sendMovement()
  }

  function sendMovement(pin?: string) {
    if (amount === null) return
    setError(null)
    move.mutate(
      {
        sessionId: session.id,
        type: mode as 'SUPPLY' | 'WITHDRAWAL',
        amountCents: amount,
        reason: reason.trim(),
        approval: pin ? { pin } : undefined,
      },
      {
        onSuccess: () => {
          toast.success(
            t(mode === 'SUPPLY' ? 'cash.supplied' : 'cash.withdrawn'),
          )
          reset(mode)
          onOpenChange(false)
        },
        onError: fail,
      },
    )
  }

  // Leaving the dialog (Esc, click outside, Ok) drops whatever was half done:
  // it must not reopen with the close confirmation armed.
  function changeOpen(next: boolean) {
    if (!next) {
      reset('SUPPLY')
      setClosed(false)
    }
    onOpenChange(next)
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent className="max-w-md gap-5 rounded-xl bg-card p-7">
        <DialogTitle className="font-semibold text-xl tracking-tight">
          {t(closed ? 'cash.closedDone' : 'cash.title', {
            register: session.registerCode,
          })}
        </DialogTitle>
        <DialogDescription className="text-muted-foreground">
          {closed
            ? t('cash.closedDoneHint')
            : session.openedBy
              ? t('cash.opened', { name: session.openedBy })
              : session.registerName}
        </DialogDescription>
        {closed ? (
          <button
            type="button"
            onClick={() => changeOpen(false)}
            className="press h-12 rounded-full bg-primary font-bold text-primary-foreground"
          >
            {t('cash.ok')}
          </button>
        ) : (
          <form
            onSubmit={event => {
              event.preventDefault()
              submit()
            }}
            className="grid gap-4"
          >
            <div
              role="tablist"
              className="grid grid-cols-3 gap-1 rounded-full border bg-background p-1"
            >
              {MODES.map(item => (
                <button
                  key={item}
                  type="button"
                  role="tab"
                  aria-selected={mode === item}
                  onClick={() => reset(item)}
                  className={cn(
                    'h-10 rounded-full font-semibold text-muted-foreground text-sm',
                    mode === item && 'bg-foreground text-background',
                  )}
                >
                  {t(`cash.mode.${item}`)}
                </button>
              ))}
            </div>
            <div className="grid gap-2 font-medium text-sm">
              <label htmlFor={amountId}>
                {t(isClose ? 'cash.counted' : 'cash.amount')}
              </label>
              <CentsInput
                key={mode}
                id={amountId}
                value={amount}
                onValueChange={value => {
                  setAmount(value)
                  setConfirming(false)
                  setError(null)
                }}
              />
              {tooHigh && (
                <p role="alert" className="text-destructive">
                  {t('cash.amountTooHigh', {
                    max: formatCents(MAX_CASH_CENTS),
                  })}
                </p>
              )}
            </div>
            {isClose ? (
              <p className="text-muted-foreground text-sm">
                {t('cash.blindHint')}
              </p>
            ) : (
              <label className="grid gap-2 font-medium text-sm">
                {t('cash.reason')}
                <input
                  value={reason}
                  maxLength={200}
                  onChange={event => setReason(event.target.value)}
                  className="h-12 rounded-md border bg-card px-4 outline-none focus:border-primary"
                />
              </label>
            )}
            {isClose && closeBlocked && (
              <p role="alert" className="text-sm text-warning">
                {t('cash.closeBlocked')}
              </p>
            )}
            {isClose && confirming && amount !== null && (
              <p role="status" className="font-medium text-sm">
                {t('cash.confirmCounted', { amount: formatCents(amount) })}
              </p>
            )}
            {error && (
              <p role="alert" className="text-destructive text-sm">
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={!valid || pending || (isClose && closeBlocked)}
              className="press h-12 rounded-full bg-primary font-bold text-primary-foreground disabled:opacity-35"
            >
              {t(
                !isClose
                  ? 'cash.confirmMove'
                  : confirming
                    ? 'cash.confirmCountedAction'
                    : 'cash.confirmClose',
              )}
            </button>
          </form>
        )}
      </DialogContent>
      <ApprovalDialog
        open={approval !== null}
        reason="withdrawal"
        invalid={approval?.invalid}
        waitSeconds={approval?.wait}
        pending={move.isPending}
        onSubmit={sendMovement}
        onCancel={() => setApproval(null)}
      />
    </Dialog>
  )
}
