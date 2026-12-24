/**
 * Catalog shapes used by the POS. Only public fields: cost and supplier are
 * never copied out of the API response.
 */
export interface PosVariant {
  id: string
  name: string
  color: string | null
  size: string | null
  priceCents: number
  stockMilli: number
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
const SIZE_ORDER = ['PP', 'P', 'M', 'G', 'GG', 'XG', 'XGG']

function sizeRank(size: string | null): number {
  if (!size) return 0
  const letter = SIZE_ORDER.indexOf(size.toUpperCase())
  if (letter >= 0) return letter
  const numeric = Number.parseInt(size, 10)
  return Number.isNaN(numeric) ? Number.MAX_SAFE_INTEGER : numeric
}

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
  return variants.find(variant => variant.stockMilli > 0) ?? variants[0]
}

const SWATCHES: Record<string, string> = {
  azul: '#3d5f8f',
  bege: '#d8c3a0',
  branca: '#f3f1ec',
  branco: '#f3f1ec',
  caramelo: '#a8672f',
  cinza: '#8d8d8d',
  clara: '#a9c1d9',
  cru: '#e5dccb',
  floral: 'conic-gradient(#d4707a, #e8c465, #7ba37a, #d4707a)',
  marinho: '#26335a',
  marrom: '#6b4026',
  nude: '#d9b39a',
  'off-white': '#ece7dc',
  preta: '#1c1c1c',
  preto: '#1c1c1c',
  rosa: '#e39ab0',
  tartaruga: 'conic-gradient(#3b2414, #b5782f, #3b2414)',
  verde: '#5d6b45',
  vermelha: '#b3332b',
  vermelho: '#b3332b',
  vinho: '#7a1230',
}

/** CSS background for a color name; unknown names get a neutral swatch. */
export function swatch(color: string): string {
  return SWATCHES[color.toLowerCase()] ?? 'var(--muted-foreground)'
}
