import { authClient } from '@repo/utils/auth-client'

export const sessionQuery = {
  queryKey: ['session'],
  queryFn: () => authClient.getSession(),
  staleTime: 5 * 60 * 1000,
}

/** Only same-origin paths are accepted as a post-login destination. */
export function safeRedirect(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  return /^\/(?![/\\])/.test(value) ? value : undefined
}
