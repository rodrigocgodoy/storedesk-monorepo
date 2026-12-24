/** What the cashier-facing code needs from a failed API call. */
export interface ApiProblem {
  /** HTTP status, or 0 when the server could not be reached. */
  status: number
  code: string | null
  reason: string | null
  retryAfterSeconds: number | null
  totalCents: number | null
  paidCents: number | null
  variants: {
    variantId: string
    quantityMilli?: number
    currentPriceCents?: number
  }[]
  /** No answer at all: offline, DNS, timeout. */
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
  return {
    status: response ? (num(response.status) ?? 0) : 0,
    code: str(data.code),
    reason: str(data.reason),
    retryAfterSeconds: num(data.retryAfterSeconds),
    totalCents: num(data.totalCents),
    paidCents: num(data.paidCents),
    variants,
    network: response === null,
  }
}
