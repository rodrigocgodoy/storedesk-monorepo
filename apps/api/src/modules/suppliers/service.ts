import { type Prisma, prisma, type Suppliers } from '@repo/database'
import { notFound } from '@/utils/domain-error.js'
import { escapeLike, pageMeta } from '@/utils/pagination.js'

export type SupplierInput = {
  name?: string
  document?: string | null
  phone?: string | null
  email?: string | null
  notes?: string | null
  contactName?: string | null
  whatsapp?: string | null
  leadTimeDays?: number | null
}

export type SupplierView = Suppliers & {
  productsCount: number
  lastPurchaseAt: Date | null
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
  ): Promise<{ items: SupplierView[]; total: number }> {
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
    return { items: await this.withStats(organizationId, items), total }
  }

  async create(
    organizationId: string,
    input: SupplierInput & { name: string },
  ): Promise<SupplierView> {
    const row = await prisma.suppliers.create({
      data: { ...input, organizationId },
    })
    return this.one(organizationId, row)
  }

  async update(
    organizationId: string,
    supplierId: string,
    input: SupplierInput,
  ): Promise<SupplierView> {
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
  ): Promise<SupplierView> {
    const { count } = await prisma.suppliers.updateMany({
      where: { id: supplierId, organizationId },
      data: { archivedAt: new Date() },
    })
    if (count === 0) throw notFound('catalog:supplierNotFound')
    return this.get(organizationId, supplierId)
  }

  async get(organizationId: string, supplierId: string): Promise<SupplierView> {
    const row = await prisma.suppliers.findFirst({
      where: { id: supplierId, organizationId },
    })
    if (!row) throw notFound('catalog:supplierNotFound')
    return this.one(organizationId, row)
  }

  private async one(
    organizationId: string,
    row: Suppliers,
  ): Promise<SupplierView> {
    const [view] = await this.withStats(organizationId, [row])
    return view as SupplierView
  }

  /** Adds the product count and the last received purchase, in two grouped queries. */
  private async withStats(
    organizationId: string,
    rows: Suppliers[],
  ): Promise<SupplierView[]> {
    const ids = rows.map(r => r.id)
    if (ids.length === 0) return []
    const [products, purchases] = await Promise.all([
      prisma.products.groupBy({
        by: ['supplierId'],
        where: { organizationId, supplierId: { in: ids }, isActive: true },
        _count: { _all: true },
      }),
      prisma.purchases.groupBy({
        by: ['supplierId'],
        where: {
          organizationId,
          supplierId: { in: ids },
          status: 'RECEIVED',
        },
        _max: { receivedAt: true },
      }),
    ])
    const counts = new Map(products.map(p => [p.supplierId, p._count._all]))
    const last = new Map(purchases.map(p => [p.supplierId, p._max.receivedAt]))
    return rows.map(r => ({
      ...r,
      productsCount: counts.get(r.id) ?? 0,
      lastPurchaseAt: last.get(r.id) ?? null,
    }))
  }
}
