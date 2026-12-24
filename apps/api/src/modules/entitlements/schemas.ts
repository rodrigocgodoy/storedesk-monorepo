import { z } from 'zod'
import { problemSchema } from '@/utils/problem.js'
import { CLIENT_TRACKABLE_METRICS } from './quota.js'

/** Resultado de quota de uma métrica (limite vs uso). `null` = ilimitado. */
export const quotaSchema = z.object({
  metric: z.string(),
  limit: z.number().int().nullable(),
  used: z.number().int(),
  remaining: z.number().int().nullable(),
  unlimited: z.boolean(),
  allowed: z.boolean(),
})

export const entitlementsResponseSchema = z.object({
  /** Período de uso (mensal, "YYYY-MM"). */
  period: z.string(),
  metrics: z.array(quotaSchema),
})

export const trackBodySchema = z.object({
  /**
   * Métrica medida a consumir. Lista fechada: métricas que custam dinheiro
   * (`ai*`) só o servidor mede.
   */
  metric: z.enum(CLIENT_TRACKABLE_METRICS),
  /** Quantidade (default 1). */
  amount: z.number().int().positive().max(1000).optional(),
})

/**
 * Erros deste módulo seguem Problem Details (RFC 9457), igual ao resto da
 * API. O alias mantém o nome já usado nas rotas. Ver `utils/problem.ts`.
 */
export const entitlementsErrorSchema = problemSchema
