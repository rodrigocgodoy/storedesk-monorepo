import { listCategories, listProducts } from '@repo/api-client/hooks'
import { useQuery } from '@tanstack/react-query'
import { type PosCategory, toPosProducts } from '@/lib/catalog'

const PAGE_SIZE = 100

/**
 * The whole active catalog: category counts and instant search need every
 * page. The result is mapped to public fields before it reaches the cache.
 */
async function fetchProducts() {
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

async function fetchCategories(): Promise<PosCategory[]> {
  const { items } = (await listCategories()).data
  return [...items].sort((a, b) => a.sortOrder - b.sortOrder)
}

export function useCatalog(storeId: string) {
  const products = useQuery({
    queryKey: ['pos', storeId, 'products'],
    queryFn: fetchProducts,
    staleTime: 60_000,
  })
  const categories = useQuery({
    queryKey: ['pos', storeId, 'categories'],
    queryFn: fetchCategories,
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
