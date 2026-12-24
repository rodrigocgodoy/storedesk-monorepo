import type { GetProduct200 } from '@repo/api-client/models'
import { sizeRank } from '@repo/ui/lib/variant-attributes'
import { z } from 'zod'
import { costOf } from '@/lib/money'
import {
  BARCODE_PATTERN,
  emptyRow,
  mostCommon,
  parseBarcodes,
  suggestSku,
  type VariantRow,
} from '@/lib/variant-grid'

export type ProductDetail = GetProduct200

export interface ProductValues {
  name: string
  categoryId: string
  supplierId: string
  unit: 'UNIT' | 'KG'
  priceCents: number | null
  costCents: number | null
  variants: VariantRow[]
}

/** Messages are i18n keys, translated where they are rendered. */
export const productSchema = z
  .object({
    name: z.string().trim().min(1, 'form.errors.name').max(200),
    categoryId: z.string(),
    supplierId: z.string(),
    unit: z.enum(['UNIT', 'KG']),
    priceCents: z
      .number()
      .nullable()
      .refine(value => value !== null, 'form.errors.price'),
    costCents: z.number().nullable(),
    variants: z.array(z.custom<VariantRow>()).min(1).max(100),
  })
  .superRefine((values, ctx) => {
    const skus = new Set<string>()
    const codes = new Set<string>()
    for (const [index, row] of values.variants.entries()) {
      const fail = (message: string) =>
        ctx.addIssue({ code: 'custom', path: ['variants', index], message })
      const sku = skuOf(values.name, row)
      if (!sku) fail('form.errors.sku')
      else if (skus.has(sku)) fail('form.errors.skuRepeated')
      skus.add(sku)
      for (const code of parseBarcodes(row.barcodes)) {
        if (!BARCODE_PATTERN.test(code)) fail('form.errors.barcode')
        else if (codes.has(code)) fail('form.errors.barcodeRepeated')
        codes.add(code)
      }
    }
  })

export function skuOf(name: string, row: VariantRow): string {
  return row.sku.trim() || suggestSku(name, row)
}

export function liveVariants(product: ProductDetail) {
  return product.variants
    .filter(variant => product.archivedAt || !variant.archivedAt)
    .sort(
      (a, b) =>
        (a.attributes?.color ?? '').localeCompare(b.attributes?.color ?? '') ||
        sizeRank(a.attributes?.size ?? null) -
          sizeRank(b.attributes?.size ?? null),
    )
}

export function toValues(product?: ProductDetail, barcode = ''): ProductValues {
  if (!product) {
    return {
      name: '',
      categoryId: '',
      supplierId: '',
      unit: 'UNIT',
      priceCents: null,
      costCents: null,
      variants: [{ ...emptyRow(), barcodes: barcode }],
    }
  }
  const variants = liveVariants(product)
  const priceCents = mostCommon(variants.map(v => v.priceCents))
  const costCents = mostCommon(variants.flatMap(v => costOf(v) ?? []))
  return {
    name: product.name,
    categoryId: product.categoryId ?? '',
    supplierId: ('supplierId' in product && product.supplierId) || '',
    unit: product.unit,
    priceCents,
    costCents,
    variants: variants.length
      ? variants.map(variant => ({
          ...emptyRow(
            variant.attributes?.color ?? '',
            variant.attributes?.size ?? '',
          ),
          variantId: variant.id,
          sku: variant.sku,
          barcodes: variant.barcodes.map(b => b.code).join(', '),
          priceCents:
            variant.priceCents === priceCents ? null : variant.priceCents,
          costCents:
            costOf(variant) === costCents ? null : (costOf(variant) ?? null),
          minStockMilli: variant.minStockMilli || null,
        }))
      : [emptyRow()],
  }
}

/** Color and size replace their keys; any other attribute is preserved. */
export function attributesOf(
  row: VariantRow,
  previous?: Record<string, string> | null,
): Record<string, string> | null {
  const { color: _color, size: _size, ...rest } = previous ?? {}
  const attributes = {
    ...rest,
    ...(row.color && { color: row.color }),
    ...(row.size && { size: row.size }),
  }
  return Object.keys(attributes).length ? attributes : null
}
