import type { CartLine } from './cart'
import { saleTotals } from './cart'

export type PayMethod = 'CASH' | 'PIX' | 'DEBIT_CARD' | 'CREDIT_CARD'

export interface PaymentEntry {
  method: PayMethod
  amountCents: number
  /** Cash only: what the customer handed over. */
  tenderedCents?: number
  installments?: number
  authorizationCode?: string
}

export interface PaymentTotals {
  paidCents: number
  remainingCents: number
  /** Change to give back: tendered minus what was applied, cash only. */
  changeCents: number
}

export function paymentTotals(
  totalCents: number,
  payments: PaymentEntry[],
): PaymentTotals {
  const paidCents = payments.reduce((sum, item) => sum + item.amountCents, 0)
  const changeCents = payments.reduce(
    (sum, item) =>
      sum +
      Math.max(0, (item.tenderedCents ?? item.amountCents) - item.amountCents),
    0,
  )
  return {
    paidCents,
    remainingCents: Math.max(0, totalCents - paidCents),
    changeCents,
  }
}

/**
 * Turns what the cashier typed into a payment. Cash can be more than what is
 * left (the rest is change); every other method is capped at what is left.
 */
export function makePayment(
  method: PayMethod,
  enteredCents: number,
  remainingCents: number,
  options: { installments?: number } = {},
): PaymentEntry | null {
  if (remainingCents <= 0 || enteredCents <= 0) return null
  const amountCents = Math.min(enteredCents, remainingCents)
  if (method === 'CASH') {
    return { method, amountCents, tenderedCents: enteredCents }
  }
  const entry: PaymentEntry = {
    method,
    amountCents,
    // A simulated terminal: a real integration replaces this code.
    authorizationCode: `SIM${String(amountCents).padStart(6, '0').slice(-6)}`,
  }
  if (method === 'CREDIT_CARD') entry.installments = options.installments ?? 1
  return entry
}

export interface SaleBodyInput {
  clientRequestId: string
  code: string
  cashSessionId: string
  lines: CartLine[]
  orderDiscountCents: number
  payments: PaymentEntry[]
  origin?: 'ONLINE' | 'OFFLINE_SYNC'
  occurredAt?: string
  stockOverride?: boolean
  approvalPin?: string
}

/** The exact request body for `POST /sales`; resends reuse it untouched. */
export function buildSaleBody(input: SaleBodyInput) {
  const totals = saleTotals(input.lines, input.orderDiscountCents)
  return {
    clientRequestId: input.clientRequestId,
    code: input.code,
    origin: input.origin ?? ('ONLINE' as const),
    cashSessionId: input.cashSessionId,
    ...(input.occurredAt ? { occurredAt: input.occurredAt } : {}),
    items: input.lines.map(line => ({
      variantId: line.variantId,
      quantityMilli: line.quantityMilli,
      unitPriceCents: line.priceCents,
      ...(line.discountCents > 0 ? { discountCents: line.discountCents } : {}),
    })),
    ...(totals.orderDiscountCents > 0
      ? { orderDiscountCents: totals.orderDiscountCents }
      : {}),
    payments: input.payments.map(payment => ({
      method: payment.method,
      amountCents: payment.amountCents,
      ...(payment.tenderedCents !== undefined
        ? { tenderedCents: payment.tenderedCents }
        : {}),
      ...(payment.installments !== undefined
        ? { installments: payment.installments }
        : {}),
      ...(payment.authorizationCode
        ? { authorizationCode: payment.authorizationCode }
        : {}),
    })),
    ...(input.stockOverride ? { stockOverride: true } : {}),
    ...(input.approvalPin ? { approval: { pin: input.approvalPin } } : {}),
  }
}

export type SaleBody = ReturnType<typeof buildSaleBody>

/** Sale number shown on the receipt: register code plus a 6-digit sequence. */
export function formatSaleCode(registerCode: string, sequence: number): string {
  const prefix = registerCode.replace(/[^A-Za-z0-9._-]/g, '').slice(0, 20)
  return `${prefix || 'PDV'}-${String(sequence).padStart(6, '0')}`
}
