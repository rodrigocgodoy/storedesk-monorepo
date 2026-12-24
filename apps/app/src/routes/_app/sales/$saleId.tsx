import { useGetSale } from '@repo/api-client/hooks'
import { Button } from '@repo/ui/components/button'
import { Money } from '@repo/ui/components/money'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@repo/ui/components/table'
import { cn } from '@repo/ui/lib/utils'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ChevronLeft, Undo2 } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EmptyState,
  ErrorState,
  Page,
  PageHead,
  Panel,
  PILL,
  TableSkeleton,
  TD,
  TH,
  TR,
} from '@/components/page'
import { RoleGate } from '@/components/role-gate'
import { ReceiptButton } from '@/components/sales/receipt-button'
import { ReviewForm } from '@/components/sales/review-form'
import { SaleReturnSheet } from '@/components/sales/sale-return-sheet'
import { SaleTags } from '@/components/sales/sale-tags'
import { apiProblem } from '@/lib/api-error'
import { useDateFormat } from '@/lib/dates'
import { formatCents, formatQuantity } from '@/lib/money'

export const Route = createFileRoute('/_app/sales/$saleId')({
  component: SaleRoute,
})

function SaleRoute() {
  const { saleId } = Route.useParams()
  return (
    <RoleGate allow="manager">
      <SalePage saleId={saleId} />
    </RoleGate>
  )
}

function Total({
  label,
  cents,
  strong,
}: {
  label: string
  cents: number
  strong?: boolean
}) {
  return (
    <div
      className={cn('flex justify-between gap-3', strong && 'font-semibold')}
    >
      <dt className={cn(!strong && 'text-muted-foreground')}>{label}</dt>
      <dd className="tabular-nums">
        <Money cents={cents} />
      </dd>
    </div>
  )
}

export function SalePage({ saleId }: { saleId: string }) {
  const { t } = useTranslation('backoffice')
  const { t: tp } = useTranslation('pos')
  const format = useDateFormat()
  const query = useGetSale(saleId)
  const [returning, setReturning] = useState(false)
  const sale = query.data?.data

  const back = (
    <Link
      to="/sales"
      className="mb-1 inline-flex items-center gap-1 text-muted-foreground text-xs hover:text-foreground"
    >
      <ChevronLeft aria-hidden className="size-3.5" />
      {t('sales.title')}
    </Link>
  )

  if (query.isError) {
    return (
      <Page>
        <PageHead title={t('sales.title')} back={back} />
        <Panel>
          {apiProblem(query.error).status === 404 ? (
            <EmptyState message={t('sales.notFound')} />
          ) : (
            <ErrorState onRetry={() => query.refetch()} />
          )}
        </Panel>
      </Page>
    )
  }

  if (!sale) {
    return (
      <Page>
        <Panel>
          <TableSkeleton />
        </Panel>
      </Page>
    )
  }

  const discount = sale.itemDiscountCents + sale.orderDiscountCents

  return (
    <Page>
      <PageHead
        title={t('sales.detailTitle', { code: sale.code })}
        subtitle={`${format.dateTime(sale.occurredAt)} · ${sale.cashierName} · ${t(`sales.origin.${sale.origin}`)}`}
        back={back}
      >
        <SaleTags sale={sale} />
        {sale.status === 'COMPLETED' && (
          <Button
            type="button"
            variant="outline"
            className={PILL}
            onClick={() => setReturning(true)}
          >
            <Undo2 aria-hidden className="size-4" />
            {t('sales.returns.open')}
          </Button>
        )}
        <ReceiptButton saleId={sale.id} />
      </PageHead>
      <SaleReturnSheet
        saleId={sale.id}
        open={returning}
        onClose={() => setReturning(false)}
      />

      <div className="grid items-start gap-4 min-[1180px]:grid-cols-[1fr_320px]">
        <div className="flex min-w-0 flex-col gap-4">
          <Panel>
            <Table>
              <TableHeader>
                <TableRow className={TR}>
                  <TableHead className={TH}>
                    {t('sales.columns.item')}
                  </TableHead>
                  <TableHead className={cn(TH, 'text-right')}>
                    {t('sales.columns.quantity')}
                  </TableHead>
                  <TableHead className={cn(TH, 'text-right')}>
                    {t('sales.columns.unitPrice')}
                  </TableHead>
                  <TableHead className={cn(TH, 'text-right')}>
                    {t('sales.columns.discount')}
                  </TableHead>
                  <TableHead className={cn(TH, 'text-right')}>
                    {t('sales.columns.total')}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sale.items.map(item => (
                  <TableRow key={item.id} className={TR}>
                    <TableCell className={cn(TD, 'whitespace-normal')}>
                      {item.description}
                    </TableCell>
                    <TableCell className={cn(TD, 'text-right tabular-nums')}>
                      {formatQuantity(item.quantityMilli)}
                      {item.unit === 'KG' && ' kg'}
                      {item.returnedQuantityMilli > 0 && (
                        <span
                          data-testid={`returned-${item.id}`}
                          className="block whitespace-nowrap text-warning text-xs"
                        >
                          {t('sales.returns.returned', {
                            quantity: `${formatQuantity(item.returnedQuantityMilli)}${item.unit === 'KG' ? ' kg' : ''}`,
                          })}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className={cn(TD, 'text-right tabular-nums')}>
                      <Money cents={item.unitPriceCents} />
                    </TableCell>
                    <TableCell className={cn(TD, 'text-right tabular-nums')}>
                      {item.discountCents + item.orderDiscountShareCents > 0
                        ? formatCents(
                            item.discountCents + item.orderDiscountShareCents,
                          )
                        : '—'}
                    </TableCell>
                    <TableCell className={cn(TD, 'text-right tabular-nums')}>
                      <Money cents={item.totalCents} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Panel>

          <Panel className="p-4">
            <h2 className="mb-2 font-semibold text-sm">
              {t('sales.payments')}
            </h2>
            <ul className="flex flex-col gap-1.5 text-sm">
              {sale.payments.map(payment => (
                <li key={payment.id} className="flex justify-between gap-3">
                  <span>
                    {t(`paymentMethods.${payment.method}`)}
                    {payment.installments > 1 && ` ${payment.installments}x`}
                    {payment.authorizationCode && (
                      <span className="text-muted-foreground">
                        {' · '}
                        {payment.authorizationCode}
                      </span>
                    )}
                  </span>
                  <span className="tabular-nums">
                    <Money cents={payment.amountCents} />
                  </span>
                </li>
              ))}
            </ul>
          </Panel>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <Panel className="p-4">
            <dl className="flex flex-col gap-1.5 text-sm">
              <Total label={t('sales.subtotal')} cents={sale.subtotalCents} />
              {discount > 0 && (
                <Total label={t('sales.columns.discount')} cents={-discount} />
              )}
              <Total
                label={t('sales.columns.total')}
                cents={sale.totalCents}
                strong
              />
              {sale.changeCents > 0 && (
                <Total label={t('sales.change')} cents={sale.changeCents} />
              )}
            </dl>
          </Panel>

          {sale.returns.length > 0 && (
            <Panel className="flex flex-col gap-3 p-4 text-sm">
              <h2 className="font-semibold">{t('sales.returns.list')}</h2>
              <ul data-testid="returns-list" className="flex flex-col gap-3">
                {sale.returns.map(entry => (
                  <li key={entry.id} className="flex flex-col gap-1">
                    <div className="flex justify-between gap-3">
                      <span className="text-muted-foreground">
                        {format.dateTime(entry.createdAt)} ·{' '}
                        {tp(
                          `returns.methods.${entry.refundMethod}` as 'returns.title',
                        )}
                      </span>
                      <span className="whitespace-nowrap font-medium tabular-nums">
                        <Money cents={entry.totalCents} />
                      </span>
                    </div>
                    <p>{t('sales.returns.reason', { reason: entry.reason })}</p>
                    <ul className="text-muted-foreground text-xs">
                      {entry.items.map(line => {
                        const original = sale.items.find(
                          item => item.id === line.saleItemId,
                        )
                        return (
                          <li key={line.id}>
                            {formatQuantity(line.quantityMilli)}
                            {original?.unit === 'KG' && ' kg'} ×{' '}
                            {original?.description}
                          </li>
                        )
                      })}
                    </ul>
                  </li>
                ))}
              </ul>
            </Panel>
          )}

          {sale.status === 'CANCELLED' && (
            <Panel className="p-4 text-sm">
              <h2 className="mb-1 font-semibold">{t('sales.cancellation')}</h2>
              {sale.cancelledAt && (
                <p className="text-muted-foreground">
                  {format.dateTime(sale.cancelledAt)}
                </p>
              )}
              <p>{sale.cancelReason}</p>
            </Panel>
          )}

          {!!sale.reviewReasons?.length && (
            <Panel className="flex flex-col gap-3 p-4 text-sm">
              <h2 className="font-semibold">{t('sales.review.heading')}</h2>
              <ul className="flex flex-col gap-2">
                {sale.reviewReasons.map(reason => (
                  <li key={reason}>
                    <p className="font-medium">
                      {t(`sales.reasons.${reason}`)}
                    </p>
                    <p className="text-muted-foreground text-xs">
                      {t(`sales.reasonHelp.${reason}`)}
                    </p>
                  </li>
                ))}
              </ul>
              {sale.reviewedAt ? (
                <div className="border-border border-t pt-3">
                  <p className="text-muted-foreground text-xs">
                    {t('sales.review.by', {
                      name: sale.reviewedByName ?? '—',
                      when: format.dateTime(sale.reviewedAt),
                    })}
                  </p>
                  <p className="break-words">
                    {sale.reviewNote || t('sales.review.noNote')}
                  </p>
                </div>
              ) : (
                <ReviewForm saleId={sale.id} />
              )}
            </Panel>
          )}
        </div>
      </div>
    </Page>
  )
}
