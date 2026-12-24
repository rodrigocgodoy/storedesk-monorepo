/** Reads the RFC 9457 Problem Details body the API sends on errors. */
export function apiProblem(error: unknown): {
  status?: number
  code?: string
  detail?: string
  /** Balance the server holds, sent with `stock_count_unchanged`. */
  currentMilli?: number
  /** What is left to return, sent with `return_exceeds_sold`. */
  remainingMilli?: number
  /** Seconds until a PIN can be tried again (`approval_rate_limited`). */
  retryAfterSeconds?: number
} {
  const response = (
    error as {
      response?: {
        status?: number
        data?: {
          code?: unknown
          detail?: unknown
          currentMilli?: unknown
          remainingMilli?: unknown
          retryAfterSeconds?: unknown
        }
      }
    } | null
  )?.response
  const data = response?.data
  return {
    status: response?.status,
    code: typeof data?.code === 'string' ? data.code : undefined,
    detail: typeof data?.detail === 'string' ? data.detail : undefined,
    currentMilli:
      typeof data?.currentMilli === 'number' ? data.currentMilli : undefined,
    remainingMilli:
      typeof data?.remainingMilli === 'number'
        ? data.remainingMilli
        : undefined,
    retryAfterSeconds:
      typeof data?.retryAfterSeconds === 'number'
        ? data.retryAfterSeconds
        : undefined,
  }
}

export function errorMessage(error: unknown, fallback: string): string {
  return apiProblem(error).detail ?? fallback
}
