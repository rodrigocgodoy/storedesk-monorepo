import type { PaperWidth } from '@repo/ui/lib/print-receipt'
import type { CSSProperties } from 'react'

/** What the paper of a return needs. No fiscal data. */
export interface ReturnReceiptData {
  store: {
    name: string
    legalName: string | null
    document: string | null
    phone: string | null
    address: string | null
  }
  saleCode: string
  createdAt: string
  refundMethod: 'CASH' | 'PIX' | 'CARD_REVERSAL'
  reason: string
  items: {
    description: string
    unit: string
    quantityMilli: number
    amountCents: number
    restock: boolean
  }[]
  totalCents: number
}

export interface ReturnReceiptLabels {
  title: string
  sale: (code: string) => string
  reason: string
  method: string
  methods: Record<ReturnReceiptData['refundMethod'], string>
  total: string
  damaged: string
  notFiscal: string
}

/** The receipt of a return, laid out like the sale receipt for 80 or 58 mm. */
export function ReturnReceiptSheet({
  data,
  labels,
  locale,
  formatCents,
  formatQuantity,
  paper = 80,
}: {
  data: ReturnReceiptData
  labels: ReturnReceiptLabels
  locale: string
  formatCents: (cents: number) => string
  formatQuantity: (quantityMilli: number) => string
  paper?: PaperWidth
}) {
  const when = new Intl.DateTimeFormat(locale, {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(data.createdAt))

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
      <p className="text-center font-bold">{labels.title}</p>
      <p className="flex justify-between gap-2">
        <span>{labels.sale(data.saleCode)}</span>
        <span className="whitespace-nowrap">{when}</span>
      </p>
      <hr className="my-2 border-black border-dashed" />
      <ul className="grid gap-1">
        {data.items.map(item => (
          <li
            key={`${item.description}-${item.quantityMilli}-${item.amountCents}`}
          >
            <span className="block">{item.description}</span>
            <span className="flex justify-between gap-2">
              <span className="whitespace-nowrap">
                {formatQuantity(item.quantityMilli)}
                {item.unit === 'KG' ? ' kg' : ''}
              </span>
              <span className="whitespace-nowrap">
                {formatCents(item.amountCents)}
              </span>
            </span>
            {!item.restock && <span className="block">{labels.damaged}</span>}
          </li>
        ))}
      </ul>
      <hr className="my-2 border-black border-dashed" />
      <p className="flex justify-between gap-2 font-bold text-sm">
        <span>{labels.total}</span>
        <span className="whitespace-nowrap">
          {formatCents(data.totalCents)}
        </span>
      </p>
      <p className="flex justify-between gap-2">
        <span>{labels.method}</span>
        <span>{labels.methods[data.refundMethod]}</span>
      </p>
      <p className="mt-1">
        {labels.reason}: {data.reason}
      </p>
      <p className="mt-3 text-center text-[10px]">{labels.notFiscal}</p>
    </article>
  )
}
