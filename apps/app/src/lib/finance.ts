import { useQueryClient } from '@tanstack/react-query'

const AFFECTED = [
  '/financial-',
  '/finance/',
  '/card-fee-rules',
  '/reports/dashboard',
]

/** Reloads every figure that depends on entries, categories or fee rules. */
export function useReloadFinance() {
  const queryClient = useQueryClient()
  return () =>
    queryClient.invalidateQueries({
      predicate: query => {
        const url = (query.queryKey[0] as { url?: string } | undefined)?.url
        return !!url && AFFECTED.some(prefix => url.startsWith(prefix))
      },
    })
}

const pad = (value: number) => String(value).padStart(2, '0')

/** "2026-12-24" in the browser's timezone, `offset` days away from today. */
export function localDay(offset = 0, from = new Date()) {
  const date = new Date(from)
  date.setDate(date.getDate() + offset)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}
