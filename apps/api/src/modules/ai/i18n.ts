import { getT } from '@/utils/i18n.js'

/** Server-side translation outside a request (summaries, demo questions). */
export const t = (
  locale: string,
  key: string,
  options?: Record<string, unknown>,
): string => String(getT(locale)(key as never, options as never))
