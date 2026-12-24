import { z } from 'zod'

/** Page-based pagination shared by list endpoints. */
export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
})

export function pageMeta(page: number, pageSize: number) {
  return { skip: (page - 1) * pageSize, take: pageSize }
}

export const queryBoolean = z
  .enum(['true', 'false'])
  .transform(value => value === 'true')

/** Escapes `%`, `_` and `\` so user text in a LIKE/ILIKE pattern is literal. */
export const escapeLike = (text: string) => text.replace(/[\\%_]/g, '\\$&')
