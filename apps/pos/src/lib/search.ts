import { findByBarcode, type PosProduct, type PosVariant } from './catalog'

/** Digits only and long enough to be a barcode rather than a name. */
const BARCODE = /^\d{6,}$/

export type SearchEntry =
  /** A barcode: local lookup first, then the server. */
  | { kind: 'barcode'; code: string }
  /** An exact SKU: one variant, no choice to make. */
  | { kind: 'variant'; product: PosProduct; variant: PosVariant }
  /** A name that points to a single product. */
  | { kind: 'product'; product: PosProduct }
  /** Several matches or none: the grid already shows the filter. */
  | { kind: 'none' }

/**
 * What Enter does in the single search field. A scanner types digits fast and
 * ends with Enter, so a barcode never needs the mouse.
 */
export function resolveEntry(
  products: PosProduct[],
  text: string,
  matches: PosProduct[],
): SearchEntry {
  const code = text.trim()
  if (!code) return { kind: 'none' }
  if (BARCODE.test(code) || findByBarcode(products, code)) {
    return { kind: 'barcode', code }
  }
  const sku = code.toLowerCase()
  for (const product of products) {
    const variant = product.variants.find(
      item => item.sku?.toLowerCase() === sku,
    )
    if (variant) return { kind: 'variant', product, variant }
  }
  const [only, ...others] = matches
  return only && others.length === 0
    ? { kind: 'product', product: only }
    : { kind: 'none' }
}
