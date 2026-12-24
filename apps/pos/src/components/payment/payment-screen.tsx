import { formatQuantity } from '@repo/money/money'
import { Money } from '@repo/ui/components/money'
import { formatCents } from '@repo/ui/lib/money'
import { cn } from '@repo/ui/lib/utils'
import type { TFunction } from 'i18next'
import { ChevronLeft, Delete, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ApprovalDialog,
  type ApprovalReason,
} from '@/components/shared/approval-dialog'
import { ConnectionChip } from '@/components/shared/connection-chip'
import type { PosCashSession } from '@/hooks/use-cash-session'
import { useConnected } from '@/hooks/use-online-status'
import type { SaleDraft } from '@/hooks/use-sale-draft'
import {
  type CartLine,
  itemCount,
  lineLabel,
  lineTotalCents,
  saleTotals,
} from '@/lib/cart'
import { popDigit, pushDigits } from '@/lib/cents'
import { lastOperator } from '@/lib/offline-session'
import { enqueueSale } from '@/lib/outbox'
import type { PaidItem } from '@/lib/replay'
import {
  buildSaleBody,
  makePayment,
  type PayMethod,
  type PaymentEntry,
  paymentTotals,
} from '@/lib/sale'
import { reportSessionEnded } from '@/lib/session-ended'
import { type SavedSale, submitSale } from '@/lib/submit-sale'
import { StockDialog } from './stock-dialog'

const METHODS: {
  method: PayMethod
  key: 'cash' | 'pix' | 'debit' | 'credit'
  fkey: string
}[] = [
  { method: 'CASH', key: 'cash', fkey: 'F7' },
  { method: 'PIX', key: 'pix', fkey: 'F8' },
  { method: 'DEBIT_CARD', key: 'debit', fkey: 'F9' },
  { method: 'CREDIT_CARD', key: 'credit', fkey: 'F10' },
]
const KEY = {
  CASH: 'cash',
  PIX: 'pix',
  DEBIT_CARD: 'debit',
  CREDIT_CARD: 'credit',
} as const
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0']
const NOTES = [2000, 5000, 10000]

type Phase =
  | { kind: 'idle' }
  | { kind: 'sending' }
  | {
      kind: 'approval'
      reason: ApprovalReason
      override: boolean
      invalid?: boolean
      wait?: number
    }
  | { kind: 'stock'; names: string[] }

const ERRORS = [
  'sale_payment_mismatch',
  'sale_tendered_too_low',
  'sale_tendered_only_cash',
  'sale_discount_too_high',
  'sale_total_too_large',
  'sale_variant_not_found',
  'sale_variant_unavailable',
  'sale_request_id_reused',
] as const

function errorText(t: TFunction<'pos'>, code: string | null): string {
  const known = ERRORS.find(item => item === code)
  return known ? t(`payment.error.${known}`) : t('payment.error.generic')
}

/** A payment on screen: `uid` is only a stable list key. */
type LocalPayment = PaymentEntry & { uid: number }

interface PaymentScreenProps {
  storeId: string
  session: PosCashSession
  lines: CartLine[]
  orderDiscountCents: number
  draft: SaleDraft
  /** Owner or manager: may allow a sale without stock on their own. */
  canManage: boolean
  onBack: () => void
  /** New prices after `sale_price_changed`. */
  onReprice: (prices: Record<string, number>) => void
  onSessionClosed: () => void
  /** An earlier request had already sold these items. */
  onAlreadyPaid: (items: PaidItem[], message: string) => void
  onDone: (sale: SavedSale) => void
}

export function PaymentScreen({
  storeId,
  session,
  lines,
  orderDiscountCents,
  draft,
  canManage,
  onBack,
  onReprice,
  onSessionClosed,
  onAlreadyPaid,
  onDone,
}: PaymentScreenProps) {
  const { t } = useTranslation('pos')
  const online = useConnected()
  const totals = saleTotals(lines, orderDiscountCents)
  const [payments, setPayments] = useState<LocalPayment[]>([])
  const uid = useRef(0)
  const [method, setMethod] = useState<PayMethod>('CASH')
  const [entered, setEntered] = useState<number | null>(null)
  const [installments, setInstallments] = useState(1)
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' })
  const [notice, setNotice] = useState<string | null>(null)
  const busy = useRef(false)
  /** Why approval was asked: a wrong PIN must not change the explanation. */
  const approvalReason = useRef<ApprovalReason>(null)

  const summary = paymentTotals(totals.totalCents, payments)
  const shown = entered ?? summary.remainingCents
  const canSend = summary.remainingCents > 0 || payments.length > 0
  const prospectiveChange =
    method === 'CASH' ? Math.max(0, shown - summary.remainingCents) : 0
  const completes = shown >= summary.remainingCents
  const names = useMemo(
    () => new Map(lines.map(line => [line.variantId, line.name])),
    [lines],
  )

  async function attempt(
    list: PaymentEntry[],
    given: { approvalPin?: string; stockOverride?: boolean } = {},
  ) {
    if (busy.current) return
    // A product registered on the spot has no stock yet and its seller is
    // the owner/manager: no second "sell anyway" prompt.
    const extra =
      canManage && lines.some(line => line.quick)
        ? { ...given, stockOverride: true }
        : given
    busy.current = true
    setPhase({ kind: 'sending' })
    setNotice(null)
    try {
      const startedAt = new Date().toISOString()
      for (let tries = 0; tries < 5; tries++) {
        // Saved with the cart: retries, approvals and reloads reuse it.
        const current = draft.ensure()
        if (!navigator.onLine) {
          if (refusePixOffline(list)) return
          await saveOffline(current, list, startedAt)
          return
        }
        const outcome = await submitSale(
          buildSaleBody({
            clientRequestId: current.clientRequestId,
            code: current.code,
            cashSessionId: session.id,
            lines,
            orderDiscountCents,
            payments: list,
            ...extra,
          }),
        )
        if (outcome.kind === 'codeTaken') {
          draft.bumpCode()
          continue
        }
        if (outcome.kind === 'network') {
          // The server may or may not have it: the queue replays the same
          // request id, so a sale that did arrive is never doubled.
          if (refusePixOffline(list)) return
          await saveOffline(current, list, startedAt)
          return
        }
        if (outcome.kind === 'signedOut') {
          await saveOffline(current, list, startedAt)
          reportSessionEnded()
          return
        }
        handle(outcome, extra)
        return
      }
      setPhase({ kind: 'idle' })
      setNotice(t('payment.error.sale_code_taken'))
    } finally {
      busy.current = false
    }
  }

  /**
   * A Pix payment cannot wait in the queue: nobody can confirm it later. The
   * method is disabled once the connection chip turns offline, but the chip
   * can lag by a heartbeat, so a sale that is about to be queued is checked too.
   */
  function refusePixOffline(list: PaymentEntry[]) {
    if (!list.some(item => item.method === 'PIX')) return false
    setPhase({ kind: 'idle' })
    setNotice(t('payment.pixNeedsInternet'))
    return true
  }

  /** No connection: the sale is kept on this device and sent later. */
  async function saveOffline(
    current: { clientRequestId: string; code: string },
    list: PaymentEntry[],
    occurredAt: string,
  ) {
    const body = buildSaleBody({
      clientRequestId: current.clientRequestId,
      code: current.code,
      cashSessionId: session.id,
      lines,
      orderDiscountCents,
      payments: list,
      origin: 'OFFLINE_SYNC',
      occurredAt,
    })
    const changeCents = paymentTotals(totals.totalCents, list).changeCents
    const operator = lastOperator()
    try {
      await enqueueSale({
        id: current.clientRequestId,
        storeId,
        body,
        totalCents: totals.totalCents,
        changeCents,
        createdAt: occurredAt,
        receipt: {
          items: lines.map(line => ({
            description: lineLabel(line),
            unit: line.unit,
          })),
          storeName: operator?.storeName,
          registerCode: session.registerCode,
          operatorName: operator?.userName,
        },
        operator: operator
          ? { id: operator.userId, name: operator.userName }
          : undefined,
        state: 'pending',
      })
    } catch {
      // Nowhere to keep it: say so instead of pretending the sale is safe.
      setPhase({ kind: 'idle' })
      setNotice(t('payment.error.generic'))
      return
    }
    draft.renew()
    onDone({
      id: current.clientRequestId,
      code: current.code,
      totalCents: totals.totalCents,
      changeCents,
      hasStockConflict: false,
      replayed: false,
      queued: true,
    })
  }

  function handle(
    outcome: Awaited<ReturnType<typeof submitSale>>,
    extra: { approvalPin?: string; stockOverride?: boolean },
  ) {
    switch (outcome.kind) {
      case 'ok':
        draft.renew()
        if (outcome.sale.differs) {
          // An earlier request got through: do not treat this cart as paid.
          setPayments([])
          setEntered(null)
          setPhase({ kind: 'idle' })
          const message = t('payment.alreadySaved', {
            code: outcome.sale.code,
            total: formatCents(outcome.sale.totalCents),
          })
          setNotice(message)
          onAlreadyPaid(outcome.sale.items ?? [], message)
          return
        }
        onDone(outcome.sale)
        return
      case 'approval':
        approvalReason.current = (outcome.reason as ApprovalReason) ?? null
        setPhase({
          kind: 'approval',
          reason: approvalReason.current,
          override: extra.stockOverride === true || outcome.reason === 'stock',
        })
        return
      case 'invalidPin':
        setPhase({
          kind: 'approval',
          reason: approvalReason.current,
          override: extra.stockOverride === true,
          invalid: true,
        })
        return
      case 'rateLimited':
        setPhase({
          kind: 'approval',
          reason: approvalReason.current,
          override: extra.stockOverride === true,
          wait: outcome.retryAfterSeconds,
        })
        return
      case 'stock':
        setPhase({
          kind: 'stock',
          names: outcome.variantIds.map(id => names.get(id) ?? id),
        })
        return
      case 'priceChanged':
        // New prices mean a new total: start the payment over with a new id.
        draft.renew()
        onReprice(outcome.prices)
        setPayments([])
        setEntered(null)
        setPhase({ kind: 'idle' })
        setNotice(t('payment.priceChanged'))
        return
      case 'sessionClosed':
        setPhase({ kind: 'idle' })
        onSessionClosed()
        return
      default:
        setPhase({ kind: 'idle' })
        setNotice(
          outcome.kind === 'rejected'
            ? errorText(t, outcome.code)
            : t('payment.error.sale_code_taken'),
        )
    }
  }

  function askStockApproval() {
    approvalReason.current = 'stock'
    setPhase({ kind: 'approval', reason: 'stock', override: true })
  }

  function confirm() {
    if (phase.kind !== 'idle') return
    const entry = makePayment(method, shown, summary.remainingCents, {
      installments,
    })
    if (!entry) {
      if (payments.length > 0 && summary.remainingCents === 0)
        void attempt(payments)
      return
    }
    const list = [...payments, { ...entry, uid: uid.current++ }]
    setPayments(list)
    setEntered(null)
    if (paymentTotals(totals.totalCents, list).remainingCents === 0) {
      void attempt(list)
    }
  }

  function selectMethod(next: PayMethod) {
    if (next === 'PIX' && !online) return
    setMethod(next)
    setEntered(null)
  }

  // Keyboard: digits fill the keypad, F7-F10 pick the method, Ctrl/Cmd+Enter charges.
  const latest = useRef({ confirm, selectMethod, phase, entered })
  latest.current = { confirm, selectMethod, phase, entered }
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const now = latest.current
      if (now.phase.kind !== 'idle') return
      const target = event.target as HTMLElement
      if (target.closest('input, select, textarea, [role="dialog"]')) return
      const fIndex = ['F7', 'F8', 'F9', 'F10'].indexOf(event.key)
      const altIndex = event.altKey
        ? Number(event.code.replace('Digit', '')) - 1
        : -1
      if (fIndex >= 0 || (altIndex >= 0 && altIndex < 4)) {
        event.preventDefault()
        now.selectMethod(METHODS[fIndex >= 0 ? fIndex : altIndex].method)
      } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault()
        now.confirm()
      } else if (event.key === 'Escape') {
        onBack()
      } else if (event.key === 'Backspace') {
        setEntered(value => popDigit(value ?? 0))
      } else if (
        /^\d$/.test(event.key) &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey
      ) {
        setEntered(value => pushDigits(value ?? 0, event.key))
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onBack])

  const sending = phase.kind === 'sending'
  const locked = sending
  const label = completes
    ? t('payment.confirm', {
        amount: formatCents(
          Math.min(shown, summary.remainingCents) || summary.remainingCents,
        ),
      })
    : t('payment.addPart', { amount: formatCents(shown) })

  return (
    <main className="h-dvh overflow-hidden">
      <div className="grid h-full animate-panel grid-cols-[1.1fr_1fr]">
        <section className="relative flex min-h-0 flex-col bg-primary px-14 pt-8.5 pb-10 text-primary-foreground max-[1180px]:px-8.5 max-[1180px]:pt-7">
          <button
            type="button"
            onClick={onBack}
            disabled={locked}
            className="press flex h-10 items-center gap-2 self-start rounded-full bg-primary-foreground/8 pr-4 pl-2.5 font-semibold hover:bg-primary-foreground/15 disabled:opacity-50"
          >
            <ChevronLeft aria-hidden className="size-4" />
            {t('payment.back')}
          </button>
          <div className="absolute top-10 right-14 max-[1180px]:top-9 max-[1180px]:right-8.5">
            <ConnectionChip onAccent />
          </div>

          <p className="mt-auto font-medium text-md opacity-70">
            {t('payment.remaining')}
          </p>
          <p
            data-testid="remaining"
            className="my-2 whitespace-nowrap font-bold text-hero leading-none tracking-tighter"
          >
            <Money cents={summary.remainingCents} />
          </p>
          <p className="mb-auto text-md opacity-70">
            {t('payment.saleTotal', {
              items: t('cart.items', { count: itemCount(lines) }),
            })}{' '}
            · <Money cents={totals.totalCents} />
          </p>

          <div className="grid min-h-0 grid-cols-2 gap-7 max-[1180px]:grid-cols-1">
            <div>
              <h2 className="mb-1.5 font-semibold text-2xs uppercase tracking-widest opacity-70">
                {t('payment.payments')}
              </h2>
              {payments.length === 0 ? (
                <p className="flex justify-between border-primary-foreground/15 border-b py-2 text-sm opacity-70">
                  <span>{t('payment.noPayments')}</span>
                  <span aria-hidden>—</span>
                </p>
              ) : (
                <ul>
                  {payments.map(payment => (
                    <li
                      key={payment.uid}
                      className="flex items-center justify-between gap-2 border-primary-foreground/15 border-b py-2 text-sm"
                    >
                      <span>
                        {t(`payment.${KEY[payment.method]}`)}
                        {payment.installments && payment.installments > 1
                          ? ` ${payment.installments}x`
                          : ''}
                      </span>
                      <span className="flex items-center gap-2">
                        <strong>
                          <Money cents={payment.amountCents} />
                        </strong>
                        <button
                          type="button"
                          disabled={locked}
                          aria-label={t('payment.removePayment')}
                          onClick={() =>
                            setPayments(list =>
                              list.filter(item => item.uid !== payment.uid),
                            )
                          }
                          className="press grid size-8 place-items-center rounded-full hover:bg-primary-foreground/15 disabled:opacity-40"
                        >
                          <X aria-hidden className="size-3.5" />
                        </button>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="max-[1180px]:hidden">
              <h2 className="mb-1.5 font-semibold text-2xs uppercase tracking-widest opacity-70">
                {t('payment.items')}
              </h2>
              <ul className="max-h-42 overflow-auto">
                {lines.map(line => (
                  <li
                    key={line.variantId}
                    className="flex justify-between gap-3.5 border-primary-foreground/15 border-b py-2 text-sm"
                  >
                    <span className="min-w-0">
                      {formatQuantity(line.quantityMilli)}
                      {line.unit === 'KG' ? ' kg' : '×'} {lineLabel(line)}
                    </span>
                    <strong className="whitespace-nowrap">
                      <Money cents={lineTotalCents(line)} />
                    </strong>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <section className="flex min-h-0 flex-col gap-3.5 px-14 py-8.5 max-[1180px]:px-8.5 max-[1180px]:py-7">
          {notice && (
            <p
              role="alert"
              className="rounded-lg border border-warning/50 bg-warning/10 px-4 py-3 font-medium text-sm text-warning"
            >
              {notice}
            </p>
          )}
          <fieldset
            aria-label={t('payment.method')}
            disabled={locked}
            className="grid grid-cols-4 gap-1.5 rounded-full border bg-card p-1"
          >
            {METHODS.map(item => {
              const off = item.method === 'PIX' && !online
              return (
                <button
                  key={item.method}
                  type="button"
                  disabled={off}
                  aria-pressed={method === item.method}
                  onClick={() => selectMethod(item.method)}
                  className={cn(
                    'flex h-11.5 flex-col items-center justify-center rounded-full font-semibold text-muted-foreground leading-tight disabled:opacity-50',
                    method === item.method && 'bg-foreground text-background',
                  )}
                >
                  {t(`payment.${item.key}`)}
                  <span className="font-normal text-2xs opacity-70">
                    {off ? t('payment.needsInternet') : item.fkey}
                  </span>
                </button>
              )
            })}
          </fieldset>
          <div className="flex items-end justify-between gap-4">
            <div>
              <p className="text-muted-foreground text-sm">
                {t('payment.received')}
              </p>
              <p
                data-testid="received"
                className="font-semibold text-3xl leading-tight tracking-tighter"
              >
                <Money cents={shown} />
              </p>
            </div>
            {method === 'CREDIT_CARD' && (
              <label className="grid gap-1 text-muted-foreground text-xs">
                {t('payment.installments')}
                <select
                  value={installments}
                  onChange={event =>
                    setInstallments(Number(event.target.value))
                  }
                  className="h-10 rounded-md border bg-card px-3 text-foreground"
                >
                  {Array.from({ length: 12 }, (_, index) => index + 1).map(
                    n => (
                      <option key={n} value={n}>
                        {n}x
                      </option>
                    ),
                  )}
                </select>
              </label>
            )}
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={locked}
              onClick={() => setEntered(null)}
              className="press h-10 rounded-full bg-secondary px-4.5 font-semibold disabled:opacity-60"
            >
              {t('payment.exact')}
            </button>
            {method === 'CASH' &&
              NOTES.map(note => (
                <button
                  key={note}
                  type="button"
                  disabled={locked}
                  onClick={() => setEntered(note)}
                  className="press h-10 rounded-full bg-secondary px-4 font-semibold disabled:opacity-60"
                >
                  <Money cents={note} />
                </button>
              ))}
          </div>
          <p className="flex items-baseline justify-between rounded-lg border bg-card px-5 py-3">
            <span className="text-muted-foreground">{t('payment.change')}</span>
            <strong
              data-testid="change"
              className="font-semibold text-2xl text-success"
            >
              <Money cents={summary.changeCents + prospectiveChange} />
            </strong>
          </p>
          <div className="grid min-h-0 flex-1 grid-cols-3 gap-2">
            {KEYS.map(key => (
              <button
                key={key}
                type="button"
                disabled={locked}
                onClick={() => setEntered(value => pushDigits(value ?? 0, key))}
                className="press rounded-lg bg-card font-medium text-xl disabled:opacity-50"
              >
                {key}
              </button>
            ))}
            <button
              type="button"
              disabled={locked}
              aria-label={t('payment.erase')}
              onClick={() => setEntered(value => popDigit(value ?? 0))}
              className="press grid place-items-center rounded-lg bg-card disabled:opacity-50"
            >
              <Delete aria-hidden className="size-5" />
            </button>
          </div>
          <button
            type="button"
            disabled={sending || !canSend || totals.totalCents <= 0}
            onClick={confirm}
            className="press h-15.5 shrink-0 rounded-full bg-primary font-bold text-md text-primary-foreground disabled:opacity-35"
          >
            {sending ? t('payment.sending') : label}
          </button>
        </section>
      </div>

      <ApprovalDialog
        open={phase.kind === 'approval'}
        reason={phase.kind === 'approval' ? phase.reason : null}
        invalid={phase.kind === 'approval' && phase.invalid}
        waitSeconds={phase.kind === 'approval' ? (phase.wait ?? 0) : 0}
        onCancel={() => setPhase({ kind: 'idle' })}
        onSubmit={pin =>
          void attempt(payments, {
            approvalPin: pin,
            stockOverride: phase.kind === 'approval' ? phase.override : false,
          })
        }
      />
      <StockDialog
        open={phase.kind === 'stock'}
        names={phase.kind === 'stock' ? phase.names : []}
        canOverride={canManage}
        onCancel={() => setPhase({ kind: 'idle' })}
        onOverride={() =>
          canManage
            ? void attempt(payments, { stockOverride: true })
            : askStockApproval()
        }
      />
    </main>
  )
}
