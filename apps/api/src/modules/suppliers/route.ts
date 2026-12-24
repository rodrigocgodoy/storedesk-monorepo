import { tp } from '@/utils/fastify.js'
import { requireStore, storeGuard } from '@/utils/store.js'
import {
  createSupplierBodySchema,
  listSuppliersQuerySchema,
  listSuppliersResponseSchema,
  supplierErrorSchema,
  supplierParamsSchema,
  supplierSchema,
  updateSupplierBodySchema,
} from './schemas.js'
import type { SupplierView } from './service.js'

function toSupplier(s: SupplierView) {
  return {
    id: s.id,
    name: s.name,
    document: s.document,
    phone: s.phone,
    email: s.email,
    notes: s.notes,
    contactName: s.contactName,
    whatsapp: s.whatsapp,
    leadTimeDays: s.leadTimeDays,
    productsCount: s.productsCount,
    lastPurchaseAt: s.lastPurchaseAt?.toISOString() ?? null,
    archivedAt: s.archivedAt?.toISOString() ?? null,
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
  }
}

/** Suppliers (owner and manager only). */
export const suppliersRoute = tp(async scope => {
  const { suppliers } = scope.services

  scope.get(
    '/suppliers',
    {
      preValidation: storeGuard(scope, { supplier: ['read'] }),
      schema: {
        tags: ['Suppliers'],
        operationId: 'listSuppliers',
        summary: 'List suppliers',
        querystring: listSuppliersQuerySchema,
        response: {
          200: listSuppliersResponseSchema,
          401: supplierErrorSchema,
          403: supplierErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        supplier: ['read'],
      })
      if (!ctx) return reply
      const { items, total } = await suppliers.list(
        ctx.organizationId,
        request.query,
      )
      return reply.status(200).send({
        items: items.map(toSupplier),
        total,
        page: request.query.page,
        pageSize: request.query.pageSize,
      })
    },
  )

  scope.post(
    '/suppliers',
    {
      preValidation: storeGuard(scope, { supplier: ['create'] }),
      schema: {
        tags: ['Suppliers'],
        operationId: 'createSupplier',
        summary: 'Create a supplier',
        body: createSupplierBodySchema,
        response: {
          201: supplierSchema,
          401: supplierErrorSchema,
          403: supplierErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        supplier: ['create'],
      })
      if (!ctx) return reply
      const created = await suppliers.create(ctx.organizationId, request.body)
      return reply.status(201).send(toSupplier(created))
    },
  )

  scope.patch(
    '/suppliers/:supplierId',
    {
      preValidation: storeGuard(scope, { supplier: ['update'] }),
      schema: {
        tags: ['Suppliers'],
        operationId: 'updateSupplier',
        summary: 'Update a supplier',
        params: supplierParamsSchema,
        body: updateSupplierBodySchema,
        response: {
          200: supplierSchema,
          401: supplierErrorSchema,
          403: supplierErrorSchema,
          404: supplierErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        supplier: ['update'],
      })
      if (!ctx) return reply
      const updated = await suppliers.update(
        ctx.organizationId,
        request.params.supplierId,
        request.body,
      )
      return reply.status(200).send(toSupplier(updated))
    },
  )

  scope.post(
    '/suppliers/:supplierId/archive',
    {
      preValidation: storeGuard(scope, { supplier: ['delete'] }),
      schema: {
        tags: ['Suppliers'],
        operationId: 'archiveSupplier',
        summary: 'Archive a supplier',
        params: supplierParamsSchema,
        response: {
          200: supplierSchema,
          401: supplierErrorSchema,
          403: supplierErrorSchema,
          404: supplierErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        supplier: ['delete'],
      })
      if (!ctx) return reply
      const archived = await suppliers.archive(
        ctx.organizationId,
        request.params.supplierId,
      )
      return reply.status(200).send(toSupplier(archived))
    },
  )
})
