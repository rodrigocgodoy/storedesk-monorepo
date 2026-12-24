import type { QueryClient, QueryKey } from '@tanstack/react-query'
import { LATE, OPENING_DEADLINE_MS, within } from './deadline'
import { loadSnapshot } from './outbox'
import { isApiReachable } from './reachability'

/**
 * For the first read of a screen: a server that accepts and does not answer
 * must not leave the register waiting. The saved copy is shown meanwhile (at
 * once when the API is already known to be away) and the real answer replaces
 * it when it arrives. Later reads wait, so fresh data is never swapped back.
 */
export async function savedFirst<T>(options: {
  client: QueryClient
  queryKey: QueryKey
  snapshot: string
  fetch: () => Promise<T>
}): Promise<T> {
  const { client, queryKey, snapshot, fetch } = options
  if (client.getQueryData(queryKey) !== undefined) return fetch()

  const request = fetch()
  // Handled below; this keeps an early failure from being reported twice.
  request.catch(() => undefined)
  const saved = await loadSnapshot<T | null>(snapshot)
  if (!saved) return request

  const answer = await within(
    request,
    isApiReachable() ? OPENING_DEADLINE_MS : 0,
  )
  if (answer !== LATE) return answer
  request.then(
    fresh => client.setQueryData(queryKey, fresh),
    () => undefined,
  )
  return saved
}
