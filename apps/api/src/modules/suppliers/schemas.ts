import { z } from 'zod'
import { paginationQuerySchema, queryBoolean } from '@/utils/pagination.js'
import { problemSchema } from '@/utils/problem.js'

export const supplierSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  /** CNPJ or CPF, digits only. */
  document: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  notes: z.string().nullable(),
  archivedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

const nullableText = (max: number) =>
  z.string().trim().max(max).nullable().optional()

export const createSupplierBodySchema = z.object({
  name: z.string().trim().min(1).max(200),
  document: z
    .string()
    .regex(/^\d{11}$|^\d{14}$/, 'CPF or CNPJ, digits only')
    .nullable()
    .optional(),
  phone: nullableText(40),
  email: z.string().trim().email().max(200).nullable().optional(),
  notes: nullableText(2000),
})

export const updateSupplierBodySchema = createSupplierBodySchema.partial()

export const supplierParamsSchema = z.object({ supplierId: z.string().uuid() })

export const listSuppliersQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().min(1).max(100).optional(),
  includeArchived: queryBoolean.optional(),
})

export const listSuppliersResponseSchema = z.object({
  items: z.array(supplierSchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
})

export const supplierErrorSchema = problemSchema
