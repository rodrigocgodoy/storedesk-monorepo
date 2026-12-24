import { useGetProduct } from '@repo/api-client/hooks'
import { createFileRoute } from '@tanstack/react-router'
import { ProductForm } from '@/components/catalog/product-form'
import { ErrorState, Page, Panel, TableSkeleton } from '@/components/page'
import { NoAccess } from '@/components/role-gate'
import { useStoreRole } from '@/lib/use-store-role'

export const Route = createFileRoute('/_app/products/$productId')({
  component: EditProductPage,
})

function EditProductPage() {
  const { productId } = Route.useParams()
  const { canManage, isPending } = useStoreRole()
  const product = useGetProduct(productId)

  if (!isPending && !canManage) return <NoAccess reason="managerOnly" />
  if (product.data && !isPending) {
    return <ProductForm key={productId} product={product.data.data} />
  }
  return (
    <Page>
      <Panel>
        {product.isError ? (
          <ErrorState onRetry={() => product.refetch()} />
        ) : (
          <TableSkeleton />
        )}
      </Panel>
    </Page>
  )
}
