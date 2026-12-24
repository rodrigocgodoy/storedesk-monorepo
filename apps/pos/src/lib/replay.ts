import type { SaleBody } from './sale'

export type PaidItem = { variantId: string | null; quantityMilli: number }

const signature = (items: PaidItem[]) =>
  items
    .map(item => `${item.variantId}:${item.quantityMilli}`)
    .sort()
    .join('|')

/**
 * True when the server answered a request id it already knew with a sale that
 * holds other items than the ones just sent: the cart changed after a request
 * that had gone through without an answer.
 */
export function replayDiffers(
  body: SaleBody,
  saved: { items?: PaidItem[] },
): boolean {
  if (!saved.items) return false
  return signature(saved.items) !== signature(body.items)
}
