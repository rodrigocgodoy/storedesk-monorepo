/**
 * True as soon as a query without data has failed once. React Query keeps
 * retrying in the background (`isError` only flips after the last retry,
 * about 15 s later), so screens use this to show the error right away and
 * replace it with the data if a retry succeeds.
 */
export function loadFailed(query: {
  isError: boolean
  failureCount: number
  data?: unknown
}): boolean {
  return query.isError || (query.failureCount > 0 && query.data === undefined)
}
