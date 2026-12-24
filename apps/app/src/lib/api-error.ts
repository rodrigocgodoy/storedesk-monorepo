/** Reads the RFC 9457 Problem Details body the API sends on errors. */
export function apiProblem(error: unknown): {
  status?: number
  code?: string
  detail?: string
} {
  const response = (
    error as {
      response?: {
        status?: number
        data?: { code?: unknown; detail?: unknown }
      }
    } | null
  )?.response
  const data = response?.data
  return {
    status: response?.status,
    code: typeof data?.code === 'string' ? data.code : undefined,
    detail: typeof data?.detail === 'string' ? data.detail : undefined,
  }
}

export function errorMessage(error: unknown, fallback: string): string {
  return apiProblem(error).detail ?? fallback
}
