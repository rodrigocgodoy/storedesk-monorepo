import { Button } from '@repo/ui/components/button'
import { Input } from '@repo/ui/components/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@repo/ui/components/table'
import { cn } from '@repo/ui/lib/utils'
import { sizeRank } from '@repo/ui/lib/variant-attributes'
import { Plus, Trash2, X } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { MoneyInput, QuantityInput } from '@/components/decimal-input'
import { ColorDot, TH, TR } from '@/components/page'
import { formatQuantity } from '@/lib/money'
import { toDraft } from '@/lib/number-input'
import {
  type Axis,
  addAxisValue,
  axisValues,
  removeAxisValue,
  suggestSku,
  type VariantRow,
} from '@/lib/variant-grid'

interface VariantGridProps {
  /** A code was scanned (Enter) or the barcode field lost focus. */
  onBarcodeCommit?: (row: VariantRow) => void
  rows: VariantRow[]
  onChange: (rows: VariantRow[]) => void
  productName: string
  priceCents: number | null
  costCents: number | null
  unit: 'UNIT' | 'KG'
  /** Current balance of the variants that already exist. */
  balances?: Map<string, number>
  /** Asked before rows that already exist in the API are removed. */
  confirmRemoval?: () => Promise<boolean>
  renderPhoto?: (row: VariantRow) => ReactNode
  /** Messages keyed by row key. */
  errors?: Record<string, string | undefined>
}

function AxisEditor({
  axis,
  rows,
  onAdd,
  onRemove,
}: {
  axis: Axis
  rows: VariantRow[]
  onAdd: (value: string) => void
  onRemove: (value: string) => void
}) {
  const { t } = useTranslation('backoffice')
  const [draft, setDraft] = useState('')
  const values = axisValues(rows, axis)
  if (axis === 'size') values.sort((a, b) => sizeRank(a) - sizeRank(b))

  function add() {
    onAdd(draft)
    setDraft('')
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="w-16 font-semibold text-2xs text-muted-foreground uppercase tracking-[0.09em]">
        {t(`form.${axis}`)}
      </span>
      {values.map(value => (
        <span
          key={value}
          className="inline-flex h-8 items-center gap-1.5 rounded-full bg-secondary pr-1 pl-3 text-sm"
        >
          {axis === 'color' && <ColorDot color={value} />}
          {value}
          <button
            type="button"
            className="press flex size-6 items-center justify-center rounded-full text-muted-foreground hover:text-foreground"
            aria-label={t('form.removeValue', { value })}
            onClick={() => onRemove(value)}
          >
            <X aria-hidden className="size-3.5" />
          </button>
        </span>
      ))}
      <span className="flex items-center gap-1">
        <Input
          aria-label={t(`form.new.${axis}`)}
          placeholder={t(`form.new.${axis}`)}
          className="h-8 w-32"
          maxLength={40}
          value={draft}
          onChange={event => setDraft(event.target.value)}
          onKeyDown={event => {
            if (event.key !== 'Enter') return
            event.preventDefault()
            add()
          }}
        />
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="press rounded-full"
          onClick={add}
        >
          <Plus aria-hidden className="size-4" />
          {t(`form.add.${axis}`)}
        </Button>
      </span>
    </div>
  )
}

export function VariantGrid({
  rows,
  onChange,
  productName,
  priceCents,
  costCents,
  unit,
  balances,
  confirmRemoval,
  renderPhoto,
  errors,
  onBarcodeCommit,
}: VariantGridProps) {
  const { t } = useTranslation('backoffice')

  async function remove(next: VariantRow[]) {
    const kept = new Set(next.map(row => row.variantId))
    const losesExisting = rows.some(
      row => row.variantId && !kept.has(row.variantId),
    )
    if (losesExisting && confirmRemoval && !(await confirmRemoval())) return
    onChange(next)
  }

  const patch = (key: string, values: Partial<VariantRow>) =>
    onChange(rows.map(row => (row.key === key ? { ...row, ...values } : row)))

  const cell = 'px-1.5 py-1.5 align-middle text-foreground first:pl-4 last:pr-3'
  const head = cn(TH, 'px-1.5')

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2 px-4">
        {(['color', 'size'] as const).map(axis => (
          <AxisEditor
            key={axis}
            axis={axis}
            rows={rows}
            onAdd={value => onChange(addAxisValue(rows, axis, value))}
            onRemove={value => remove(removeAxisValue(rows, axis, value))}
          />
        ))}
      </div>
      <Table>
        <TableHeader>
          <TableRow className="border-border">
            {renderPhoto && (
              <TableHead className={head}>{t('form.grid.photo')}</TableHead>
            )}
            <TableHead className={head}>{t('form.grid.variant')}</TableHead>
            <TableHead className={head}>SKU</TableHead>
            <TableHead className={head}>{t('form.grid.barcode')}</TableHead>
            <TableHead className={cn(head, 'text-right')}>
              {t('form.grid.cost')}
            </TableHead>
            <TableHead className={cn(head, 'text-right')}>
              {t('form.grid.price')}
            </TableHead>
            <TableHead className={cn(head, 'text-right')}>
              {t('form.grid.stock')}
            </TableHead>
            <TableHead className={cn(head, 'text-right')}>
              {t('form.grid.minimum')}
            </TableHead>
            <TableHead className={head}>
              <span className="sr-only">{t('form.grid.remove')}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(row => {
            const label =
              [row.color, row.size].filter(Boolean).join(' · ') ||
              t('form.grid.single')
            const named = (field: string) => `${field} ${label}`
            return (
              <TableRow key={row.key} className={TR}>
                {renderPhoto && (
                  <TableCell className={cell}>{renderPhoto(row)}</TableCell>
                )}
                <TableCell className={cn(cell, 'min-w-24')}>
                  <span className="flex items-center gap-2">
                    {row.color && <ColorDot color={row.color} />}
                    {label}
                  </span>
                  {errors?.[row.key] && (
                    <span role="alert" className="text-destructive text-xs">
                      {errors[row.key]}
                    </span>
                  )}
                </TableCell>
                <TableCell className={cell}>
                  <Input
                    aria-label={named('SKU')}
                    className="min-w-28 px-2"
                    maxLength={64}
                    placeholder={suggestSku(productName, row)}
                    value={row.sku}
                    onChange={e => patch(row.key, { sku: e.target.value })}
                  />
                </TableCell>
                <TableCell className={cell}>
                  <Input
                    aria-label={named(t('form.grid.barcode'))}
                    className="min-w-28 px-2"
                    value={row.barcodes}
                    onChange={e => patch(row.key, { barcodes: e.target.value })}
                    onBlur={() => onBarcodeCommit?.(row)}
                    onKeyDown={e => {
                      if (e.key !== 'Enter') return
                      // A scanner ends with Enter: it must not save the form.
                      e.preventDefault()
                      onBarcodeCommit?.(row)
                      e.currentTarget.select()
                    }}
                  />
                </TableCell>
                <TableCell className={cell}>
                  <MoneyInput
                    aria-label={named(t('form.grid.cost'))}
                    className="w-24 px-2"
                    placeholder={toPlaceholder(costCents)}
                    value={row.costCents}
                    onValueChange={value =>
                      patch(row.key, { costCents: value })
                    }
                  />
                </TableCell>
                <TableCell className={cell}>
                  <MoneyInput
                    aria-label={named(t('form.grid.price'))}
                    className="w-24 px-2"
                    placeholder={toPlaceholder(priceCents)}
                    value={row.priceCents}
                    onValueChange={value =>
                      patch(row.key, { priceCents: value })
                    }
                  />
                </TableCell>
                <TableCell className={cn(cell, 'text-right')}>
                  {row.variantId ? (
                    <span title={t('form.grid.stockHint')}>
                      {formatQuantity(balances?.get(row.variantId) ?? 0)}
                    </span>
                  ) : (
                    <QuantityInput
                      aria-label={named(t('form.grid.stock'))}
                      unit={unit}
                      className="w-16 px-2"
                      placeholder="0"
                      value={row.openingStockMilli}
                      onValueChange={value =>
                        patch(row.key, { openingStockMilli: value })
                      }
                    />
                  )}
                </TableCell>
                <TableCell className={cn(cell, 'text-right')}>
                  <QuantityInput
                    aria-label={named(t('form.grid.minimum'))}
                    unit={unit}
                    className="w-16 px-2"
                    placeholder="0"
                    value={row.minStockMilli}
                    onValueChange={value =>
                      patch(row.key, { minStockMilli: value })
                    }
                  />
                </TableCell>
                <TableCell className={cell}>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="press size-8 rounded-full text-muted-foreground"
                    aria-label={t('form.removeValue', { value: label })}
                    disabled={rows.length === 1}
                    onClick={() =>
                      remove(rows.filter(other => other.key !== row.key))
                    }
                  >
                    <Trash2 aria-hidden className="size-4" />
                  </Button>
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </div>
  )
}

/** The inherited value, shown greyed out. */
function toPlaceholder(cents: number | null): string {
  return cents === null ? '' : toDraft(cents, 2)
}
