import type { GetDashboard200 } from '@repo/api-client/models'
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
import { useTranslation } from 'react-i18next'
import { Panel, TD, TH, Thumb, TR } from '@/components/page'
import { formatQuantity } from '@/lib/money'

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
            <TableHead className={cn(TH, 'text-right')}>
              {t('home.columns.stock')}
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {products.map(product => (
            <TableRow key={product.productId} className={TR}>
              <TableCell className={cn(TD, 'whitespace-normal')}>
                <span className="flex items-center gap-2.5">
                  <Thumb src={product.imageUrl} className="size-8" />
                  {product.productName}
                </span>
              </TableCell>
              <TableCell className={cn(TD, 'text-right tabular-nums')}>
                {formatQuantity(product.quantityMilli)}
                {product.unit === 'KG' && ' kg'}
              </TableCell>
              <TableCell className={cn(TD, 'text-right tabular-nums')}>
                <Money cents={product.revenueCents} />
              </TableCell>
              <TableCell className={cn(TD, 'text-right tabular-nums')}>
                <Money cents={product.grossProfitCents} />
              </TableCell>
              <TableCell className={cn(TD, 'text-right tabular-nums')}>
                {formatQuantity(product.stockQuantityMilli)}
                {product.unit === 'KG' && ' kg'}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Panel>
  )
}
