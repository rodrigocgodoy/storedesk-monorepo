import { apiProblem } from '@/lib/api-error'

/** Where the AI screens ask the API to fail: every code the contract lists. */
export type AiErrorKey =
  | 'quotaExceeded'
  | 'budgetExceeded'
  | 'demoVisitorLimit'
  | 'demoBudgetReached'
  | 'refused'
  | 'notRecognized'
  | 'notAnImage'
  | 'tooLarge'
  | 'draftNotPending'
  | 'sessionOpen'
  | 'invalidAnswer'
  | 'off'
  | 'demoDisabled'
  | 'demoNotCached'
  | 'demoActionDisabled'
  | 'priceRequired'
  | 'forbidden'
  | 'notFound'
  | 'generic'

/** Files the photo reader accepts: the API takes JPEG, PNG and WebP only. */
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024

const BY_NAME: Record<string, AiErrorKey> = {
  quotaExceeded: 'quotaExceeded',
  budgetExceeded: 'budgetExceeded',
  demoVisitorLimit: 'demoVisitorLimit',
  demoBudgetReached: 'demoBudgetReached',
  refused: 'refused',
  notRecognized: 'notRecognized',
  fileTypeUnsupported: 'notAnImage',
  fileTooLarge: 'tooLarge',
  draftNotPending: 'draftNotPending',
  draftExpired: 'draftNotPending',
  cashSessionOpen: 'sessionOpen',
  invalidAnswer: 'invalidAnswer',
  disabled: 'off',
  unavailable: 'off',
  demoDisabled: 'demoDisabled',
  demoNotCached: 'demoNotCached',
  demo_action_disabled: 'demoActionDisabled',
  priceRequired: 'priceRequired',
}

/** The metric a 429 names, when the API says it. */
const BY_METRIC: Record<string, AiErrorKey> = {
  aiChat: 'quotaExceeded',
  aiExtraction: 'quotaExceeded',
  aiSummary: 'quotaExceeded',
  aiRestock: 'quotaExceeded',
  aiSpendMicroUsd: 'budgetExceeded',
  aiDemoQuestion: 'demoVisitorLimit',
  aiDemoSpendMicroUsd: 'demoBudgetReached',
}

/**
 * Picks the message for an AI failure. It reads, in order: the error `code`
 * (with or without the `ai:` prefix), the `resource` or `metric` the quota
 * names, then the HTTP status alone. The server detail is never shown as the
 * only text: the screen speaks the language it is in.
 */
export function aiErrorKey(error: unknown): AiErrorKey {
  const { status, code } = apiProblem(error)
  const body = (
    error as { response?: { data?: { resource?: unknown; metric?: unknown } } }
  )?.response?.data
  const name = code?.replace(/^ai:/, '')
  if (name && BY_NAME[name]) return BY_NAME[name]
  for (const field of [body?.resource, body?.metric]) {
    if (typeof field === 'string' && BY_METRIC[field]) return BY_METRIC[field]
  }
  switch (status) {
    case 403:
      return 'forbidden'
    case 404:
      return 'notFound'
    case 409:
      return 'draftNotPending'
    case 413:
      return 'tooLarge'
    case 415:
      return 'notAnImage'
    case 422:
      return 'refused'
    case 429:
      return 'quotaExceeded'
    case 502:
      return 'invalidAnswer'
    case 503:
      return 'off'
    default:
      return 'generic'
  }
}

/** US dollars from millionths of a dollar, as the usage card shows it. */
export function formatMicroUsd(micro: number, locale: string): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(micro / 1_000_000)
}

/** Base64 of a file, without the `data:` prefix the API does not want. */
export function fileToBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error)
    reader.onload = () => {
      const text = String(reader.result)
      resolve(text.slice(text.indexOf(',') + 1))
    }
    reader.readAsDataURL(file)
  })
}
