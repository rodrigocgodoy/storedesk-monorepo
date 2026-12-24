import { findVariantByBarcode } from '@repo/api-client/hooks'
import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import type { CartLine } from '@/lib/cart'
import { toCartLine } from '@/lib/cart'
import { findByBarcode, type PosProduct } from '@/lib/catalog'

/**
 * Resolves a scanned code. A code already in the loaded catalog is added with
 * no waiting; anything else is asked to the barcode lookup route.
 */
export function useBarcode(
  products: PosProduct[],
  add: (line: CartLine) => void,
  onUnknown?: (code: string) => void,
) {
  const { t } = useTranslation('pos')

  return useCallback(
    async (code: string) => {
      const local = findByBarcode(products, code)
      if (local) {
        add(toCartLine(local.product, local.variant))
        return
      }
      try {
        const { data } = await findVariantByBarcode(code)
        add({
          variantId: data.variantId,
          name: data.productName,
          color: data.attributes?.color ?? null,
          size: data.attributes?.size ?? null,
          variantName: data.variantName,
          unit: data.unit,
          priceCents: data.priceCents,
          stockMilli: data.quantityMilli,
          quantityMilli: 1000,
          discountCents: 0,
          imageUrl: null,
        })
      } catch (error) {
        const status = (error as { response?: { status?: number } }).response
          ?.status
        if (status === 404 && onUnknown) {
          onUnknown(code)
          return
        }
        toast.error(
          status === 404 ? t('search.notFound', { code }) : t('search.failed'),
        )
      }
    },
    [products, add, onUnknown, t],
  )
}
