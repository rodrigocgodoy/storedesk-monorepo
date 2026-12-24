import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { ProductForm } from '@/components/catalog/product-form'
import { NoAccess } from '@/components/role-gate'
import { useStoreRole } from '@/lib/use-store-role'

export const Route = createFileRoute('/_app/products/new')({
  validateSearch: z.object({
    barcode: z.coerce.string().max(64).optional().catch(undefined),
  }),
  component: NewProductPage,
})

function NewProductPage() {
  const { canManage, isPending } = useStoreRole()
  const { barcode } = Route.useSearch()
  if (isPending) return null
  return canManage ? (
    <ProductForm key={barcode} barcode={barcode} />
  ) : (
    <NoAccess reason="managerOnly" />
  )
}
