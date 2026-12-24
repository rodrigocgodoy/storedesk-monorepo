import { type Prisma, prisma, type Suppliers } from '@repo/database'
import { notFound } from '@/utils/domain-error.js'
import { escapeLike, pageMeta } from '@/utils/pagination.js'

export type SupplierInput = {
  name?: string
  document?: string | null
  phone?: string | null
  email?: string | null
  notes?: string | null
}

/** Suppliers of one store. `organizationId` is always the first argument. */
export class SupplierService {
  async list(
    organizationId: string,
    input: {
      q?: string
      includeArchived?: boolean
      page: number
      pageSize: number
    },
  ): Promise<{ items: Suppliers[]; total: number }> {
    const where: Prisma.SuppliersWhereInput = {
      organizationId,
      archivedAt: input.includeArchived ? undefined : null,
      name: input.q
        ? { contains: escapeLike(input.q), mode: 'insensitive' }
        : undefined,
    }
    const [items, total] = await Promise.all([
      prisma.suppliers.findMany({
        where,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        ...pageMeta(input.page, input.pageSize),
      }),
      prisma.suppliers.count({ where }),
    ])
    return { items, total }
  }

  create(
    organizationId: string,
    input: SupplierInput & { name: string },
  ): Promise<Suppliers> {
    return prisma.suppliers.create({ data: { ...input, organizationId } })
  }

  async update(
    organizationId: string,
    supplierId: string,
    input: SupplierInput,
  ): Promise<Suppliers> {
    const { count } = await prisma.suppliers.updateMany({
      where: { id: supplierId, organizationId },
      data: input,
    })
    if (count === 0) throw notFound('catalog:supplierNotFound')
    return this.get(organizationId, supplierId)
  }

  async archive(
    organizationId: string,
    supplierId: string,
  ): Promise<Suppliers> {
    const { count } = await prisma.suppliers.updateMany({
      where: { id: supplierId, organizationId },
      data: { archivedAt: new Date() },
    })
    if (count === 0) throw notFound('catalog:supplierNotFound')
    return this.get(organizationId, supplierId)
  }

  async get(organizationId: string, supplierId: string): Promise<Suppliers> {
    const row = await prisma.suppliers.findFirst({
      where: { id: supplierId, organizationId },
    })
    if (!row) throw notFound('catalog:supplierNotFound')
    return row
  }
}
