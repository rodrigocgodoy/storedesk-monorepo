/**
 * Catalog shapes used by the POS. Only public fields: cost and supplier are
 * never copied out of the API response.
 */
import { sizeRank } from '@repo/ui/lib/variant-attributes'

export { swatch } from '@repo/ui/lib/variant-attributes'

export interface PosVariant {
  id: string
  name: string
  color: string | null
  size: string | null
  priceCents: number
  stockMilli: number
  /** Never counted (quick registration): sold without a stock limit. */
  stockPending?: boolean
  imageUrl: string | null
  barcodes: string[]
  sku: string | null
}

export interface PosProduct {
  id: string
  name: string
  categoryId: string | null
  unit: 'UNIT' | 'KG'
  imageUrl: string | null
  variants: PosVariant[]
}

export interface PosCategory {
  id: string
  name: string
  parentId: string | null
  sortOrder: number
}

interface ApiVariant {
  id: string
  name: string
  sku: string | null
  attributes: Record<string, string> | null
  priceCents: number
  quantityMilli: number
  stockPending?: boolean
  imageUrl: string | null
  isActive: boolean
  archivedAt: string | null
  barcodes: { code: string }[]
}

export interface ApiProduct {
  id: string
  name: string
  categoryId: string | null
  unit: 'UNIT' | 'KG'
  imageUrl: string | null
  isActive: boolean
  archivedAt: string | null
  variants: ApiVariant[]
}

const LOW_STOCK_MILLI = 8000
/** Largest quantity the field takes; the limit of an uncounted variant. */
const NO_LIMIT_MILLI = 99_999_999

/** How much of this may go in the cart. */
export const stockLimit = (item: {
  stockMilli: number
  stockPending?: boolean
}) => (item.stockPending ? NO_LIMIT_MILLI : item.stockMilli)

/** Some variant was never counted, so the total says nothing. */
export const isUncounted = (product: PosProduct) =>
  product.variants.some(variant => variant.stockPending)
export function toPosProducts(products: ApiProduct[]): PosProduct[] {
  return products
    .filter(product => product.isActive && !product.archivedAt)
    .map(product => ({
      id: product.id,
      name: product.name,
      categoryId: product.categoryId,
      unit: product.unit,
      imageUrl: product.imageUrl,
      variants: product.variants
        .filter(variant => variant.isActive && !variant.archivedAt)
        .map(variant => ({
          id: variant.id,
          name: variant.name,
          sku: variant.sku,
          color: variant.attributes?.color ?? null,
          size: variant.attributes?.size ?? null,
          priceCents: variant.priceCents,
          stockMilli: variant.quantityMilli,
          stockPending: variant.stockPending,
          imageUrl: variant.imageUrl,
          barcodes: variant.barcodes.map(barcode => barcode.code),
        }))
        .sort((a, b) => sizeRank(a.size) - sizeRank(b.size)),
    }))
    .filter(product => product.variants.length > 0)
}

export function productStock(product: PosProduct): number {
  return product.variants.reduce(
    (total, variant) => total + Math.max(0, variant.stockMilli),
    0,
  )
}

export function isLowStock(stockMilli: number): boolean {
  return stockMilli <= LOW_STOCK_MILLI
}

export function lowestPrice(product: PosProduct): number {
  return Math.min(...product.variants.map(variant => variant.priceCents))
}

/** A category includes its direct subcategories. */
export function inCategory(
  product: PosProduct,
  categoryId: string | null,
  categories: PosCategory[],
): boolean {
  if (!categoryId) return true
  if (product.categoryId === categoryId) return true
  return categories.some(
    category =>
      category.id === product.categoryId && category.parentId === categoryId,
  )
}

const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

export function matchesSearch(product: PosProduct, query: string): boolean {
  const needle = normalize(query.trim())
  if (!needle) return true
  if (normalize(product.name).includes(needle)) return true
  return product.variants.some(
    variant =>
      variant.barcodes.includes(needle) ||
      (variant.sku && normalize(variant.sku).includes(needle)),
  )
}

export function findByBarcode(products: PosProduct[], code: string) {
  for (const product of products) {
    const variant = product.variants.find(item => item.barcodes.includes(code))
    if (variant) return { product, variant }
  }
  return null
}

/** First variant that can be sold, falling back to the first one. */
export function firstAvailable(variants: PosVariant[]): PosVariant | undefined {
  return variants.find(variant => stockLimit(variant) > 0) ?? variants[0]
}

/** Takes sold quantities out of the stock shown, so offline sales count. */
export function takeFromStock(
  products: PosProduct[],
  sold: { variantId: string; quantityMilli: number }[],
): PosProduct[] {
  const bySku = new Map(sold.map(item => [item.variantId, item.quantityMilli]))
  return products.map(product => ({
    ...product,
    variants: product.variants.map(variant => {
      const quantity = bySku.get(variant.id)
      return quantity === undefined
        ? variant
        : { ...variant, stockMilli: Math.max(0, variant.stockMilli - quantity) }
    }),
  }))
}
