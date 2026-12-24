import { createFileRoute } from '@tanstack/react-router'
import { SalePage } from '@/components/sale/sale-page'

export const Route = createFileRoute('/_app/')({
  component: SalePage,
})
