import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@repo/ui/components/dialog'
import { useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useDemoConfig } from '@/hooks/use-demo-config'

export type ApprovalReason =
  | 'discount'
  | 'stock'
  | 'cancel'
  | 'withdrawal'
  | 'return'
  | 'quickProduct'
  | null

interface ApprovalDialogProps {
  open: boolean
  reason: ApprovalReason
  /** The last PIN was wrong. */
  invalid?: boolean
  /** Seconds to wait after too many wrong PINs. */
  waitSeconds?: number
  pending?: boolean
  onSubmit: (pin: string) => void
  onCancel: () => void
}

/** Asks a manager or owner to type their approval PIN. */
export function ApprovalDialog({
  open,
  reason,
  invalid = false,
  waitSeconds = 0,
  pending = false,
  onSubmit,
  onCancel,
}: ApprovalDialogProps) {
  const { t } = useTranslation('pos')
  const [pin, setPin] = useState('')
  const [left, setLeft] = useState(waitSeconds)
  const id = useId()
  const demo = useDemoConfig()

  useEffect(() => {
    setLeft(waitSeconds)
    if (waitSeconds <= 0) return
    const timer = setInterval(
      () => setLeft(value => Math.max(0, value - 1)),
      1000,
    )
    return () => clearInterval(timer)
  }, [waitSeconds])

  useEffect(() => {
    if (!open) setPin('')
  }, [open])

  const valid = /^\d{4,8}$/.test(pin)

  return (
    <Dialog open={open} onOpenChange={next => !next && onCancel()}>
      <DialogContent className="max-w-sm gap-4 rounded-xl bg-card p-7">
        <DialogTitle className="font-semibold text-xl tracking-tight">
          {t('approval.title')}
        </DialogTitle>
        <DialogDescription className="text-muted-foreground">
          {t(`approval.reason.${reason ?? 'other'}`)}
        </DialogDescription>
        {demo?.managerPin && (
          <p
            data-testid="demo-pin-hint"
            className="rounded-md bg-secondary px-3 py-2 text-sm tabular-nums"
          >
            {t('demo.pinHint', { pin: demo.managerPin })}
          </p>
        )}
        <form
          className="grid gap-4"
          onSubmit={event => {
            event.preventDefault()
            if (valid && left === 0 && !pending) {
              onSubmit(pin)
              setPin('')
            }
          }}
        >
          <div className="grid gap-2 font-medium text-sm">
            <label htmlFor={id}>{t('approval.pin')}</label>
            <input
              id={id}
              type="password"
              inputMode="numeric"
              autoComplete="off"
              autoFocus
              maxLength={8}
              value={pin}
              onChange={event => setPin(event.target.value.replace(/\D/g, ''))}
              className="h-12 rounded-md border bg-card px-4 text-center text-xl tracking-[0.5em] outline-none focus:border-primary"
            />
          </div>
          {invalid && left === 0 && (
            <p role="alert" className="text-destructive text-sm">
              {t('approval.invalid')}
            </p>
          )}
          {left > 0 && (
            <p role="alert" className="text-sm text-warning">
              {left >= 60
                ? t('approval.waitMinutes', { minutes: Math.ceil(left / 60) })
                : t('approval.wait', { seconds: left })}
            </p>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="press h-12 flex-1 rounded-full bg-secondary font-semibold"
            >
              {t('approval.cancel')}
            </button>
            <button
              type="submit"
              disabled={!valid || left > 0 || pending}
              className="press h-12 flex-[2] rounded-full bg-primary font-bold text-primary-foreground disabled:opacity-35"
            >
              {t('approval.confirm')}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
