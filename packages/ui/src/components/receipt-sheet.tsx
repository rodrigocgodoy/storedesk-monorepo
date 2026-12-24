import type { PaperWidth } from '@repo/ui/lib/print-receipt'
import type { CSSProperties } from 'react'

type Method = 'CASH' | 'PIX' | 'DEBIT_CARD' | 'CREDIT_CARD'

/** What `GET /sales/:saleId/receipt` returns, as far as the paper needs it. */
export interface ReceiptData {
  store: {
    name: string
    legalName: string | null
    document: string | null
    phone: string | null
    address: string | null
    footer: string | null
  }
  code: string
  status: 'COMPLETED' | 'CANCELLED'
  occurredAt: string
  registerCode: string
  cashierName: string
  items: {
    description: string
    unit: string
    quantityMilli: number
    unitPriceCents: number
    discountCents: number
    /** What the sale-wide discount took off this line (absent in old data). */
    orderDiscountShareCents?: number
    /** What the line is worth after both discounts. */
    totalCents: number
  }[]
  subtotalCents: number
  itemDiscountCents: number
  orderDiscountCents: number
  totalCents: number
  changeCents: number
  payments: {
    method: Method
    amountCents: number
    tenderedCents: number | null
    installments: number | null
  }[]
}

export interface ReceiptLabels {
  sale: (code: string) => string
  cancelled: string
  discount: string
  discounts: string
  orderDiscount: string
  subtotal: string
  total: string
  change: string
  notFiscal: string
  methods: Record<Method, string>
}

/**
 * Quantity × unit price, as on the shelf: the lines add up to the subtotal and
 * every discount shows on its own row. The stored line total already has the
 * sale-wide discount spread over it, so that share is added back.
 */
const lineGross = (item: ReceiptData['items'][number]) =>
  item.totalCents + (item.orderDiscountShareCents ?? 0) + item.discountCents

/** The receipt for a sale, laid out for an 80 mm printer. No fiscal data. */
export function ReceiptSheet({
  data,
  labels,
  locale,
  formatCents,
  formatQuantity,
  paper = 80,
}: {
  data: ReceiptData
  labels: ReceiptLabels
  locale: string
  formatCents: (cents: number) => string
  formatQuantity: (quantityMilli: number) => string
  /** Roll width the sheet is laid out for. */
  paper?: PaperWidth
}) {
  const when = new Intl.DateTimeFormat(locale, {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(data.occurredAt))

  return (
    <article
      data-receipt
      style={{ '--receipt-paper': `${paper}mm` } as CSSProperties}
      className="receipt-sheet mx-auto w-[var(--receipt-paper)] max-w-full bg-white p-4 font-mono text-[12px] text-black leading-snug"
    >
      <header className="grid justify-items-center text-center">
        <strong className="text-sm">{data.store.name}</strong>
        {data.store.legalName && <span>{data.store.legalName}</span>}
        {data.store.document && <span>{data.store.document}</span>}
        {data.store.address && <span>{data.store.address}</span>}
        {data.store.phone && <span>{data.store.phone}</span>}
      </header>
      <hr className="my-2 border-black border-dashed" />
      <p className="flex justify-between">
        <span>{labels.sale(data.code)}</span>
        <span>{when}</span>
      </p>
      <p className="flex justify-between">
        <span>{data.registerCode}</span>
        <span>{data.cashierName}</span>
      </p>
      {data.status === 'CANCELLED' && (
        <p className="mt-1 text-center font-bold">{labels.cancelled}</p>
      )}
      <hr className="my-2 border-black border-dashed" />
      <ul className="grid gap-1">
        {data.items.map(item => (
          <li
            key={`${item.description}-${item.unitPriceCents}-${item.quantityMilli}`}
          >
            <span className="block">{item.description}</span>
            <span className="flex justify-between">
              <span>
                {formatQuantity(item.quantityMilli)}
                {item.unit === 'KG' ? ' kg' : ''} ×{' '}
                {formatCents(item.unitPriceCents)}
              </span>
              <span>{formatCents(lineGross(item))}</span>
            </span>
            {item.discountCents > 0 && (
              <span className="flex justify-between">
                <span>{labels.discount}</span>
                <span>−{formatCents(item.discountCents)}</span>
              </span>
            )}
          </li>
        ))}
      </ul>
      <hr className="my-2 border-black border-dashed" />
      <p className="flex justify-between">
        <span>{labels.subtotal}</span>
        <span>{formatCents(data.subtotalCents)}</span>
      </p>
      {data.itemDiscountCents > 0 && (
        <p className="flex justify-between">
          <span>{labels.discounts}</span>
          <span>−{formatCents(data.itemDiscountCents)}</span>
        </p>
      )}
      {data.orderDiscountCents > 0 && (
        <p className="flex justify-between">
          <span>{labels.orderDiscount}</span>
          <span>−{formatCents(data.orderDiscountCents)}</span>
        </p>
      )}
      <p className="flex justify-between font-bold text-sm">
        <span>{labels.total}</span>
        <span>{formatCents(data.totalCents)}</span>
      </p>
      <hr className="my-2 border-black border-dashed" />
      {data.payments.map(payment => (
        <p
          key={`${payment.method}-${payment.amountCents}-${payment.tenderedCents ?? ''}`}
          className="flex justify-between"
        >
          <span>
            {labels.methods[payment.method]}
            {(payment.installments ?? 0) > 1 ? ` ${payment.installments}x` : ''}
          </span>
          <span>
            {formatCents(payment.tenderedCents ?? payment.amountCents)}
          </span>
        </p>
      ))}
      {data.changeCents > 0 && (
        <p className="flex justify-between">
          <span>{labels.change}</span>
          <span>{formatCents(data.changeCents)}</span>
        </p>
      )}
      {data.store.footer && (
        <p className="mt-3 text-center">{data.store.footer}</p>
      )}
      <p className="mt-3 text-center text-[10px]">{labels.notFiscal}</p>
    </article>
  )
}
