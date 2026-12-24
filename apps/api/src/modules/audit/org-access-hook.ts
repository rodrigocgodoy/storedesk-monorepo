import { prisma } from '@repo/database'
import {
  APIError,
  type createAuthMiddleware,
  getSessionFromCtx,
  isAPIError,
} from 'better-auth/api'
import { parseStoreRole } from '@/utils/store.js'

/**
 * Organization routes whose answer lists people (names, e-mails) and that the
 * plugin lets any member read. Only the owner runs the team (ADR 0005), so the
 * cashier and the manager get 403 instead of the list.
 */
const OWNER_ONLY_READS = new Set([
  '/organization/list-members',
  '/organization/list-invitations',
])

/** Better Auth answers 401 when a signed-in member is refused: that is a 403. */
const REFUSED_WITH_401 = new Set([
  '/organization/remove-member',
  '/organization/update-member-role',
  '/organization/invite-member',
  '/organization/cancel-invitation',
])

type AuthCtx = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0]

/** Owner-only reads of people lists. */
export async function enforceOwnerOnlyReads(ctx: AuthCtx) {
  if (!ctx.path || !OWNER_ONLY_READS.has(ctx.path)) return
  const session = (await getSessionFromCtx(ctx).catch(() => null)) as {
    user?: { id?: string }
    session?: { activeOrganizationId?: string | null }
  } | null
  const userId = session?.user?.id
  if (!userId) return // the plugin answers 401 itself
  const query = (ctx.query ?? {}) as Record<string, unknown>
  const organizationId =
    (typeof query.organizationId === 'string' && query.organizationId) ||
    session?.session?.activeOrganizationId ||
    ''
  const member = await prisma.member.findFirst({
    where: { userId, organizationId },
    select: { role: true },
  })
  // Not a member: the plugin refuses it its own way.
  if (!member) return
  if (parseStoreRole(member.role) !== 'owner') {
    throw new APIError('FORBIDDEN', {
      message: 'Only the store owner can see the team.',
    })
  }
}

/**
 * The store switcher and the cashier app need get-full-organization for the
 * store itself, so it is not refused; the people lists are emptied for everyone
 * but the owner. Fails closed: unknown role means no lists.
 */
export async function hidePeopleFromNonOwners(ctx: AuthCtx) {
  if (ctx.path !== '/organization/get-full-organization') return
  const returned = ctx.context.returned as
    | { id?: string; members?: unknown; invitations?: unknown }
    | null
    | undefined
  if (!returned?.id || isAPIError(returned)) return
  const session = (await getSessionFromCtx(ctx).catch(() => null)) as {
    user?: { id?: string }
  } | null
  const userId = session?.user?.id
  const member = userId
    ? await prisma.member.findFirst({
        where: { userId, organizationId: returned.id },
        select: { role: true },
      })
    : null
  if (member && parseStoreRole(member.role) === 'owner') return
  return ctx.json({ ...returned, members: [], invitations: [] })
}

/** A refused team action is 403, not 401. */
export async function remapRefusedTo403(
  ctx: AuthCtx,
): Promise<Response | undefined> {
  if (!ctx.path || !REFUSED_WITH_401.has(ctx.path)) return
  const returned = ctx.context.returned as unknown
  if (!isAPIError(returned)) return
  if (returned.statusCode !== 401) return
  const session = (await getSessionFromCtx(ctx).catch(() => null)) as {
    user?: { id?: string }
  } | null
  // A real "not signed in" stays 401.
  if (!session?.user?.id) return
  // The reply keeps the status of the original failure when only the error
  // object is swapped, so answer with a ready response carrying 403.
  return new Response(
    JSON.stringify({ message: returned.message, code: returned.body?.code }),
    { status: 403, headers: { 'content-type': 'application/json' } },
  )
}
