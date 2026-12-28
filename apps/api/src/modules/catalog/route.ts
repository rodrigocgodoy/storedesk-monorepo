import { AUDIT_ACTIONS } from '@/modules/audit/actions.js'
import { requestMeta } from '@/modules/audit/request.js'
import { countDemoUpload } from '@/modules/demo/uploads.js'
import { isStorageEnabled } from '@/modules/storage/client.js'
import { clientIp } from '@/utils/client-ip.js'
import { DomainError } from '@/utils/domain-error.js'
import { tp } from '@/utils/fastify.js'
import { requireStore, roleCan, storeGuard } from '@/utils/store.js'
import { toProduct } from './mappers.js'
import {
  addBarcodeBodySchema,
  barcodeCodeParamsSchema,
  barcodeParamsSchema,
  catalogErrorSchema,
  categoryParamsSchema,
  categorySchema,
  createCategoryBodySchema,
  createProductBodySchema,
  createVariantBodySchema,
  deleteResponseSchema,
  listCategoriesResponseSchema,
  listProductsQuerySchema,
  listProductsResponseSchema,
  productImageUploadBodySchema,
  productImageUploadResponseSchema,
  productParamsSchema,
  productResponseSchema,
  quickProductBodySchema,
  quickProductErrorSchema,
  setImageBodySchema,
  updateCategoryBodySchema,
  updateProductBodySchema,
  updateVariantBodySchema,
  variantLookupResponseSchema,
  variantParamsSchema,
} from './schemas.js'

const readErrors = {
  401: catalogErrorSchema,
  403: catalogErrorSchema,
  404: catalogErrorSchema,
}

/**
 * Catalog: categories, products with variants and barcodes, scan lookup.
 * Owner and manager manage; cashiers read WITHOUT cost or supplier.
 */
export const catalogRoute = tp(async scope => {
  const { catalog, storage } = scope.services
  const seesCost = (role: Parameters<typeof roleCan>[0]) =>
    roleCan(role, { stockCost: ['read'] })

  // ── Categories ────────────────────────────────────────────────────────────

  scope.get(
    '/categories',
    {
      preValidation: storeGuard(scope, { catalog: ['read'] }),
      schema: {
        tags: ['Catalog'],
        operationId: 'listCategories',
        summary: 'List categories',
        response: {
          200: listCategoriesResponseSchema,
          401: catalogErrorSchema,
          403: catalogErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        catalog: ['read'],
      })
      if (!ctx) return reply
      const rows = await catalog.listCategories(ctx.organizationId)
      return reply.status(200).send({
        items: rows.map(c => ({
          id: c.id,
          name: c.name,
          parentId: c.parentId,
          sortOrder: c.sortOrder,
        })),
      })
    },
  )

  scope.post(
    '/categories',
    {
      preValidation: storeGuard(scope, { catalog: ['create'] }),
      schema: {
        tags: ['Catalog'],
        operationId: 'createCategory',
        summary: 'Create a category',
        body: createCategoryBodySchema,
        response: {
          201: categorySchema,
          ...readErrors,
          409: catalogErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        catalog: ['create'],
      })
      if (!ctx) return reply
      const c = await catalog.createCategory(ctx.organizationId, request.body)
      return reply.status(201).send({
        id: c.id,
        name: c.name,
        parentId: c.parentId,
        sortOrder: c.sortOrder,
      })
    },
  )

  scope.patch(
    '/categories/:categoryId',
    {
      preValidation: storeGuard(scope, { catalog: ['update'] }),
      schema: {
        tags: ['Catalog'],
        operationId: 'updateCategory',
        summary: 'Update a category',
        params: categoryParamsSchema,
        body: updateCategoryBodySchema,
        response: {
          200: categorySchema,
          400: catalogErrorSchema,
          ...readErrors,
          409: catalogErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        catalog: ['update'],
      })
      if (!ctx) return reply
      const c = await catalog.updateCategory(
        ctx.organizationId,
        request.params.categoryId,
        request.body,
      )
      return reply.status(200).send({
        id: c.id,
        name: c.name,
        parentId: c.parentId,
        sortOrder: c.sortOrder,
      })
    },
  )

  scope.delete(
    '/categories/:categoryId',
    {
      preValidation: storeGuard(scope, { catalog: ['delete'] }),
      schema: {
        tags: ['Catalog'],
        operationId: 'deleteCategory',
        summary: 'Delete a category (its products are kept, without category)',
        params: categoryParamsSchema,
        response: { 200: deleteResponseSchema, ...readErrors },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        catalog: ['delete'],
      })
      if (!ctx) return reply
      await catalog.deleteCategory(
        ctx.organizationId,
        request.params.categoryId,
      )
      return reply.status(200).send({ deleted: true })
    },
  )

  // ── Products ──────────────────────────────────────────────────────────────

  scope.get(
    '/products',
    {
      preValidation: storeGuard(scope, { catalog: ['read'] }),
      schema: {
        tags: ['Catalog'],
        operationId: 'listProducts',
        summary: 'List or search products by name, SKU or barcode',
        querystring: listProductsQuerySchema,
        response: {
          200: listProductsResponseSchema,
          401: catalogErrorSchema,
          403: catalogErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        catalog: ['read'],
      })
      if (!ctx) return reply
      // Cashiers only ever see products that can be sold.
      const query = seesCost(ctx.role)
        ? request.query
        : { ...request.query, includeArchived: false }
      const { items, total } = await catalog.listProducts(
        ctx.organizationId,
        query,
      )
      return reply.status(200).send({
        items: items.map(p => toProduct(p, seesCost(ctx.role))),
        total,
        page: request.query.page,
        pageSize: request.query.pageSize,
      } as never)
    },
  )

  scope.get(
    '/products/:productId',
    {
      preValidation: storeGuard(scope, { catalog: ['read'] }),
      schema: {
        tags: ['Catalog'],
        operationId: 'getProduct',
        summary: 'Get a product with its variants',
        params: productParamsSchema,
        response: { 200: productResponseSchema, ...readErrors },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        catalog: ['read'],
      })
      if (!ctx) return reply
      const full = seesCost(ctx.role)
      const product = await catalog.getProduct(
        ctx.organizationId,
        request.params.productId,
        full,
      )
      return reply.status(200).send(toProduct(product, full))
    },
  )

  scope.post(
    '/products/quick',
    {
      preValidation: storeGuard(scope, { sale: ['read'] }),
      schema: {
        tags: ['Catalog'],
        operationId: 'createQuickProduct',
        summary:
          'Register an unknown barcode in one request: name, price and code (cashier: manager PIN)',
        body: quickProductBodySchema,
        response: {
          201: productResponseSchema,
          400: catalogErrorSchema,
          401: catalogErrorSchema,
          403: quickProductErrorSchema,
          404: catalogErrorSchema,
          409: catalogErrorSchema,
          429: quickProductErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        sale: ['read'],
      })
      if (!ctx) return reply
      // Owner and manager approve themselves; a cashier needs the manager PIN.
      const { approverId } = await scope.services.approvals.resolve(
        ctx,
        request.body.approval?.pin,
        'quickProduct',
      )
      const product = await catalog.createQuickProduct(
        ctx.organizationId,
        ctx.userId,
        request.body,
      )
      await scope.services.audit.record({
        action: AUDIT_ACTIONS.quickProductCreate,
        actorId: ctx.userId,
        organizationId: ctx.organizationId,
        targetType: 'product',
        targetId: product.id,
        metadata: {
          name: product.name,
          priceCents: request.body.priceCents,
          barcode: request.body.barcode,
          approvedById: approverId,
        },
        ...requestMeta(request),
      })
      return reply.status(201).send(toProduct(product, true))
    },
  )

  scope.post(
    '/products',
    {
      preValidation: storeGuard(scope, { catalog: ['create'] }),
      schema: {
        tags: ['Catalog'],
        operationId: 'createProduct',
        summary:
          'Create a product with its variants (and optional opening stock)',
        body: createProductBodySchema,
        response: {
          201: productResponseSchema,
          400: catalogErrorSchema,
          ...readErrors,
          409: catalogErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        catalog: ['create'],
      })
      if (!ctx) return reply
      const product = await catalog.createProduct(
        ctx.organizationId,
        ctx.userId,
        request.body,
      )
      return reply.status(201).send(toProduct(product, true))
    },
  )

  scope.patch(
    '/products/:productId',
    {
      preValidation: storeGuard(scope, { catalog: ['update'] }),
      schema: {
        tags: ['Catalog'],
        operationId: 'updateProduct',
        summary: 'Update a product',
        params: productParamsSchema,
        body: updateProductBodySchema,
        response: { 200: productResponseSchema, ...readErrors },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        catalog: ['update'],
      })
      if (!ctx) return reply
      const product = await catalog.updateProduct(
        ctx.organizationId,
        request.params.productId,
        request.body,
      )
      return reply.status(200).send(toProduct(product, true))
    },
  )

  scope.post(
    '/products/:productId/archive',
    {
      preValidation: storeGuard(scope, { catalog: ['delete'] }),
      schema: {
        tags: ['Catalog'],
        operationId: 'archiveProduct',
        summary: 'Archive a product and its variants',
        params: productParamsSchema,
        response: { 200: productResponseSchema, ...readErrors },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        catalog: ['delete'],
      })
      if (!ctx) return reply
      const product = await catalog.archiveProduct(
        ctx.organizationId,
        request.params.productId,
      )
      return reply.status(200).send(toProduct(product, true))
    },
  )

  scope.post(
    '/products/:productId/restore',
    {
      preValidation: storeGuard(scope, { catalog: ['update'] }),
      schema: {
        tags: ['Catalog'],
        operationId: 'restoreProduct',
        summary:
          'Restore an archived product and the variants archived with it',
        params: productParamsSchema,
        response: { 200: productResponseSchema, ...readErrors },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        catalog: ['update'],
      })
      if (!ctx) return reply
      const product = await catalog.restoreProduct(
        ctx.organizationId,
        request.params.productId,
      )
      return reply.status(200).send(toProduct(product, true))
    },
  )

  // ── Variants ──────────────────────────────────────────────────────────────

  scope.post(
    '/products/:productId/variants',
    {
      preValidation: storeGuard(scope, { catalog: ['create'] }),
      schema: {
        tags: ['Catalog'],
        operationId: 'createVariant',
        summary: 'Add a variant (size/colour) to a product',
        params: productParamsSchema,
        body: createVariantBodySchema,
        response: {
          201: productResponseSchema,
          400: catalogErrorSchema,
          ...readErrors,
          409: catalogErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        catalog: ['create'],
      })
      if (!ctx) return reply
      const product = await catalog.createVariant(
        ctx.organizationId,
        ctx.userId,
        request.params.productId,
        request.body,
      )
      return reply.status(201).send(toProduct(product, true))
    },
  )

  scope.patch(
    '/variants/:variantId',
    {
      preValidation: storeGuard(scope, { catalog: ['update'] }),
      schema: {
        tags: ['Catalog'],
        operationId: 'updateVariant',
        summary: 'Update a variant (price, cost, SKU, minimum stock)',
        params: variantParamsSchema,
        body: updateVariantBodySchema,
        response: {
          200: productResponseSchema,
          400: catalogErrorSchema,
          ...readErrors,
          409: catalogErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        catalog: ['update'],
      })
      if (!ctx) return reply
      const product = await catalog.updateVariant(
        ctx.organizationId,
        request.params.variantId,
        request.body,
      )
      return reply.status(200).send(toProduct(product, true))
    },
  )

  scope.post(
    '/variants/:variantId/archive',
    {
      preValidation: storeGuard(scope, { catalog: ['delete'] }),
      schema: {
        tags: ['Catalog'],
        operationId: 'archiveVariant',
        summary: 'Archive a variant',
        params: variantParamsSchema,
        response: { 200: productResponseSchema, ...readErrors },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        catalog: ['delete'],
      })
      if (!ctx) return reply
      const product = await catalog.archiveVariant(
        ctx.organizationId,
        request.params.variantId,
      )
      return reply.status(200).send(toProduct(product, true))
    },
  )

  // ── Images ────────────────────────────────────────────────────────────────
  // Two steps: ask for a presigned POST, upload straight to storage, then
  // confirm the key. Owner and manager only. 503 when storage is not configured.

  const imageErrors = {
    ...readErrors,
    400: catalogErrorSchema,
    503: catalogErrorSchema,
  }

  /** After a photo is removed or replaced, drops the file nobody uses. */
  async function releaseImage(
    organizationId: string,
    previous: string | null,
    next: string | null,
  ) {
    if (!previous || previous === next || !isStorageEnabled) return
    if (await catalog.isImageKeyInUse(organizationId, previous)) return
    await storage.deleteProductImage(organizationId, previous)
  }

  scope.post(
    '/products/:productId/image-upload',
    {
      preValidation: storeGuard(scope, { catalog: ['update'] }),
      schema: {
        tags: ['Catalog'],
        operationId: 'createProductImageUpload',
        summary: 'Get a presigned upload for a product or variant photo',
        params: productParamsSchema,
        body: productImageUploadBodySchema,
        response: { 200: productImageUploadResponseSchema, ...imageErrors },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        catalog: ['update'],
      })
      if (!ctx) return reply
      if (!isStorageEnabled) {
        throw new DomainError(503, 'storage:notConfigured')
      }
      await catalog.assertProduct(ctx.organizationId, request.params.productId)
      countDemoUpload(clientIp(request))
      return reply
        .status(200)
        .send(
          await storage.presignProductImage(
            ctx.organizationId,
            request.params.productId,
            request.body.contentType,
          ),
        )
    },
  )

  scope.put(
    '/products/:productId/image',
    {
      preValidation: storeGuard(scope, { catalog: ['update'] }),
      schema: {
        tags: ['Catalog'],
        operationId: 'setProductImage',
        summary: 'Set or remove the photo of a product',
        params: productParamsSchema,
        body: setImageBodySchema,
        response: { 200: productResponseSchema, ...imageErrors },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        catalog: ['update'],
      })
      if (!ctx) return reply
      const { key } = request.body
      if (
        key &&
        !storage.isProductImageKey(
          ctx.organizationId,
          request.params.productId,
          key,
        )
      ) {
        throw new DomainError(400, 'catalog:imageKeyInvalid')
      }
      if (key) await storage.assertProductImageContent(key)
      const previous = await catalog.productImageKey(
        ctx.organizationId,
        request.params.productId,
      )
      const product = await catalog.setProductImage(
        ctx.organizationId,
        request.params.productId,
        key,
      )
      await releaseImage(ctx.organizationId, previous, key)
      return reply.status(200).send(toProduct(product, true))
    },
  )

  scope.put(
    '/variants/:variantId/image',
    {
      preValidation: storeGuard(scope, { catalog: ['update'] }),
      schema: {
        tags: ['Catalog'],
        operationId: 'setVariantImage',
        summary: 'Set or remove the photo of a variant',
        params: variantParamsSchema,
        body: setImageBodySchema,
        response: { 200: productResponseSchema, ...imageErrors },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        catalog: ['update'],
      })
      if (!ctx) return reply
      const { key } = request.body
      if (key) {
        const productId = await catalog.variantProductId(
          ctx.organizationId,
          request.params.variantId,
        )
        if (!storage.isProductImageKey(ctx.organizationId, productId, key)) {
          throw new DomainError(400, 'catalog:imageKeyInvalid')
        }
        await storage.assertProductImageContent(key)
      }
      const previous = await catalog.variantImageKey(
        ctx.organizationId,
        request.params.variantId,
      )
      const product = await catalog.setVariantImage(
        ctx.organizationId,
        request.params.variantId,
        key,
      )
      await releaseImage(ctx.organizationId, previous, key)
      return reply.status(200).send(toProduct(product, true))
    },
  )

  // ── Barcodes ──────────────────────────────────────────────────────────────

  scope.post(
    '/variants/:variantId/barcodes',
    {
      preValidation: storeGuard(scope, { catalog: ['update'] }),
      schema: {
        tags: ['Catalog'],
        operationId: 'addBarcode',
        summary: 'Add a barcode to a variant',
        params: variantParamsSchema,
        body: addBarcodeBodySchema,
        response: {
          201: productResponseSchema,
          ...readErrors,
          409: catalogErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        catalog: ['update'],
      })
      if (!ctx) return reply
      const product = await catalog.addBarcode(
        ctx.organizationId,
        request.params.variantId,
        request.body.code,
      )
      return reply.status(201).send(toProduct(product, true))
    },
  )

  scope.delete(
    '/barcodes/:barcodeId',
    {
      preValidation: storeGuard(scope, { catalog: ['update'] }),
      schema: {
        tags: ['Catalog'],
        operationId: 'removeBarcode',
        summary: 'Remove a barcode',
        params: barcodeParamsSchema,
        response: { 200: productResponseSchema, ...readErrors },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        catalog: ['update'],
      })
      if (!ctx) return reply
      const product = await catalog.removeBarcode(
        ctx.organizationId,
        request.params.barcodeId,
      )
      return reply.status(200).send(toProduct(product, true))
    },
  )

  scope.get(
    '/barcodes/:code',
    {
      preValidation: storeGuard(scope, { catalog: ['read'] }),
      schema: {
        tags: ['Catalog'],
        operationId: 'findVariantByBarcode',
        summary: 'Find a sellable variant by scanned barcode',
        params: barcodeCodeParamsSchema,
        response: { 200: variantLookupResponseSchema, ...readErrors },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        catalog: ['read'],
      })
      if (!ctx) return reply
      const row = await catalog.findVariantByBarcode(
        ctx.organizationId,
        request.params.code,
      )
      const v = row.variant
      const base = {
        barcode: row.code,
        variantId: v.id,
        productId: v.productId,
        productName: v.product.name,
        categoryId: v.product.categoryId,
        unit: v.product.unit,
        sku: v.sku,
        variantName: v.name,
        attributes:
          v.attributes &&
          typeof v.attributes === 'object' &&
          !Array.isArray(v.attributes)
            ? Object.fromEntries(
                Object.entries(v.attributes).map(([k, val]) => [
                  k,
                  String(val),
                ]),
              )
            : null,
        priceCents: v.priceCents,
        quantityMilli: v.stockLevel?.quantityMilli ?? 0,
        stockPending: v.stockPending,
      }
      return reply
        .status(200)
        .send(seesCost(ctx.role) ? { ...base, costCents: v.costCents } : base)
    },
  )
})
