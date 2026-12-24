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
  return {
    userId: session.userId,
    organizationId: session.activeOrganizationId,
    role,
  }
}
