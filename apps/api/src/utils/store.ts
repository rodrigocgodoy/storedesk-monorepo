import { prisma } from '@repo/database'
import { roles, type StoreRole, type statement } from '@repo/utils/permissions'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { getAuthSession } from '@/utils/auth.js'
import { problem } from '@/utils/send-problem.js'

/** Who is calling and for which store. `organizationId` ALWAYS comes from here. */
export type StoreContext = {
  userId: string
  organizationId: string
  role: StoreRole
}

type Permissions = {
  [K in keyof typeof statement]?: (typeof statement)[K][number][]
}

type StoreScope = Parameters<typeof getAuthSession>[0]

/**
 * Parses `member.role`. It may hold several comma-separated roles; the first
 * known one wins. Anything unknown (legacy `member`/`admin`) is treated as
 * cashier, the least privileged role.
 */
export function parseStoreRole(raw: string | null | undefined): StoreRole {
  for (const part of (raw ?? '').split(',')) {
    const role = part.trim()
    if (role in roles) return role as StoreRole
  }
  return 'cashier'
}

/** Can this role do everything in `permissions`? */
export function roleCan(role: StoreRole, permissions: Permissions): boolean {
  return roles[role].authorize(permissions as never).success
}

/**
 * Resolves the session, the active store and the caller's role, and checks
 * `permissions`. On failure it sends the problem response and returns null:
 *
 * ```ts
 * const ctx = await requireStore(scope, request, reply, { catalog: ['create'] })
 * if (!ctx) return reply
 * ```
 * 401 = no session; 403 = no active store, not a member, or role too low.
 */
export async function requireStore(
  scope: StoreScope,
  request: FastifyRequest,
  reply: FastifyReply,
  permissions: Permissions,
): Promise<StoreContext | null> {
  // The route's `preValidation` guard already resolved it.
  const cached = resolved.get(request)
  if (cached) return cached
  const session = await getAuthSession(scope, request)
  if (!session) {
    reply
      .status(401)
      .send(problem(request, 401, request.t('payment:unauthorized')))
    return null
  }
  if (!session.activeOrganizationId) {
    reply
      .status(403)
      .send(problem(request, 403, request.t('store:noActiveStore')))
    return null
  }
  const member = await prisma.member.findFirst({
    where: {
      userId: session.userId,
      organizationId: session.activeOrganizationId,
    },
    select: { role: true },
  })
  if (!member) {
    reply
      .status(403)
      .send(problem(request, 403, request.t('store:noActiveStore')))
    return null
  }
  const role = parseStoreRole(member.role)
  if (!roleCan(role, permissions)) {
    reply.status(403).send(problem(request, 403, request.t('store:forbidden')))
    return null
  }
  const ctx = {
    userId: session.userId,
    organizationId: session.activeOrganizationId,
    role,
  }
  resolved.set(request, ctx)
  return ctx
}

const resolved = new WeakMap<FastifyRequest, StoreContext>()

const LONE_SURROGATE =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/

/** True when a string cannot be stored in Postgres text/jsonb (NUL or lone surrogate). */
function hasUnstorableText(value: unknown, depth = 0): boolean {
  if (typeof value === 'string') {
    return value.includes('\u0000') || LONE_SURROGATE.test(value)
  }
  if (depth > 20 || value === null || typeof value !== 'object') return false
  if (Array.isArray(value))
    return value.some(v => hasUnstorableText(v, depth + 1))
  return Object.entries(value).some(
    ([key, v]) =>
      hasUnstorableText(key, depth + 1) || hasUnstorableText(v, depth + 1),
  )
}

/**
 * `preValidation` hook for every store route. Order matters: session and role
 * first (anonymous gets 401, a cashier on a manager route gets 403, never 400),
 * then a shared check that refuses text Postgres cannot store (400), so a NUL
 * character or lone surrogate in any body, query or param never reaches the
 * database as a 500.
 */
export function storeGuard(scope: StoreScope, permissions: Permissions) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const ctx = await requireStore(scope, request, reply, permissions)
    if (!ctx) return reply
    if (
      hasUnstorableText(request.body) ||
      hasUnstorableText(request.query) ||
      hasUnstorableText(request.params)
    ) {
      return reply
        .status(400)
        .send(problem(request, 400, request.t('validation:invalidRequest')))
    }
  }
}
