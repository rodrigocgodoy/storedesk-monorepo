import {
  useCreateSaleReturn,
  useGetSale,
  useListCashSessions,
} from '@repo/api-client/hooks'
import { Button } from '@repo/ui/components/button'
import { Input } from '@repo/ui/components/input'
import { Label } from '@repo/ui/components/label'
import { Money } from '@repo/ui/components/money'
import {
  estimateRefundCents,
  parseReturnQuantity,
  type RefundMethod,
  refundMethodsFor,
  remainingMilli,
  returnFailure,
} from '@repo/ui/lib/sale-return'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { PILL } from '@/components/page'
import { SideSheet } from '@/components/side-sheet'
import { apiProblem } from '@/lib/api-error'
import { formatCents, formatQuantity } from '@/lib/money'

type Done = { total: number; handledBy: 'CASH_DRAWER' | 'MANUAL' }

/**
 * Takes items of a finished sale back (owner or manager: no PIN needed). The
 * request key is made once per open form, so a retry is the same return.
 */
export function SaleReturnSheet({
  saleId,
  open,
  onClose,
}: {
  saleId: string
  open: boolean
  onClose: () => void
}) {
  const { t } = useTranslation('backoffice')
  // The wording shared with the register lives in the `pos` namespace.
  const { t: tp } = useTranslation('pos')
  const tr = (key: string, options?: object) =>
    (tp as (key: string, options?: object) => string)(`returns.${key}`, options)
  const queryClient = useQueryClient()
  const id = useId()
  const sale = useGetSale(saleId, { query: { enabled: open } })
  const drawers = useListCashSessions(
    { status: 'OPEN', pageSize: 1 },
    { query: { enabled: open } },
  )
  const create = useCreateSaleReturn()
  const requestId = useRef<string>(crypto.randomUUID())
  const [quantities, setQuantities] = useState<Record<string, string>>({})
  const [restock, setRestock] = useState<Record<string, boolean>>({})
  const [method, setMethod] = useState<RefundMethod | null>(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<Done | null>(null)

  useEffect(() => {
    if (!open) return
    requestId.current = crypto.randomUUID()
    setQuantities({})
    setRestock({})
    setMethod(null)
    setReason('')
    setError(null)
    setDone(null)
  }, [open])

  const data = sale.data?.data
  const drawerOpen = (drawers.data?.data.items.length ?? 0) > 0
  const methods = data ? refundMethodsFor(data.payments, drawerOpen) : []
  const chosen =
    method && methods.includes(method) ? method : (methods[0] ?? null)
  const lines = (data?.items ?? []).map(item => {
    const remaining = remainingMilli(item)
    const text = quantities[item.id] ?? ''
    return {
      item,
      remaining,
      text,
      milli: parseReturnQuantity(text, item.unit),
    }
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
    !create.isPending

  async function submit() {
    if (!data || chosen === null || !ready) return
    setError(null)
    try {
      const { data: saved } = await create.mutateAsync({
        saleId: data.id,
        data: {
          clientRequestId: requestId.current,
          items: picked.map(line => ({
            saleItemId: line.item.id,
            quantityMilli: line.milli ?? 0,
            restock: restock[line.item.id] ?? true,
          })),
          refundMethod: chosen,
          reason: reason.trim(),
        },
      })
      setDone({ total: saved.totalCents, handledBy: saved.handledBy })
      await queryClient.invalidateQueries()
    } catch (caught) {
      const problem = apiProblem(caught)
      const failure = returnFailure({
        status: problem.status ?? 0,
        code: problem.code ?? '',
      })
      if (problem.code === 'demo_action_disabled') return
      setError(
        tr(`errors.${failure}`, {
          remaining: formatQuantity(problem.remainingMilli ?? 0),
          minutes: Math.ceil((problem.retryAfterSeconds ?? 60) / 60),
        }),
      )
      if (failure === 'exceedsSold') void sale.refetch()
    }
  }

  return (
    <SideSheet
      open={open}
      onClose={onClose}
      title={t('sales.returns.title', { code: data?.code ?? '' })}
      description={t('sales.returns.description')}
    >
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-5">
        {sale.isPending && (
          <p className="text-muted-foreground text-sm">{tr('loading')}</p>
        )}
        {sale.isError && (
          <p role="alert" className="text-destructive text-sm">
            {tr('errors.loadFailed')}
          </p>
        )}
        {done && (
          <div
            role="status"
            data-testid="return-summary"
            className="flex flex-col gap-3 rounded-lg bg-secondary p-4 text-sm"
          >
            <p className="font-semibold text-base">{tr('summary.title')}</p>
            <p className="tabular-nums">
              {tr('summary.total', { amount: formatCents(done.total) })}
            </p>
            {done.handledBy === 'MANUAL' ? (
              <p
                role="alert"
                data-testid="return-manual"
                className="rounded-md bg-warning/15 p-3 font-medium text-warning"
              >
                {tr('summary.manual')}
              </p>
            ) : (
              <p>{tr('summary.drawer')}</p>
            )}
            <Button type="button" className={PILL} onClick={onClose}>
              {tr('close')}
            </Button>
          </div>
        )}
        {data && !done && data.status !== 'COMPLETED' && (
          <p role="alert" className="text-destructive text-sm">
            {tr('errors.notCompleted')}
          </p>
        )}
        {data &&
          !done &&
          data.status === 'COMPLETED' &&
          lines.every(line => line.remaining === 0) && (
            <p className="text-muted-foreground text-sm">{tr('nothingLeft')}</p>
          )}
        {data &&
          !done &&
          data.status === 'COMPLETED' &&
          lines.some(line => line.remaining > 0) && (
            <form
              className="flex flex-col gap-4"
              onSubmit={event => {
                event.preventDefault()
                void submit()
              }}
            >
              <ul className="flex flex-col gap-2">
                {lines.map(({ item, remaining, text, milli }) => (
                  <li
                    key={item.id}
                    data-testid={`return-line-${item.id}`}
                    className="flex flex-col gap-2 rounded-lg border p-3"
                  >
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="font-medium text-sm">
                        {item.description}
                      </span>
                      <span className="whitespace-nowrap text-muted-foreground text-xs tabular-nums">
                        {tr('remaining', {
                          remaining: formatQuantity(remaining),
                          total: formatQuantity(item.quantityMilli),
                        })}
                      </span>
                    </div>
                    {remaining > 0 && (
                      <div className="flex flex-wrap items-center gap-3">
                        <Input
                          aria-label={tr('quantityOf', {
                            name: item.description,
                          })}
                          inputMode="decimal"
                          placeholder="0"
                          value={text}
                          aria-invalid={milli === null || milli > remaining}
                          onChange={event =>
                            setQuantities(previous => ({
                              ...previous,
                              [item.id]: event.target.value,
                            }))
                          }
                          className="w-24 text-right tabular-nums"
                        />
                        <label className="flex items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            aria-label={tr('restockOf', {
                              name: item.description,
                            })}
                            checked={restock[item.id] ?? true}
                            onChange={event =>
                              setRestock(previous => ({
                                ...previous,
                                [item.id]: event.target.checked,
                              }))
                            }
                            className="size-4"
                          />
                          {tr('restock')}
                        </label>
                        {milli !== null && milli > remaining && (
                          <span
                            role="alert"
                            className="text-destructive text-xs"
                          >
                            {tr('errors.exceedsSold', {
                              remaining: formatQuantity(remaining),
                            })}
                          </span>
                        )}
                        {milli === null && (
                          <span
                            role="alert"
                            className="text-destructive text-xs"
                          >
                            {tr('quantityInvalid')}
                          </span>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>

              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1 font-medium text-sm">
                  {tr('method')}
                </legend>
                {methods.length === 0 && (
                  <p className="text-muted-foreground text-sm">
                    {tr('noMethod')}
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
                      className="size-4"
                    />
                    {tr(`methods.${option}`)}
                  </label>
                ))}
                {!drawerOpen && (
                  <p className="text-muted-foreground text-xs">
                    {tr('noDrawer')}
                  </p>
                )}
              </fieldset>

              <div className="flex flex-col gap-2">
                <Label htmlFor={`${id}-reason`}>{tr('reason')}</Label>
                <Input
                  id={`${id}-reason`}
                  value={reason}
                  maxLength={200}
                  onChange={event => setReason(event.target.value)}
                />
              </div>

              <p className="flex justify-between gap-3 font-semibold text-sm">
                <span>{tr('estimate')}</span>
                <span className="whitespace-nowrap tabular-nums">
                  <Money cents={estimate} />
                </span>
              </p>
              {error && (
                <p
                  role="alert"
                  data-testid="return-error"
                  className="text-destructive text-sm"
                >
                  {error}
                </p>
              )}
              <Button type="submit" className={PILL} disabled={!ready}>
                {tr('submit')}
              </Button>
            </form>
          )}
      </div>
    </SideSheet>
  )
}
