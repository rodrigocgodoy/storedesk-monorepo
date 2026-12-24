import type { ListStockMovements200 } from '@repo/api-client/models'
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
import { formatQuantity } from '@/lib/money'

export function MovementsTable({
  movements,
}: {
  movements: ListStockMovements200['items']
}) {
  const { t, i18n } = useTranslation('backoffice')
  const date = new Intl.DateTimeFormat(i18n.resolvedLanguage, {
    dateStyle: 'short',
    timeStyle: 'short',
  })
  const num = cn(TD, 'whitespace-nowrap text-right')
  const numHead = cn(TH, 'text-right')

  return (
    <Table>
      <TableHeader>
        <TableRow className="border-border">
          <TableHead className={TH}>{t('stock.columns.date')}</TableHead>
          <TableHead className={TH}>{t('products.columns.product')}</TableHead>
          <TableHead className={TH}>{t('stock.columns.type')}</TableHead>
          <TableHead className={numHead}>
            {t('stock.columns.quantity')}
          </TableHead>
          <TableHead className={numHead}>
            {t('stock.columns.balance')}
          </TableHead>
          <TableHead className={TH}>{t('stock.columns.reason')}</TableHead>
          <TableHead className={cn(TH, 'max-[1180px]:hidden')}>
            {t('stock.columns.user')}
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {movements.map(movement => (
          <TableRow key={movement.id} className={TR}>
            <TableCell className={cn(TD, 'whitespace-nowrap')}>
              {date.format(new Date(movement.occurredAt))}
            </TableCell>
            <TableCell className={TD}>
              <span className="block max-w-[220px] truncate font-medium">
                {movement.productName}
              </span>
              <span className="block text-muted-foreground text-xs">
                {movement.variantName || movement.sku}
              </span>
            </TableCell>
            <TableCell className={cn(TD, 'whitespace-nowrap')}>
              {t(`stock.types.${movement.type}`)}
            </TableCell>
            <TableCell
              className={cn(
                num,
                'font-semibold',
                movement.quantityMilli < 0
                  ? 'text-destructive'
                  : 'text-success',
              )}
            >
              {movement.quantityMilli > 0 && '+'}
              {formatQuantity(movement.quantityMilli)}
            </TableCell>
            <TableCell className={num}>
              {formatQuantity(movement.balanceAfterMilli)}
            </TableCell>
            <TableCell className={cn(TD, 'max-w-[240px]')}>
              <span className="line-clamp-2">{movement.reason ?? '—'}</span>
            </TableCell>
            <TableCell className={cn(TD, 'max-[1180px]:hidden')}>
              {movement.userName ?? '—'}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
