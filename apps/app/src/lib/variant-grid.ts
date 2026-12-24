/**
 * State of the variant grid in the product form. Rows are a list, not a strict
 * color × size product: a store may not buy every size of every color.
 */

export type Axis = 'color' | 'size'

export interface VariantRow {
  /** Client side identity (React keys, pending photos). */
  key: string
  /** Set once the variant exists in the API. */
  variantId?: string
  color: string
  size: string
  sku: string
  /** Comma separated codes. */
  barcodes: string
  /** Null means "same as the product". */
  priceCents: number | null
  costCents: number | null
  minStockMilli: number | null
  openingStockMilli: number | null
}

let nextKey = 0

export function emptyRow(color = '', size = ''): VariantRow {
  nextKey += 1
  return {
    key: `row-${nextKey}`,
    color,
    size,
    sku: '',
    barcodes: '',
    priceCents: null,
    costCents: null,
    minStockMilli: null,
    openingStockMilli: null,
  }
}

const same = (a: string, b: string) =>
  a.localeCompare(b, undefined, { sensitivity: 'accent' }) === 0

export function axisValues(rows: VariantRow[], axis: Axis): string[] {
  return [...new Set(rows.map(row => row[axis]).filter(Boolean))]
}

/**
 * Adds a color or size. Rows that had none receive it; otherwise the new value
 * is combined with every value of the other axis.
 */
export function addAxisValue(
  rows: VariantRow[],
  axis: Axis,
  input: string,
): VariantRow[] {
  const value = input.trim()
  if (!value || axisValues(rows, axis).some(v => same(v, value))) return rows
  if (rows.every(row => !row[axis])) {
    return rows.map(row => ({ ...row, [axis]: value }))
  }
  const other: Axis = axis === 'color' ? 'size' : 'color'
  const others = axisValues(rows, other)
  const added = (others.length ? others : ['']).map(otherValue =>
    axis === 'color'
      ? emptyRow(value, otherValue)
      : emptyRow(otherValue, value),
  )
  return [...rows, ...added]
}

/** Removes a color or size. The last value of an axis is only cleared. */
export function removeAxisValue(
  rows: VariantRow[],
  axis: Axis,
  value: string,
): VariantRow[] {
  if (axisValues(rows, axis).length <= 1 && rows.every(row => row[axis])) {
    return rows.map(row => ({ ...row, [axis]: '' }))
  }
  return rows.filter(row => row[axis] !== value)
}

function skuPart(text: string, length: number): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '')
    .slice(0, length)
}

/** "Camiseta básica", "Preta", "M" → "CAMBAS-PRE-M". */
export function suggestSku(
  productName: string,
  row: Pick<VariantRow, 'color' | 'size'>,
): string {
  const words = productName.split(/\s+/).filter(Boolean)
  const base =
    words.length > 1
      ? words.slice(0, 3).map(word => skuPart(word, 3))
      : [skuPart(productName, 6)]
  return [base.join(''), skuPart(row.color, 3), skuPart(row.size, 4)]
    .filter(Boolean)
    .join('-')
}

export function variantName(row: Pick<VariantRow, 'color' | 'size'>): string {
  return [row.size, row.color].filter(Boolean).join(' / ')
}

export function parseBarcodes(text: string): string[] {
  return [...new Set(text.split(/[,;\s]+/).filter(Boolean))]
}

export const BARCODE_PATTERN = /^[A-Za-z0-9._\-/]{1,64}$/

/** Most frequent value: what the product level field shows when editing. */
export function mostCommon(values: number[]): number | null {
  const counts = new Map<number, number>()
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
}
