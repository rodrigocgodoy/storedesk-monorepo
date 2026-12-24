import type { ListStockLevels200 } from '@repo/api-client/models'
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
import { ColorDot, Tag, TD, TH, Thumb, TR } from '@/components/page'
import { formatCents, formatQuantity, lineAmount } from '@/lib/money'
import { stockState } from '@/lib/stock-state'

export type StockLevel = ListStockLevels200['items'][number]

interface LevelsTableProps {
  levels: StockLevel[]
  /** Owner and manager: cost, value on the shelf, adjust and history. */
  canManage: boolean
  onAdjust: (level: StockLevel) => void
  onHistory: (level: StockLevel) => void
}

const ACTION =
  'press rounded-xs font-medium text-muted-foreground text-xs underline-offset-4 hover:text-foreground hover:underline'

export function LevelsTable({
  levels,
  canManage,
  onAdjust,
  onHistory,
}: LevelsTableProps) {
  const { t } = useTranslation('backoffice')
  const num = cn(TD, 'whitespace-nowrap text-right')
  const numHead = cn(TH, 'text-right')

  return (
    <Table>
      <TableHeader>
        <TableRow className="border-border">
          <TableHead className={TH}>{t('products.columns.product')}</TableHead>
          <TableHead className={TH}>{t('form.grid.variant')}</TableHead>
          <TableHead className={numHead}>{t('stock.columns.onHand')}</TableHead>
          <TableHead className={numHead}>{t('form.grid.minimum')}</TableHead>
          <TableHead className={TH}>{t('stock.columns.status')}</TableHead>
          {canManage && (
            <>
              <TableHead className={numHead}>
                {t('products.columns.cost')}
              </TableHead>
              <TableHead className={cn(numHead, 'max-[1180px]:hidden')}>
                {t('stock.columns.value')}
              </TableHead>
              <TableHead className={TH}>
                <span className="sr-only">{t('stock.adjust.action')}</span>
              </TableHead>
            </>
          )}
        </TableRow>
      </TableHeader>
      <TableBody>
        {levels.map(level => {
          const state = stockState([level])
          const color = level.attributes?.color
          const variant =
            [color, level.attributes?.size].filter(Boolean).join(' · ') ||
            level.variantName ||
            t('form.grid.single')
          const cost = 'costCents' in level ? level.costCents : undefined
          return (
            <TableRow key={level.variantId} className={TR}>
              <TableCell className={TD}>
                <span className="flex items-center gap-3">
                  <Thumb src={level.imageUrl} />
                  <span className="min-w-0">
                    <span className="block max-w-[220px] truncate font-medium">
                      {level.productName}
                    </span>
                    <span className="block whitespace-nowrap text-muted-foreground text-xs">
                      {level.sku}
                    </span>
                  </span>
                </span>
              </TableCell>
              <TableCell className={cn(TD, 'whitespace-nowrap')}>
                <span className="flex items-center gap-2">
                  {color && <ColorDot color={color} />}
                  {variant}
                </span>
              </TableCell>
              <TableCell className={cn(num, 'font-semibold')}>
                {formatQuantity(level.quantityMilli)}
              </TableCell>
              <TableCell className={num}>
                {formatQuantity(level.minStockMilli)}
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
                  {t(`stockState.${state}`)}
                </Tag>
              </TableCell>
              {canManage && (
                <>
                  <TableCell className={num}>
                    {cost === undefined ? '—' : formatCents(cost)}
                  </TableCell>
                  <TableCell className={cn(num, 'max-[1180px]:hidden')}>
                    {cost === undefined
                      ? '—'
                      : formatCents(
                          lineAmount(Math.max(0, level.quantityMilli), cost),
                        )}
                  </TableCell>
                  <TableCell className={cn(TD, 'whitespace-nowrap text-right')}>
                    <button
                      type="button"
                      className={ACTION}
                      onClick={() => onHistory(level)}
                    >
                      {t('stock.history')}
                    </button>
                    <button
                      type="button"
                      className={cn(ACTION, 'ml-3 text-foreground')}
                      onClick={() => onAdjust(level)}
                    >
                      {t('stock.adjust.action')}
                    </button>
                  </TableCell>
                </>
              )}
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}
