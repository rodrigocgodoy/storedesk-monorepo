import { listCategories, listProducts } from '@repo/api-client/hooks'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { isUnreachable, parseApiError } from '@/lib/api-error'
import { type PosCategory, type PosProduct, toPosProducts } from '@/lib/catalog'
import { loadSnapshot, saveSnapshot } from '@/lib/outbox'
import { savedFirst } from '@/lib/saved-first'

const PAGE_SIZE = 100

/**
 * The whole active catalog: category counts and instant search need every
 * page. The result is mapped to public fields before it reaches the cache.
 */
async function fetchAllProducts() {
  const first = (await listProducts({ page: 1, pageSize: PAGE_SIZE })).data
  const pages = Math.ceil(first.total / PAGE_SIZE)
  const rest = await Promise.all(
    Array.from({ length: Math.max(0, pages - 1) }, (_, index) =>
      listProducts({ page: index + 2, pageSize: PAGE_SIZE }),
    ),
  )
  return toPosProducts([
    ...first.items,
    ...rest.flatMap(response => response.data.items),
  ])
}

async function fetchAllCategories(): Promise<PosCategory[]> {
  const { items } = (await listCategories()).data
  return [...items].sort((a, b) => a.sortOrder - b.sortOrder)
}

/**
 * Fetches and keeps a copy on the device. With no connection the last copy is
 * used, so the register still opens and sells (ADR 0004).
 */
async function withSnapshot<T>(key: string, fetcher: () => Promise<T>) {
  try {
    const fresh = await fetcher()
    void saveSnapshot(key, fresh)
    return fresh
  } catch (error) {
    if (isUnreachable(parseApiError(error).status)) {
      const saved = await loadSnapshot<T>(key)
      if (saved) return saved
    }
    throw error
  }
}

export const productsSnapshotKey = (storeId: string) => `products:${storeId}`

const categoriesSnapshotKey = (storeId: string) => `categories:${storeId}`

const fetchProducts = (storeId: string): Promise<PosProduct[]> =>
  withSnapshot(productsSnapshotKey(storeId), fetchAllProducts)
const fetchCategories = (storeId: string) =>
  withSnapshot(categoriesSnapshotKey(storeId), fetchAllCategories)

export function useCatalog(storeId: string) {
  const client = useQueryClient()
  const productsKey = ['pos', storeId, 'products']
  const categoriesKey = ['pos', storeId, 'categories']
  const products = useQuery({
    queryKey: productsKey,
    queryFn: () =>
      savedFirst({
        client,
        queryKey: productsKey,
        snapshot: productsSnapshotKey(storeId),
        fetch: () => fetchProducts(storeId),
      }),
    staleTime: 60_000,
  })
  const categories = useQuery({
    queryKey: categoriesKey,
    queryFn: () =>
      savedFirst({
        client,
        queryKey: categoriesKey,
        snapshot: categoriesSnapshotKey(storeId),
        fetch: () => fetchCategories(storeId),
      }),
    staleTime: 60_000,
  })

  return {
    products: products.data ?? [],
    categories: categories.data ?? [],
    isPending: products.isPending || categories.isPending,
    isError: products.isError || categories.isError,
    refetch: () => {
      products.refetch()
      categories.refetch()
    },
  }
}
