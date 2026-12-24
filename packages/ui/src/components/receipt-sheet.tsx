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
  subtotal: string
  total: string
  change: string
  notFiscal: string
  methods: Record<Method, string>
}

/** The receipt for a sale, laid out for an 80 mm printer. No fiscal data. */
export function ReceiptSheet({
  data,
  labels,
  locale,
  formatCents,
  formatQuantity,
}: {
  data: ReceiptData
  labels: ReceiptLabels
  locale: string
  formatCents: (cents: number) => string
  formatQuantity: (quantityMilli: number) => string
}) {
  const when = new Intl.DateTimeFormat(locale, {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(data.occurredAt))

  return (
    <article
      data-receipt
      className="receipt-sheet mx-auto w-[80mm] max-w-full bg-white p-4 font-mono text-[12px] text-black leading-snug"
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
              <span>{formatCents(item.totalCents)}</span>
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
      {data.itemDiscountCents + data.orderDiscountCents > 0 && (
        <p className="flex justify-between">
          <span>{labels.discounts}</span>
          <span>
            −{formatCents(data.itemDiscountCents + data.orderDiscountCents)}
          </span>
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
