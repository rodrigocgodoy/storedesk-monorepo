import type { ListProducts200 } from '@repo/api-client/models'
import { NoWrap } from '@repo/ui/components/money'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@repo/ui/components/table'
import { cn } from '@repo/ui/lib/utils'
import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { Tag, TD, TH, Thumb, TR } from '@/components/page'
import { costOf, formatCentsRange, formatQuantity, margin } from '@/lib/money'
import { stockState } from '@/lib/stock-state'

export type Product = ListProducts200['items'][number]

interface ProductsTableProps {
  products: Product[]
  categoryNames: Map<string, string>
  supplierNames: Map<string, string>
  /** Owner and manager: cost, margin, supplier and editing. */
  canManage: boolean
}

export function ProductsTable({
  products,
  categoryNames,
  supplierNames,
  canManage,
}: ProductsTableProps) {
  const { t } = useTranslation('backoffice')
  const num = cn(TD, 'whitespace-nowrap text-right')
  const numHead = cn(TH, 'text-right')

  return (
    <Table>
      <TableHeader>
        <TableRow className="border-border">
          <TableHead className={TH}>{t('products.columns.product')}</TableHead>
          <TableHead className={TH}>{t('products.columns.category')}</TableHead>
          {canManage && (
            <TableHead className={cn(TH, 'max-[1180px]:hidden')}>
              {t('products.columns.supplier')}
            </TableHead>
          )}
          <TableHead className={numHead}>
            {t('products.columns.pieces')}
          </TableHead>
          <TableHead className={TH}>{t('products.columns.stock')}</TableHead>
          {canManage && (
            <TableHead className={numHead}>
              {t('products.columns.cost')}
            </TableHead>
          )}
          <TableHead className={numHead}>
            {t('products.columns.price')}
          </TableHead>
          {canManage && (
            <TableHead className={numHead}>
              {t('products.columns.margin')}
            </TableHead>
          )}
        </TableRow>
      </TableHeader>
      <TableBody>
        {products.map(product => {
          const archived = !!product.archivedAt
          const variants = product.variants.filter(
            variant => archived || !variant.archivedAt,
          )
          const colors = new Set(
            variants.map(v => v.attributes?.color).filter(Boolean),
          ).size
          const state = stockState(variants)
          const soldOut = variants.filter(v => v.quantityMilli <= 0).length
          const atMinimum = variants.filter(
            v => v.quantityMilli > 0 && v.quantityMilli <= v.minStockMilli,
          ).length
          const stockLabel = [
            soldOut && t('products.soldOutCount', { count: soldOut }),
            atMinimum && t('products.atMinimumCount', { count: atMinimum }),
          ]
            .filter(Boolean)
            .join(' · ')
          const costs = variants.flatMap(v => costOf(v) ?? [])
          const percents = variants.flatMap(v => {
            const result = margin(v.priceCents, costOf(v))
            return result?.percent == null ? [] : [result.percent]
          })
          const low = percents.length ? Math.min(...percents) : null
          const high = percents.length ? Math.max(...percents) : null
          const supplierId = 'supplierId' in product ? product.supplierId : null
          const name = (
            <span className="block max-w-[260px] truncate font-medium">
              {product.name}
            </span>
          )

          return (
            <TableRow key={product.id} className={TR}>
              <TableCell className={TD}>
                <span className="flex items-center gap-3">
                  <Thumb src={product.imageUrl} />
                  <span className="min-w-0">
                    {canManage ? (
                      <Link
                        to="/products/$productId"
                        params={{ productId: product.id }}
                        className="rounded-xs hover:underline"
                      >
                        {name}
                      </Link>
                    ) : (
                      name
                    )}
                    <span className="block whitespace-nowrap text-muted-foreground text-xs">
                      {colors > 0 &&
                        `${t('products.colors', { count: colors })} · `}
                      {t('products.variants', { count: variants.length })}
                    </span>
                  </span>
                  {archived && <Tag tone="muted">{t('products.archived')}</Tag>}
                </span>
              </TableCell>
              <TableCell className={TD}>
                {categoryNames.get(product.categoryId ?? '') ?? '—'}
              </TableCell>
              {canManage && (
                <TableCell className={cn(TD, 'max-[1180px]:hidden')}>
                  {supplierNames.get(supplierId ?? '') ?? '—'}
                </TableCell>
              )}
              <TableCell className={num}>
                {formatQuantity(
                  variants.reduce((sum, v) => sum + v.quantityMilli, 0),
                )}
              </TableCell>
              <TableCell className={TD}>
                <Tag
                  tone={
                    state === 'out'
                      ? 'danger'
                      : state === 'low'
                        ? 'warning'
                        : 'success'
                  }
                >
                  {stockLabel || t('stockState.ok')}
                </Tag>
              </TableCell>
              {canManage && (
                <TableCell className={num}>
                  <NoWrap>{formatCentsRange(costs)}</NoWrap>
                </TableCell>
              )}
              <TableCell className={num}>
                <NoWrap>
                  {formatCentsRange(variants.map(v => v.priceCents))}
                </NoWrap>
              </TableCell>
              {canManage && (
                <TableCell className={num}>
                  {low === null
                    ? '—'
                    : low === high
                      ? `${low}%`
                      : `${low}–${high}%`}
                </TableCell>
              )}
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}
