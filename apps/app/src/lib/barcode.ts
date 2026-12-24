import { findVariantByBarcode, listProducts } from '@repo/api-client/hooks'
import { apiProblem } from './api-error'

export interface BarcodeOwner {
  productId: string
  variantId: string
  productName: string
}

/**
 * Who holds this code in the store, or null. The scan lookup only sees what can
 * be sold, so an archived product is looked for in the list as well.
 */
export async function findBarcodeOwner(
  code: string,
): Promise<BarcodeOwner | null> {
  try {
    const { data } = await findVariantByBarcode(encodeURIComponent(code))
    return data
  } catch (error) {
    if (apiProblem(error).status !== 404) throw error
  }
  const { data } = await listProducts({
    q: code,
    includeArchived: 'true',
    pageSize: 100,
  })
  for (const product of data.items) {
    const variant = product.variants.find(v =>
      v.barcodes.some(barcode => barcode.code === code),
    )
    if (variant) {
      return {
        productId: product.id,
        variantId: variant.id,
        productName: product.name,
      }
    }
  }
  return null
}
