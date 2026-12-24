import { tp } from '@/utils/fastify.js'
import { requireStore, storeGuard } from '@/utils/store.js'
import {
  auditErrorSchema,
  auditListResponseSchema,
  listAuditQuerySchema,
} from './schemas.js'

/**
 * Trilha de auditoria (#8). `GET /audit` devolve as ações sensíveis da loja
 * ativa (mais recentes primeiro). Só o dono lê: a trilha mostra quem fez o quê
 * e com e-mails de membros.
 */
export const auditRoute = tp(async scope => {
  const { audit } = scope.services

  scope.get(
    '/audit',
    {
      preValidation: storeGuard(scope, { audit: ['read'] }),
      schema: {
        tags: ['Audit'],
        operationId: 'listAuditLogs',
        summary: 'Trilha de auditoria da loja ativa (somente dono)',
        querystring: listAuditQuerySchema,
        response: {
          200: auditListResponseSchema,
          401: auditErrorSchema,
          403: auditErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        audit: ['read'],
      })
      if (!ctx) return reply
      const logs = await audit.listLabelled(
        ctx.organizationId,
        request.query.limit,
      )
      return reply.status(200).send({
        entries: logs.map(log => ({
          id: log.id,
          actorId: log.actorId,
          actorName: log.actorName,
          action: log.action,
          targetType: log.targetType,
          targetId: log.targetId,
          targetLabel: log.targetLabel,
          metadata: log.metadata ?? null,
          ip: log.ip,
          createdAt: log.createdAt.toISOString(),
        })),
      })
    },
  )
})
