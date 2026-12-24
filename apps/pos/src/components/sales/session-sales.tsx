import { cancelSale, listSales } from '@repo/api-client/hooks'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@repo/ui/components/dialog'
import { Money } from '@repo/ui/components/money'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ReceiptDialog } from '@/components/payment/receipt-dialog'
import { ReturnDialog } from '@/components/sales/return-dialog'
import { ApprovalDialog } from '@/components/shared/approval-dialog'
import { useOutboxEntries } from '@/hooks/use-outbox'
import { useRole } from '@/hooks/use-role'
import { parseApiError } from '@/lib/api-error'
import { type OutboxEntry, removeFromOutbox, updateOutbox } from '@/lib/outbox'

interface SessionSalesProps {
  sessionId: string
  storeId: string
  open: boolean
  onOpenChange: (open: boolean) => void
}

interface Refund {
  method: string
  amountCents: number
  handledBy: 'CASH_DRAWER' | 'MANUAL'
}

const CANCEL_ERRORS: Record<
  string,
  'alreadyCancelled' | 'hasReturns' | 'noSession'
> = {
  sale_already_cancelled: 'alreadyCancelled',
  sale_has_returns: 'hasReturns',
  sale_no_session_for_refund: 'noSession',
}

const METHOD = {
  CASH: 'cash',
  PIX: 'pix',
  DEBIT_CARD: 'debit',
  CREDIT_CARD: 'credit',
} as const

/** Sales of the open cash session: receipt and cancellation. */
export function SessionSales({
  sessionId,
  storeId,
  open,
  onOpenChange,
}: SessionSalesProps) {
  const { t, i18n } = useTranslation('pos')
  const queryClient = useQueryClient()
  const { canManage } = useRole()
  const reasonId = useId()
  const [receiptId, setReceiptId] = useState<string | null>(null)
  const [queuedReceipt, setQueuedReceipt] = useState<OutboxEntry | null>(null)
  const [discarding, setDiscarding] = useState<string | null>(null)
  const [cancelling, setCancelling] = useState<string | null>(null)
  const [returning, setReturning] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [refunds, setRefunds] = useState<Refund[] | null>(null)
  const [approval, setApproval] = useState<{
    invalid: boolean
    wait: number
  } | null>(null)

  const queue = useOutboxEntries(storeId)
  const sales = useQuery({
    queryKey: ['pos', 'session-sales', sessionId],
    enabled: open,
    queryFn: async () =>
      (await listSales({ cashSessionId: sessionId, pageSize: 100 })).data,
  })

  const time = new Intl.DateTimeFormat(i18n.language, {
    hour: '2-digit',
    minute: '2-digit',
  })

  function stopCancelling() {
    setCancelling(null)
    setReason('')
    setError(null)
    setApproval(null)
  }

  async function submit(pin?: string) {
    if (!cancelling || pending) return
    setPending(true)
    setError(null)
    try {
      const response = await cancelSale(cancelling, {
        reason: reason.trim(),
        ...(pin ? { approval: { pin } } : {}),
      })
      setRefunds(response.data.refunds as Refund[])
      stopCancelling()
      await queryClient.invalidateQueries({ queryKey: ['pos'] })
    } catch (caught) {
      const problem = parseApiError(caught)
      if (problem.code === 'approval_required') {
        setApproval({ invalid: false, wait: 0 })
      } else if (problem.code === 'approval_invalid_pin') {
        setApproval({ invalid: true, wait: 0 })
      } else if (problem.code === 'approval_rate_limited') {
        setApproval({ invalid: false, wait: problem.retryAfterSeconds ?? 30 })
      } else {
        setApproval(null)
        const key = problem.code ? CANCEL_ERRORS[problem.code] : undefined
        setError(
          problem.network
            ? t('sales.errors.network')
            : t(`sales.errors.${key ?? 'generic'}`),
        )
      }
    } finally {
      setPending(false)
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[88dvh] max-w-xl grid-rows-[auto_auto_minmax(0,1fr)] gap-3 overflow-hidden rounded-xl bg-card p-6">
          <DialogTitle className="font-semibold text-xl tracking-tight">
            {t('sales.title')}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {t('sales.title')}
          </DialogDescription>

          {refunds && (
            <div
              role="status"
              data-testid="refunds"
              className="grid gap-1 rounded-lg bg-secondary p-3 text-sm"
            >
              <p className="font-semibold">{t('sales.cancelled')}</p>
              {refunds.length === 0 && <p>{t('sales.noRefund')}</p>}
              {refunds.map(refund => (
                <p key={`${refund.method}-${refund.amountCents}`}>
                  {t(`payment.${METHOD[refund.method as keyof typeof METHOD]}`)}{' '}
                  <Money cents={refund.amountCents} />:{' '}
                  {refund.handledBy === 'CASH_DRAWER'
                    ? t('sales.refundDrawer')
                    : t('sales.refundManual')}
                </p>
              ))}
            </div>
          )}

          <div className="min-h-0 overflow-auto">
            {queue.entries.length > 0 && (
              <section className="mb-3 grid gap-2" data-testid="outbox">
                <h3 className="font-semibold text-sm">{t('outbox.title')}</h3>
                {queue.entries.map(entry => (
                  <div
                    key={entry.id}
                    className="grid gap-2 rounded-lg border border-warning/40 p-3"
                    data-testid={`queued-${entry.body.code}`}
                  >
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="font-semibold tabular-nums">
                        {entry.body.code}
                      </span>
                      <span className="font-bold tabular-nums">
                        <Money cents={entry.totalCents} />
                      </span>
                    </div>
                    {entry.state === 'pending' ? (
                      <div className="flex items-center gap-2">
                        <p className="flex-1 text-muted-foreground text-sm">
                          {t('outbox.waiting')}
                        </p>
                        <button
                          type="button"
                          onClick={() => setQueuedReceipt(entry)}
                          className="press h-9 rounded-full bg-secondary px-4 font-medium text-sm"
                        >
                          {t('receipt.view')}
                        </button>
                      </div>
                    ) : (
                      <>
                        <p role="alert" className="text-destructive text-sm">
                          {entry.problem?.code === 'sale_request_id_reused'
                            ? t('payment.error.sale_request_id_reused')
                            : entry.problem?.code === 'demo_quota_reached'
                              ? t('outbox.demoQuota')
                              : t('outbox.refused', {
                                  reason:
                                    entry.problem?.code ??
                                    entry.problem?.status ??
                                    '?',
                                })}
                        </p>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              void updateOutbox(entry.id, {
                                state: 'pending',
                                problem: undefined,
                              })
                            }
                            className="press h-9 flex-1 rounded-full bg-secondary font-medium text-sm"
                          >
                            {t('outbox.retry')}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              // A second tap: the sale is gone for good.
                              if (discarding !== entry.id) {
                                setDiscarding(entry.id)
                                return
                              }
                              void removeFromOutbox(entry.id)
                              setDiscarding(null)
                            }}
                            className="press h-9 flex-1 rounded-full bg-secondary font-medium text-destructive text-sm"
                          >
                            {t(
                              discarding === entry.id
                                ? 'outbox.discardConfirm'
                                : 'outbox.discard',
                            )}
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                ))}
              </section>
            )}
            {sales.isPending && (
              <p className="text-muted-foreground">{t('sales.loading')}</p>
            )}
            {sales.isError && (
              <p role="alert" className="text-destructive">
                {t('sales.failed')}
              </p>
            )}
            {sales.data && sales.data.items.length === 0 && (
              <p className="text-muted-foreground">{t('sales.empty')}</p>
            )}
            <ul className="grid gap-2">
              {sales.data?.items.map(sale => (
                <li
                  key={sale.id}
                  className="grid gap-2 rounded-lg border p-3"
                  data-testid={`sale-${sale.code}`}
                >
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-semibold tabular-nums">
                      {sale.code}
                    </span>
                    <span className="text-muted-foreground text-sm tabular-nums">
                      {time.format(new Date(sale.occurredAt))}
                    </span>
                    <span className="font-bold tabular-nums">
                      <Money cents={sale.totalCents} />
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {sale.status === 'CANCELLED' && (
                      <span className="rounded-full bg-destructive/10 px-2.5 py-0.5 text-destructive text-xs">
                        {t('sales.statusCancelled')}
                      </span>
                    )}
                    {sale.hasStockConflict && (
                      <span className="rounded-full bg-warning/15 px-2.5 py-0.5 text-warning text-xs">
                        {t('sales.stockConflict')}
                      </span>
                    )}
                    <span className="flex-1" />
                    <button
                      type="button"
                      onClick={() => setReceiptId(sale.id)}
                      className="press h-9 rounded-full bg-secondary px-4 font-medium text-sm"
                    >
                      {t('receipt.view')}
                    </button>
                    {sale.status === 'COMPLETED' && (
                      <button
                        type="button"
                        onClick={() => setReturning(sale.id)}
                        className="press h-9 rounded-full bg-secondary px-4 font-medium text-sm"
                      >
                        {t('returns.open')}
                      </button>
                    )}
                    {sale.status === 'COMPLETED' && (
                      <button
                        type="button"
                        onClick={() => {
                          setRefunds(null)
                          setCancelling(sale.id)
                        }}
                        className="press h-9 rounded-full bg-secondary px-4 font-medium text-destructive text-sm"
                      >
                        {t('sales.cancel')}
                      </button>
                    )}
                  </div>
                  {cancelling === sale.id && (
                    <form
                      className="grid gap-2"
                      onSubmit={event => {
                        event.preventDefault()
                        void submit()
                      }}
                    >
                      <label htmlFor={reasonId} className="font-medium text-sm">
                        {t('sales.reason')}
                      </label>
                      <input
                        id={reasonId}
                        value={reason}
                        maxLength={200}
                        onChange={event => setReason(event.target.value)}
                        className="h-11 rounded-md border bg-card px-3 outline-none focus:border-primary"
                      />
                      {!canManage && (
                        <p className="text-muted-foreground text-xs">
                          {t('sales.needsManager')}
                        </p>
                      )}
                      {error && (
                        <p role="alert" className="text-destructive text-sm">
                          {error}
                        </p>
                      )}
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={stopCancelling}
                          className="press h-11 flex-1 rounded-full bg-secondary font-semibold"
                        >
                          {t('sales.keep')}
                        </button>
                        <button
                          type="submit"
                          disabled={reason.trim().length === 0 || pending}
                          className="press h-11 flex-[2] rounded-full bg-destructive font-bold text-destructive-foreground disabled:opacity-35"
                        >
                          {t('sales.confirmCancel')}
                        </button>
                      </div>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </DialogContent>
      </Dialog>
      <ApprovalDialog
        open={approval !== null}
        reason="cancel"
        invalid={approval?.invalid}
        waitSeconds={approval?.wait}
        pending={pending}
        onSubmit={pin => void submit(pin)}
        onCancel={() => setApproval(null)}
      />
      <ReturnDialog
        saleId={returning}
        drawerOpen
        onClose={() => {
          setReturning(null)
          void queryClient.invalidateQueries({ queryKey: ['pos'] })
        }}
      />
      <ReceiptDialog
        saleId={receiptId}
        queued={queuedReceipt}
        onClose={() => {
          setReceiptId(null)
          setQueuedReceipt(null)
        }}
      />
    </>
  )
}
