import { z } from 'zod'
import { problemSchema } from '@/utils/problem.js'

export const auditEntrySchema = z.object({
  id: z.string(),
  actorId: z.string().nullable(),
  /** Name (or e-mail) of the author, when the user still exists. */
  actorName: z.string().nullable(),
  action: z.string(),
  targetType: z.string().nullable(),
  targetId: z.string().nullable(),
  /** Human label of the target: member e-mail, team or store name. */
  targetLabel: z.string().nullable(),
  metadata: z.unknown().nullable(),
  ip: z.string().nullable(),
  createdAt: z.string(),
})

export const listAuditQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
})

export const auditListResponseSchema = z.object({
  entries: z.array(auditEntrySchema),
})

/**
 * Erros deste módulo seguem Problem Details (RFC 9457), igual ao resto da
 * API. O alias mantém o nome já usado nas rotas. Ver `utils/problem.ts`.
 */
export const auditErrorSchema = problemSchema
