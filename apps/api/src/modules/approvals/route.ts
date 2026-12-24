import { AUDIT_ACTIONS } from '@/modules/audit/actions.js'
import { requestMeta } from '@/modules/audit/request.js'
import { tp } from '@/utils/fastify.js'
import { requireStore, storeGuard } from '@/utils/store.js'
import {
  approvalErrorSchema,
  checkPinBodySchema,
  checkPinResponseSchema,
  pinStatusSchema,
  setPinBodySchema,
} from './schemas.js'

const errors = {
  400: approvalErrorSchema,
  401: approvalErrorSchema,
  403: approvalErrorSchema,
}

/** Approval PIN of owners and managers, and the check the POS runs before it sends. */
export const approvalsRoute = tp(async scope => {
  const { approvals, audit } = scope.services

  scope.put(
    '/approval-pin',
    {
      preValidation: storeGuard(scope, { approvalPin: ['manage'] }),
      schema: {
        tags: ['Approvals'],
        operationId: 'setApprovalPin',
        summary:
          'Set my approval PIN, or change it with the current PIN or password (owner and manager)',
        body: setPinBodySchema,
        response: {
          200: pinStatusSchema,
          ...errors,
          429: approvalErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        approvalPin: ['manage'],
      })
      if (!ctx) return reply
      await approvals.confirmChange(
        ctx.organizationId,
        ctx.userId,
        request.body,
      )
      await approvals.setPin(ctx.organizationId, ctx.userId, request.body.pin)
      await audit.record({
        action: AUDIT_ACTIONS.approvalPinSet,
        actorId: ctx.userId,
        organizationId: ctx.organizationId,
        targetType: 'approval_pin',
        targetId: ctx.userId,
        ...requestMeta(request),
      })
      return reply.status(200).send({ isSet: true })
    },
  )

  scope.get(
    '/approval-pin',
    {
      preValidation: storeGuard(scope, { approvalPin: ['manage'] }),
      schema: {
        tags: ['Approvals'],
        operationId: 'getApprovalPinStatus',
        summary: 'Do I have an approval PIN? (never returns the PIN)',
        response: { 200: pinStatusSchema, ...errors },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        approvalPin: ['manage'],
      })
      if (!ctx) return reply
      return reply.status(200).send({
        isSet: await approvals.hasPin(ctx.organizationId, ctx.userId),
      })
    },
  )

  scope.post(
    '/approvals/check',
    {
      preValidation: storeGuard(scope, { sale: ['create'] }),
      schema: {
        tags: ['Approvals'],
        operationId: 'checkApprovalPin',
        summary: 'Check a manager PIN without using it (rate limited)',
        body: checkPinBodySchema,
        response: {
          200: checkPinResponseSchema,
          ...errors,
          429: approvalErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, {
        sale: ['create'],
      })
      if (!ctx) return reply
      const { approverId } = await approvals.verify(
        ctx.organizationId,
        ctx.userId,
        request.body.pin,
      )
      return reply.status(200).send({
        approved: true,
        approverName: await approvals.approverName(approverId),
      })
    },
  )
})
