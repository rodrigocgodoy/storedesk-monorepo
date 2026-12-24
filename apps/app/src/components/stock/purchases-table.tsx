import type { ListPurchases200 } from '@repo/api-client/models'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@repo/ui/components/table'
import { cn } from '@repo/ui/lib/utils'
import { useTranslation } from 'react-i18next'
import { TD, TH, TR } from '@/components/page'
import { formatCents } from '@/lib/money'
import { openPurchaseDetail } from '@/stores/modals/open-modals'

export type PurchaseSummary = ListPurchases200['items'][number]

/** Who registered the purchase, when the API says so. */
export function registeredBy(purchase: object): string | undefined {
  const name = (purchase as { receivedByName?: string | null }).receivedByName
  return name || undefined
}

/** Received goods, newest first. Owner and manager only: it shows costs. */
export function PurchasesTable({
  purchases,
}: {
  purchases: PurchaseSummary[]
}) {
  const { t, i18n } = useTranslation('backoffice')
  const date = new Intl.DateTimeFormat(i18n.resolvedLanguage, {
    dateStyle: 'short',
    timeStyle: 'short',
  })
  // The API does not send who registered a purchase yet; the column appears as
  // soon as it does (`receivedByName`).
  const showAuthor = purchases.some(purchase => registeredBy(purchase))
  const num = cn(TD, 'whitespace-nowrap text-right')
  const numHead = cn(TH, 'text-right')

  return (
    <Table>
      <TableHeader>
        <TableRow className="border-border">
          <TableHead className={TH}>
            {t('stock.purchases.columns.date')}
          </TableHead>
          <TableHead className={TH}>
            {t('stock.purchases.columns.supplier')}
          </TableHead>
          <TableHead className={TH}>
            {t('stock.purchases.columns.invoice')}
          </TableHead>
          {showAuthor && (
            <TableHead className={TH}>
              {t('stock.purchases.columns.registeredBy')}
            </TableHead>
          )}
          <TableHead className={numHead}>
            {t('stock.purchases.columns.items')}
          </TableHead>
          <TableHead className={numHead}>
            {t('stock.purchases.columns.total')}
          </TableHead>
          <TableHead className={TH}>
            <span className="sr-only">{t('stock.purchases.detail.open')}</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {purchases.map(purchase => (
          <TableRow key={purchase.id} className={TR}>
            <TableCell className={cn(TD, 'whitespace-nowrap')}>
              {date.format(new Date(purchase.receivedAt ?? purchase.createdAt))}
            </TableCell>
            <TableCell className={TD}>
              <span className="block max-w-[260px] truncate font-medium">
                {purchase.supplierName ?? t('stock.purchases.noSupplier')}
              </span>
            </TableCell>
            <TableCell className={TD}>
              {purchase.invoiceNumber ?? '—'}
            </TableCell>
            {showAuthor && (
              <TableCell className={TD}>
                <span className="block max-w-[160px] truncate">
                  {registeredBy(purchase) ?? '—'}
                </span>
              </TableCell>
            )}
            <TableCell className={num}>
              {t('stock.purchases.items', { count: purchase.itemsCount })}
            </TableCell>
            <TableCell className={cn(num, 'font-semibold')}>
              {formatCents(purchase.totalCents)}
            </TableCell>
            <TableCell className={cn(TD, 'whitespace-nowrap text-right')}>
              <button
                type="button"
                className="press rounded-xs font-medium text-xs underline-offset-4 hover:underline"
                onClick={() => openPurchaseDetail(purchase.id)}
              >
                {t('stock.purchases.detail.open')}
              </button>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
