import { toProduct } from '@/modules/catalog/mappers.js'
import { productResponseSchema } from '@/modules/catalog/schemas.js'
import { tp } from '@/utils/fastify.js'
import { requireStore, storeGuard } from '@/utils/store.js'
import {
  barcodeErrorSchema,
  generateParamsSchema,
  suggestionParamsSchema,
  suggestionResponseSchema,
} from './schemas.js'

const errors = {
  400: barcodeErrorSchema,
  401: barcodeErrorSchema,
  403: barcodeErrorSchema,
  404: barcodeErrorSchema,
}

/**
 * Barcodes for any product: name/brand/photo suggestion from public bases, and
 * in-house EAN-13 generation. See docs/architecture/0008-barcode-lookup.md.
 */
export const barcodesRoute = tp(async scope => {
  const { barcodes, catalog } = scope.services

  scope.get(
    '/barcodes/:code/suggestion',
    {
      // Owner and manager only: it feeds product creation, which cashiers cannot do.
      preValidation: storeGuard(scope, { catalog: ['create'] }),
      schema: {
        tags: ['Barcodes'],
        operationId: 'suggestBarcode',
        summary:
          'Suggest name, brand and photo for a barcode (never creates a product)',
        params: suggestionParamsSchema,
        response: {
          200: suggestionResponseSchema,
          ...errors,
          429: barcodeErrorSchema,
          503: barcodeErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        catalog: ['create'],
      })
      if (!ctx) return reply
      const suggestion = await barcodes.suggest(
        ctx.organizationId,
        request.params.code,
      )
      return reply.status(200).send(suggestion)
    },
  )

  scope.post(
    '/variants/:variantId/barcodes/generate',
    {
      preValidation: storeGuard(scope, { catalog: ['update'] }),
      schema: {
        tags: ['Barcodes'],
        operationId: 'generateBarcode',
        summary: 'Generate an in-house EAN-13 for a variant without a barcode',
        params: generateParamsSchema,
        response: {
          201: productResponseSchema,
          ...errors,
          409: barcodeErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        catalog: ['update'],
      })
      if (!ctx) return reply
      const productId = await barcodes.generate(
        ctx.organizationId,
        request.params.variantId,
      )
      const product = await catalog.getProduct(ctx.organizationId, productId)
      return reply.status(201).send(toProduct(product, true))
    },
  )
})
