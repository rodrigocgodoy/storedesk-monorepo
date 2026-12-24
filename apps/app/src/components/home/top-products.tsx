import type { GetDashboard200 } from '@repo/api-client/models'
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
import { Panel, TD, TH, TR } from '@/components/page'
import { formatCents, formatQuantity } from '@/lib/money'

export function TopProducts({
  products,
}: {
  products: GetDashboard200['topProducts']
}) {
  const { t } = useTranslation('backoffice')
  if (products.length === 0) return null

  return (
    <Panel>
      <h2 className="px-4 pt-4 pb-2 font-semibold text-sm">
        {t('home.topProducts')}
      </h2>
      <Table>
        <TableHeader>
          <TableRow className={TR}>
            <TableHead className={TH}>{t('home.columns.product')}</TableHead>
            <TableHead className={cn(TH, 'text-right')}>
              {t('sales.columns.quantity')}
            </TableHead>
            <TableHead className={cn(TH, 'text-right')}>
              {t('home.revenue')}
            </TableHead>
            <TableHead className={cn(TH, 'text-right')}>
              {t('home.grossProfit')}
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {products.map(product => (
            <TableRow key={product.productId} className={TR}>
              <TableCell className={cn(TD, 'whitespace-normal')}>
                {product.productName}
              </TableCell>
              <TableCell className={cn(TD, 'text-right tabular-nums')}>
                {formatQuantity(product.quantityMilli)}
                {product.unit === 'KG' && ' kg'}
              </TableCell>
              <TableCell className={cn(TD, 'text-right tabular-nums')}>
                {formatCents(product.revenueCents)}
              </TableCell>
              <TableCell className={cn(TD, 'text-right tabular-nums')}>
                {formatCents(product.grossProfitCents)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Panel>
  )
}
