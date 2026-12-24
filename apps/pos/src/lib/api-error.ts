/** What the cashier-facing code needs from a failed API call. */
export interface ApiProblem {
  /** HTTP status, or 0 when the server could not be reached. */
  status: number
  code: string | null
  reason: string | null
  retryAfterSeconds: number | null
  totalCents: number | null
  paidCents: number | null
  /** What can still be returned, sent with `return_exceeds_sold`. */
  remainingMilli: number | null
  /** The server's own sentence, already in the screen language. */
  detail: string | null
  variants: {
    variantId: string
    quantityMilli?: number
    currentPriceCents?: number
  }[]
  /** Who has the register, sent with `cash_register_busy`. */
  holder: { name: string; openedAt: string; registerCode: string } | null
  /** No answer (offline, DNS, timeout) or a gateway saying the API is down. */
  network: boolean
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const num = (value: unknown) => (typeof value === 'number' ? value : null)
const str = (value: unknown) => (typeof value === 'string' ? value : null)

/** No answer, or a gateway saying the API behind it is down. */
export const isUnreachable = (status: number) =>
  status === 0 || status === 502 || status === 503 || status === 504

/** Reads the Problem JSON out of an axios-style error without trusting its shape. */
export function parseApiError(error: unknown): ApiProblem {
  const response =
    isRecord(error) && isRecord(error.response) ? error.response : null
  const data = response && isRecord(response.data) ? response.data : {}
  const variants = Array.isArray(data.variants)
    ? data.variants.filter(isRecord).flatMap(item =>
        typeof item.variantId === 'string'
          ? [
              {
                variantId: item.variantId,
                quantityMilli: num(item.quantityMilli) ?? undefined,
                currentPriceCents: num(item.currentPriceCents) ?? undefined,
              },
            ]
          : [],
      )
    : []
  const held = isRecord(data.holder) ? data.holder : null
  const openedAt = str(held?.openedAt)
  const registerCode = str(held?.registerCode)
  return {
    status: response ? (num(response.status) ?? 0) : 0,
    code: str(data.code),
    reason: str(data.reason),
    retryAfterSeconds: num(data.retryAfterSeconds),
    totalCents: num(data.totalCents),
    paidCents: num(data.paidCents),
    remainingMilli: num(data.remainingMilli),
    detail: str(data.detail),
    variants,
    holder:
      openedAt && registerCode
        ? { name: str(held?.name) ?? '', openedAt, registerCode }
        : null,
    network: response === null || isUnreachable(num(response.status) ?? 0),
  }
}
