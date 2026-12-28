import { clientIp } from '@/utils/client-ip.js'
import { tp } from '@/utils/fastify.js'
import { problem } from '@/utils/send-problem.js'
import { requireStore, roleCan, storeGuard } from '@/utils/store.js'
import {
  aiErrorSchema,
  aiStatusSchema,
  chatAnswerResponseSchema,
  chatBodySchema,
  closingSummaryBodySchema,
  closingSummaryResponseSchema,
  closingSummarySaveBodySchema,
  closingSummarySavedSchema,
  confirmBodySchema,
  confirmResponseSchema,
  demoAskBodySchema,
  demoAskResponseSchema,
  demoQuestionsResponseSchema,
  discardResponseSchema,
  draftParamsSchema,
  draftViewSchema,
  extractionBodySchema,
  restockBodySchema,
  restockResponseSchema,
} from './schemas.js'

const use = { ai: ['use' as const] }

const errors = {
  400: aiErrorSchema,
  401: aiErrorSchema,
  403: aiErrorSchema,
  404: aiErrorSchema,
  409: aiErrorSchema,
  413: aiErrorSchema,
  415: aiErrorSchema,
  422: aiErrorSchema,
  429: aiErrorSchema,
  502: aiErrorSchema,
  503: aiErrorSchema,
}

/** Largest JSON body: a 10 MB photo as base64 plus the envelope. */
const EXTRACTION_BODY_LIMIT = 15 * 1024 * 1024

export const aiRoute = tp(async scope => {
  const { ai, aiDrafts } = scope.services

  // ── Status ────────────────────────────────────────────────────────────────

  scope.get(
    '/ai/status',
    {
      preValidation: storeGuard(scope, use),
      schema: {
        tags: ['AI'],
        operationId: 'getAiStatus',
        summary:
          'Is the AI on, which models, and how much of the month is used',
        response: { 200: aiStatusSchema, ...errors },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, use)
      if (!ctx) return reply
      return reply.status(200).send(await ai.status(ctx.organizationId))
    },
  )

  // ── Ask your store ────────────────────────────────────────────────────────

  scope.post(
    '/ai/chat',
    {
      preValidation: storeGuard(scope, use),
      schema: {
        tags: ['AI'],
        operationId: 'askStore',
        summary: 'Ask a question about your store (read-only, this store only)',
        body: chatBodySchema,
        response: { 200: chatAnswerResponseSchema, ...errors },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, use)
      if (!ctx) return reply
      return reply
        .status(200)
        .send(await ai.chat(ctx, request.body, request.lang))
    },
  )

  // ── Photo / invoice ───────────────────────────────────────────────────────

  scope.post(
    '/ai/extractions',
    {
      bodyLimit: EXTRACTION_BODY_LIMIT,
      preValidation: storeGuard(scope, use),
      schema: {
        tags: ['AI'],
        operationId: 'createAiExtraction',
        summary:
          'Read a product photo or supplier invoice into a draft to review (nothing is saved yet)',
        body: extractionBodySchema,
        response: { 200: draftViewSchema, ...errors },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, use)
      if (!ctx) return reply
      return reply
        .status(200)
        .send(
          await aiDrafts.extract(ctx, request.body.dataBase64, request.lang),
        )
    },
  )

  scope.get(
    '/ai/drafts/:draftId',
    {
      preValidation: storeGuard(scope, use),
      schema: {
        tags: ['AI'],
        operationId: 'getAiDraft',
        summary: 'A draft (photo reading or restock plan)',
        params: draftParamsSchema,
        response: { 200: draftViewSchema, ...errors },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, use)
      if (!ctx) return reply
      return reply
        .status(200)
        .send(await aiDrafts.get(ctx.organizationId, request.params.draftId))
    },
  )

  scope.post(
    '/ai/drafts/:draftId/confirm',
    {
      preValidation: storeGuard(scope, use),
      schema: {
        tags: ['AI'],
        operationId: 'confirmAiDraft',
        summary:
          'Confirm the reviewed lines: creates the new products and registers the purchase',
        params: draftParamsSchema,
        body: confirmBodySchema,
        response: { 200: confirmResponseSchema, ...errors },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, use)
      if (!ctx) return reply
      // The write goes through the normal rules: the caller needs them too.
      if (!roleCan(ctx.role, { catalog: ['create'], stock: ['adjust'] }))
        return reply
          .status(403)
          .send(problem(request, 403, request.t('store:forbidden')))
      const result = await aiDrafts.confirm(
        ctx,
        request.params.draftId,
        request.body,
      )
      return reply.status(200).send({ ...result, status: 'CONFIRMED' as const })
    },
  )

  scope.post(
    '/ai/drafts/:draftId/discard',
    {
      preValidation: storeGuard(scope, use),
      schema: {
        tags: ['AI'],
        operationId: 'discardAiDraft',
        summary: 'Throw a draft away',
        params: draftParamsSchema,
        response: { 200: discardResponseSchema, ...errors },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, use)
      if (!ctx) return reply
      return reply
        .status(200)
        .send(await aiDrafts.discard(ctx, request.params.draftId))
    },
  )

  // ── Closing summary ───────────────────────────────────────────────────────

  scope.post(
    '/ai/closing-summary',
    {
      preValidation: storeGuard(scope, use),
      schema: {
        tags: ['AI'],
        operationId: 'createClosingSummary',
        summary:
          'Summary of a closed cash session (fixed text when the AI is off or over quota)',
        body: closingSummaryBodySchema,
        response: { 200: closingSummaryResponseSchema, ...errors },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, use)
      if (!ctx) return reply
      return reply
        .status(200)
        .send(
          await ai.closingSummary(
            ctx,
            request.body.cashSessionId,
            request.lang,
          ),
        )
    },
  )

  scope.post(
    '/ai/closing-summary/save',
    {
      preValidation: storeGuard(scope, use),
      schema: {
        tags: ['AI'],
        operationId: 'saveClosingSummary',
        summary: 'Attach the summary to the closed cash session',
        body: closingSummarySaveBodySchema,
        response: { 200: closingSummarySavedSchema, ...errors },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, use)
      if (!ctx) return reply
      return reply
        .status(200)
        .send(
          await ai.saveClosingSummary(
            ctx,
            request.body.cashSessionId,
            request.body.summary,
          ),
        )
    },
  )

  // ── Restock ───────────────────────────────────────────────────────────────

  scope.post(
    '/ai/restock',
    {
      preValidation: storeGuard(scope, use),
      schema: {
        tags: ['AI'],
        operationId: 'createRestockSuggestion',
        summary:
          'What to buy: quantities are computed by the server, the AI only explains',
        body: restockBodySchema,
        response: { 200: restockResponseSchema, ...errors },
      },
    },
    async (request, reply) => {
      const ctx = await requireStore(scope, request, reply, use)
      if (!ctx) return reply
      return reply
        .status(200)
        .send(await ai.restock(ctx, request.body.targetDays, request.lang))
    },
  )

  // ── Public demo (no session) ──────────────────────────────────────────────

  scope.get(
    '/ai/demo/questions',
    {
      config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
      schema: {
        tags: ['AI demo'],
        operationId: 'getAiDemoQuestions',
        summary: 'Suggested questions of the public demo',
        response: { 200: demoQuestionsResponseSchema, 429: aiErrorSchema },
      },
    },
    async (request, reply) =>
      reply.status(200).send(await ai.demoQuestions(request.lang)),
  )

  scope.post(
    '/ai/demo/ask',
    {
      config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
      schema: {
        tags: ['AI demo'],
        operationId: 'askAiDemo',
        summary:
          'Ask the demo store: suggested questions are free (cached), typed ones are limited',
        body: demoAskBodySchema,
        response: {
          200: demoAskResponseSchema,
          400: aiErrorSchema,
          404: aiErrorSchema,
          422: aiErrorSchema,
          429: aiErrorSchema,
          502: aiErrorSchema,
          503: aiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const visitor = `${clientIp(request)}|${request.headers['user-agent'] ?? ''}`
      return reply
        .status(200)
        .send(await ai.demoAsk(request.body, visitor, request.lang))
    },
  )
})
