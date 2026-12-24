import { createSaleReturn, getSale } from '@repo/api-client/hooks'
import { formatQuantity } from '@repo/money/money'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@repo/ui/components/dialog'
import { Money } from '@repo/ui/components/money'
import { formatCents } from '@repo/ui/lib/money'
import {
  estimateRefundCents,
  parseReturnQuantity,
  type RefundMethod,
  refundMethodsFor,
  remainingMilli,
  returnFailure,
} from '@repo/ui/lib/sale-return'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  type PrintableReturn,
  ReturnReceiptDialog,
} from '@/components/sales/return-receipt-dialog'
import { ApprovalDialog } from '@/components/shared/approval-dialog'
import { useConnected } from '@/hooks/use-online-status'
import { useRole } from '@/hooks/use-role'
import { parseApiError } from '@/lib/api-error'

interface ReturnDialogProps {
  /** The sale to take items back from; null keeps the dialog closed. */
  saleId: string | null
  /** The drawer of this register is open, so cash can leave it. */
  drawerOpen: boolean
  onClose: () => void
}

type Done = { handledBy: 'CASH_DRAWER' | 'MANUAL'; receipt: PrintableReturn }

/**
 * Takes items of a finished sale back: quantity and "back to stock" per line,
 * how the money goes back and why. It needs the server (no offline queue); a
 * cashier needs the manager PIN.
 */
export function ReturnDialog({
  saleId,
  drawerOpen,
  onClose,
}: ReturnDialogProps) {
  const { t } = useTranslation('pos')
  const connected = useConnected()
  const { canManage } = useRole()
  const queryClient = useQueryClient()
  const id = useId()
  const requestId = useRef<string>(crypto.randomUUID())
  const [quantities, setQuantities] = useState<Record<string, string>>({})
  const [restock, setRestock] = useState<Record<string, boolean>>({})
  const [method, setMethod] = useState<RefundMethod | null>(null)
  const [reason, setReason] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [approval, setApproval] = useState<{
    invalid: boolean
    wait: number
  } | null>(null)
  const [done, setDone] = useState<Done | null>(null)
  const [printing, setPrinting] = useState<PrintableReturn | null>(null)

  const sale = useQuery({
    queryKey: ['pos', 'sale', saleId],
    enabled: saleId !== null && connected,
    queryFn: async () => (await getSale(saleId ?? '')).data,
  })

  // One form, one request key: a retry of the same form is the same return.
  useEffect(() => {
    if (saleId === null) return
    requestId.current = crypto.randomUUID()
    setQuantities({})
    setRestock({})
    setMethod(null)
    setReason('')
    setError(null)
    setApproval(null)
    setDone(null)
  }, [saleId])

  const data = sale.data
  const methods = data ? refundMethodsFor(data.payments, drawerOpen) : []
  const chosen =
    method && methods.includes(method) ? method : (methods[0] ?? null)

  const lines = (data?.items ?? []).map(item => {
    const remaining = remainingMilli(item)
    const text = quantities[item.id] ?? ''
    const milli = parseReturnQuantity(text, item.unit)
    return { item, remaining, text, milli }
  })
  const picked = lines.filter(line => (line.milli ?? 0) > 0)
  const invalid = lines.some(
    line => line.milli === null || line.milli > line.remaining,
  )
  const estimate = picked.reduce(
    (sum, line) => sum + estimateRefundCents(line.item, line.milli ?? 0),
    0,
  )
  const ready =
    picked.length > 0 &&
    !invalid &&
    chosen !== null &&
    reason.trim().length > 0 &&
    !pending

  function wording(code: ReturnType<typeof returnFailure>, remaining?: number) {
    return t(`returns.errors.${code}`, {
      remaining: formatQuantity(remaining ?? 0),
    })
  }

  async function submit(pin?: string) {
    if (!data || !ready || chosen === null) return
    setPending(true)
    setError(null)
    try {
      const { data: saved } = await createSaleReturn(data.id, {
        clientRequestId: requestId.current,
        items: picked.map(line => ({
          saleItemId: line.item.id,
          quantityMilli: line.milli ?? 0,
          restock: restock[line.item.id] ?? true,
        })),
        refundMethod: chosen,
        reason: reason.trim(),
        ...(pin ? { approval: { pin } } : {}),
      })
      setApproval(null)
      const byItem = new Map(data.items.map(item => [item.id, item]))
      setDone({
        handledBy: saved.handledBy,
        receipt: {
          saleId: data.id,
          saleCode: data.code,
          createdAt: saved.createdAt,
          refundMethod: saved.refundMethod,
          reason: saved.reason,
          totalCents: saved.totalCents,
          items: saved.items.map(item => ({
            description: byItem.get(item.saleItemId)?.description ?? '',
            unit: byItem.get(item.saleItemId)?.unit ?? 'UNIT',
            quantityMilli: item.quantityMilli,
            amountCents: item.amountCents,
            restock: item.restock,
          })),
        },
      })
      await queryClient.invalidateQueries({ queryKey: ['pos'] })
    } catch (caught) {
      const problem = parseApiError(caught)
      const failure = returnFailure(problem)
      if (failure === 'approvalRequired') {
        setApproval({ invalid: false, wait: 0 })
      } else if (failure === 'invalidPin') {
        setApproval({ invalid: true, wait: 0 })
      } else if (failure === 'rateLimited') {
        setApproval({ invalid: false, wait: problem.retryAfterSeconds ?? 30 })
      } else {
        setApproval(null)
        const left = problem.remainingMilli ?? undefined
        setError(wording(failure, left))
        if (failure === 'exceedsSold') {
          // The sale moved on (another return): show what is left now.
          void sale.refetch()
        }
      }
    } finally {
      setPending(false)
    }
  }

  const time = (iso: string) =>
    new Intl.DateTimeFormat(undefined, {
      dateStyle: 'short',
      timeStyle: 'short',
    }).format(new Date(iso))

  return (
    <>
      <Dialog open={saleId !== null} onOpenChange={next => !next && onClose()}>
        <DialogContent className="max-h-[92dvh] max-w-xl grid-rows-[auto_auto_minmax(0,1fr)] gap-3 overflow-hidden rounded-xl bg-card p-6">
          <DialogTitle className="font-semibold text-xl tracking-tight">
            {t('returns.title', { code: data?.code ?? '' })}
          </DialogTitle>
          <DialogDescription className="text-muted-foreground text-sm">
            {t('returns.hint')}
          </DialogDescription>
          <div className="min-h-0 overflow-auto">
            {!connected && (
              <p
                role="alert"
                data-testid="returns-offline"
                className="rounded-lg bg-warning/15 p-3 text-sm text-warning"
              >
                {t('returns.needsConnection')}
              </p>
            )}
            {connected && sale.isPending && (
              <p className="text-muted-foreground">{t('returns.loading')}</p>
            )}
            {connected && sale.isError && (
              <p role="alert" className="text-destructive">
                {t('returns.errors.loadFailed')}
              </p>
            )}

            {done && (
              <div
                role="status"
                data-testid="return-summary"
                className="grid gap-3 rounded-lg bg-secondary p-4 text-sm"
              >
                <p className="font-semibold text-base">
                  {t('returns.summary.title')}
                </p>
                <p className="tabular-nums">
                  {t('returns.summary.total', {
                    amount: formatCents(done.receipt.totalCents),
                  })}
                </p>
                <ul className="grid gap-1">
                  {done.receipt.items.map(item => (
                    <li
                      key={`${item.description}-${item.amountCents}`}
                      className="flex justify-between gap-3"
                    >
                      <span>
                        {formatQuantity(item.quantityMilli)}
                        {item.unit === 'KG' ? ' kg' : ''} × {item.description}
                        {!item.restock && ` (${t('returns.summary.damaged')})`}
                      </span>
                      <span className="whitespace-nowrap tabular-nums">
                        <Money cents={item.amountCents} />
                      </span>
                    </li>
                  ))}
                </ul>
                {done.handledBy === 'MANUAL' ? (
                  <p
                    role="alert"
                    data-testid="return-manual"
                    className="rounded-md bg-warning/15 p-3 font-medium text-warning"
                  >
                    {t('returns.summary.manual')}
                  </p>
                ) : (
                  <p>{t('returns.summary.drawer')}</p>
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setPrinting(done.receipt)}
                    className="press h-11 flex-1 rounded-full bg-secondary font-semibold"
                  >
                    {t('returns.summary.print')}
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="press h-11 flex-1 rounded-full bg-primary font-bold text-primary-foreground"
                  >
                    {t('returns.close')}
                  </button>
                </div>
              </div>
            )}

            {connected && data && !done && (
              <form
                className="grid gap-4"
                onSubmit={event => {
                  event.preventDefault()
                  void submit()
                }}
              >
                {data.returns.length > 0 && (
                  <section data-testid="past-returns" className="grid gap-1">
                    <h3 className="font-semibold text-sm">
                      {t('returns.past')}
                    </h3>
                    {data.returns.map(past => (
                      <div
                        key={past.id}
                        className="flex items-center justify-between gap-3 text-sm"
                      >
                        <span className="text-muted-foreground">
                          {time(past.createdAt)} · {past.reason}
                        </span>
                        <span className="whitespace-nowrap font-medium tabular-nums">
                          <Money cents={past.totalCents} />
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setPrinting({
                              saleId: data.id,
                              saleCode: data.code,
                              createdAt: past.createdAt,
                              refundMethod: past.refundMethod,
                              reason: past.reason,
                              totalCents: past.totalCents,
                              items: past.items.map(item => {
                                const line = data.items.find(
                                  candidate => candidate.id === item.saleItemId,
                                )
                                return {
                                  description: line?.description ?? '',
                                  unit: line?.unit ?? 'UNIT',
                                  quantityMilli: item.quantityMilli,
                                  amountCents: item.amountCents,
                                  restock: item.restock,
                                }
                              }),
                            })
                          }
                          className="press h-8 rounded-full bg-secondary px-3 text-xs"
                        >
                          {t('returns.reprint')}
                        </button>
                      </div>
                    ))}
                  </section>
                )}

                {data.status !== 'COMPLETED' ? (
                  <p role="alert" className="text-destructive text-sm">
                    {wording('notCompleted')}
                  </p>
                ) : lines.every(line => line.remaining === 0) ? (
                  <p className="text-muted-foreground text-sm">
                    {t('returns.nothingLeft')}
                  </p>
                ) : (
                  <>
                    <ul className="grid gap-2">
                      {lines.map(({ item, remaining, text, milli }) => (
                        <li
                          key={item.id}
                          data-testid={`return-line-${item.id}`}
                          className="grid gap-2 rounded-lg border p-3"
                        >
                          <div className="flex items-baseline justify-between gap-3">
                            <span className="font-medium">
                              {item.description}
                            </span>
                            <span className="whitespace-nowrap text-muted-foreground text-xs tabular-nums">
                              {t('returns.remaining', {
                                remaining: formatQuantity(remaining),
                                total: formatQuantity(item.quantityMilli),
                              })}
                            </span>
                          </div>
                          {remaining > 0 && (
                            <div className="flex flex-wrap items-center gap-3">
                              <input
                                aria-label={t('returns.quantityOf', {
                                  name: item.description,
                                })}
                                inputMode="decimal"
                                placeholder="0"
                                value={text}
                                aria-invalid={
                                  milli === null || milli > remaining
                                }
                                onChange={event =>
                                  setQuantities(previous => ({
                                    ...previous,
                                    [item.id]: event.target.value,
                                  }))
                                }
                                className="h-11 w-24 rounded-md border bg-card px-3 text-right tabular-nums outline-none focus:border-primary aria-[invalid=true]:border-destructive"
                              />
                              <label className="flex items-center gap-2 text-sm">
                                <input
                                  type="checkbox"
                                  aria-label={t('returns.restockOf', {
                                    name: item.description,
                                  })}
                                  checked={restock[item.id] ?? true}
                                  onChange={event =>
                                    setRestock(previous => ({
                                      ...previous,
                                      [item.id]: event.target.checked,
                                    }))
                                  }
                                  className="size-5"
                                />
                                {t('returns.restock')}
                              </label>
                              {milli !== null && milli > remaining && (
                                <span
                                  role="alert"
                                  className="text-destructive text-xs"
                                >
                                  {wording('exceedsSold', remaining)}
                                </span>
                              )}
                              {milli === null && (
                                <span
                                  role="alert"
                                  className="text-destructive text-xs"
                                >
                                  {t('returns.quantityInvalid')}
                                </span>
                              )}
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>

                    <fieldset className="grid gap-2">
                      <legend className="mb-1 font-medium text-sm">
                        {t('returns.method')}
                      </legend>
                      {methods.length === 0 && (
                        <p className="text-muted-foreground text-sm">
                          {t('returns.noMethod')}
                        </p>
                      )}
                      {methods.map(option => (
                        <label
                          key={option}
                          className="flex items-center gap-2 text-sm"
                        >
                          <input
                            type="radio"
                            name={`${id}-method`}
                            checked={chosen === option}
                            onChange={() => setMethod(option)}
                            className="size-5"
                          />
                          {t(`returns.methods.${option}`)}
                        </label>
                      ))}
                      {!drawerOpen && (
                        <p className="text-muted-foreground text-xs">
                          {t('returns.noDrawer')}
                        </p>
                      )}
                    </fieldset>

                    <div className="grid gap-2">
                      <label
                        htmlFor={`${id}-reason`}
                        className="font-medium text-sm"
                      >
                        {t('returns.reason')}
                      </label>
                      <input
                        id={`${id}-reason`}
                        value={reason}
                        maxLength={200}
                        onChange={event => setReason(event.target.value)}
                        className="h-11 rounded-md border bg-card px-3 outline-none focus:border-primary"
                      />
                    </div>

                    <p className="flex justify-between gap-3 font-semibold">
                      <span>{t('returns.estimate')}</span>
                      <span className="whitespace-nowrap tabular-nums">
                        <Money cents={estimate} />
                      </span>
                    </p>
                    {!canManage && (
                      <p className="text-muted-foreground text-xs">
                        {t('returns.needsManager')}
                      </p>
                    )}
                    {error && (
                      <p
                        role="alert"
                        data-testid="return-error"
                        className="text-destructive text-sm"
                      >
                        {error}
                      </p>
                    )}
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={onClose}
                        className="press h-11 flex-1 rounded-full bg-secondary font-semibold"
                      >
                        {t('returns.close')}
                      </button>
                      <button
                        type="submit"
                        disabled={!ready}
                        className="press h-11 flex-[2] rounded-full bg-primary font-bold text-primary-foreground disabled:opacity-35"
                      >
                        {t('returns.submit')}
                      </button>
                    </div>
                  </>
                )}
              </form>
            )}
          </div>
        </DialogContent>
      </Dialog>
      <ApprovalDialog
        open={approval !== null}
        reason="return"
        invalid={approval?.invalid}
        waitSeconds={approval?.wait}
        pending={pending}
        onSubmit={pin => void submit(pin)}
        onCancel={() => setApproval(null)}
      />
      <ReturnReceiptDialog value={printing} onClose={() => setPrinting(null)} />
    </>
  )
}
