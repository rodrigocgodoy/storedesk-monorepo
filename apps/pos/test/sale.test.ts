import { describe, expect, it } from 'vitest'
import { parseApiError } from '@/lib/api-error'
import {
  buildSaleBody,
  formatSaleCode,
  makePayment,
  paymentTotals,
} from '@/lib/sale'
import { classifySaleError } from '@/lib/submit-sale'

describe('payments', () => {
  it('caps card at what is left and gives change only on cash', () => {
    expect(makePayment('DEBIT_CARD', 9000, 5990)).toMatchObject({
      amountCents: 5990,
    })
    expect(makePayment('DEBIT_CARD', 9000, 5990)).not.toHaveProperty(
      'tenderedCents',
    )
    expect(makePayment('CASH', 10000, 5990)).toEqual({
      method: 'CASH',
      amountCents: 5990,
      tenderedCents: 10000,
    })
    expect(makePayment('CASH', 0, 5990)).toBeNull()
    expect(makePayment('CASH', 100, 0)).toBeNull()
  })

  it('totals to the cent with several payments and change', () => {
    const cash = makePayment('CASH', 5000, 9999)
    const card = makePayment('CREDIT_CARD', 99999, 4999, { installments: 2 })
    expect(cash && card).toBeTruthy()
    const list = [cash, card].flatMap(item => (item ? [item] : []))
    expect(paymentTotals(9999, list)).toEqual({
      paidCents: 9999,
      remainingCents: 0,
      changeCents: 0,
    })
    expect(
      paymentTotals(9999, [
        { method: 'CASH', amountCents: 9999, tenderedCents: 10000 },
      ]).changeCents,
    ).toBe(1)
  })
})

describe('buildSaleBody', () => {
  const base = {
    clientRequestId: '5e3b9c6e-2c4a-4f5f-9d6a-1b7f2d8e0a11',
    code: 'CX1-000007',
    cashSessionId: 's1',
    lines: [
      {
        variantId: 'v1',
        name: 'x',
        color: null,
        size: null,
        variantName: 'x',
        unit: 'UNIT' as const,
        priceCents: 1000,
        stockMilli: 9000,
        quantityMilli: 2000,
        discountCents: 150,
        imageUrl: null,
      },
    ],
    orderDiscountCents: 0,
    payments: [],
  }

  it('sends only what the server needs and omits empty optionals', () => {
    const body = buildSaleBody(base)
    expect(body).toEqual({
      clientRequestId: base.clientRequestId,
      code: 'CX1-000007',
      origin: 'ONLINE',
      cashSessionId: 's1',
      items: [
        {
          variantId: 'v1',
          quantityMilli: 2000,
          unitPriceCents: 1000,
          discountCents: 150,
        },
      ],
      payments: [],
    })
  })

  it('adds the approval and the stock override only when asked', () => {
    const body = buildSaleBody({
      ...base,
      approvalPin: '4821',
      stockOverride: true,
      orderDiscountCents: 99_999,
    })
    expect(body).toMatchObject({
      stockOverride: true,
      approval: { pin: '4821' },
      orderDiscountCents: 1850,
    })
  })

  it('formats the sale code safely', () => {
    expect(formatSaleCode('CX 1/é', 42)).toBe('CX1-000042')
    expect(formatSaleCode('', 7)).toBe('PDV-000007')
  })
})

describe('classifySaleError', () => {
  const kind = (status: number, data: Record<string, unknown>) =>
    classifySaleError(parseApiError({ response: { status, data } }))

  it('maps each server code to one action', () => {
    expect(kind(403, { code: 'approval_required', reason: 'stock' })).toEqual({
      kind: 'approval',
      reason: 'stock',
    })
    expect(kind(403, { code: 'approval_invalid_pin' })).toEqual({
      kind: 'invalidPin',
    })
    expect(
      kind(429, { code: 'approval_rate_limited', retryAfterSeconds: 30 }),
    ).toEqual({ kind: 'rateLimited', retryAfterSeconds: 30 })
    expect(
      kind(409, { code: 'stock_insufficient', variants: [{ variantId: 'a' }] }),
    ).toEqual({ kind: 'stock', variantIds: ['a'] })
    expect(
      kind(409, {
        code: 'sale_price_changed',
        variants: [{ variantId: 'a', currentPriceCents: 700 }],
      }),
    ).toEqual({ kind: 'priceChanged', prices: { a: 700 } })
    expect(kind(409, { code: 'sale_code_taken' })).toEqual({
      kind: 'codeTaken',
    })
    expect(kind(422, { code: 'cash_session_closed' })).toEqual({
      kind: 'sessionClosed',
    })
    expect(classifySaleError(parseApiError(new Error('offline')))).toEqual({
      kind: 'network',
    })
    expect(kind(422, { code: 'sale_payment_mismatch' })).toMatchObject({
      kind: 'rejected',
      code: 'sale_payment_mismatch',
    })
  })
})
