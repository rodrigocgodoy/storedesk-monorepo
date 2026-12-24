import { prisma } from '@repo/database'
import {
  createAuthMiddleware,
  getSessionFromCtx,
  isAPIError,
} from 'better-auth/api'
import { AUDIT_ORG_PATHS, targetTypeFromAction } from './actions.js'
import {
  hidePeopleFromNonOwners,
  remapRefusedTo403,
} from './org-access-hook.js'
import { AuditService } from './service.js'

const audit = new AuditService()

/** Actions after which the author may no longer be a member of the store. */
const AFTER_MEMBERSHIP_ENDS = new Set([
  'organization.create',
  'organization.delete',
  'member.leave',
  'member.remove',
])

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value ? value : undefined
}

type ActorSession = {
  user?: { id?: string }
  session?: { activeOrganizationId?: string | null }
} | null

/**
 * Hook `after` do Better Auth: audita as ações **mutantes** do plugin
 * organization (mudou role, removeu membro, convites, times…). Plugado em
 * `createAuthConfig().hooks.after`. Cobre o que o handler `/auth/*` processa —
 * que não passa pelos nossos módulos. Best-effort: qualquer erro é engolido
 * para nunca afetar o fluxo de auth.
 */
export const auditAfterHook = createAuthMiddleware(async ctx => {
  const refused = await remapRefusedTo403(ctx)
  if (refused) return refused
  const filtered = await hidePeopleFromNonOwners(ctx)
  if (filtered) return filtered
  const path = ctx.path
  const action = path ? AUDIT_ORG_PATHS[path] : undefined
  if (!action) return

  // Only performed actions go in the trail. A refused call (not allowed, not a
  // member, invalid) comes back as an error and must leave no row.
  const returned = ctx.context.returned as unknown
  if (returned === undefined || returned === null) return
  if (isAPIError(returned) || returned instanceof Error) return
  if (returned instanceof Response && !returned.ok) return

  try {
    const session = (await getSessionFromCtx(ctx)) as ActorSession
    const body = (ctx.body ?? {}) as Record<string, unknown>
    const headers = ctx.headers
    const actorId = session?.user?.id ?? null
    // A created store is the one in the response, not the one that was active.
    const createdId =
      action === 'organization.create'
        ? str((returned as { id?: unknown }).id)
        : undefined
    const organizationId =
      createdId ??
      str(body.organizationId) ??
      session?.session?.activeOrganizationId ??
      null
    // No author, no row; and the author must belong to the store the row is
    // filed under, otherwise a stranger could write into someone else's trail.
    // Actions that end the membership itself (leave, delete, create) are
    // already authorised by the plugin, and success was checked above.
    if (!actorId) return
    if (!AFTER_MEMBERSHIP_ENDS.has(action)) {
      const member = await prisma.member.findFirst({
        where: { userId: actorId, organizationId: organizationId ?? '' },
        select: { id: true },
      })
      if (!member) return
    }
    await audit.record({
      action,
      actorId,
      organizationId,
      targetType: targetTypeFromAction(action),
      targetId:
        str(body.memberIdOrEmail) ??
        str(body.memberId) ??
        str(body.email) ??
        str(body.teamId) ??
        str(body.invitationId) ??
        str(body.organizationId) ??
        createdId ??
        null,
      metadata: body,
      ip: str(headers?.get('x-forwarded-for')) ?? null,
      userAgent: str(headers?.get('user-agent')) ?? null,
    })
  } catch (error) {
    // biome-ignore lint/suspicious/noConsole: best-effort de auditoria
    console.error('[audit] hook falhou', error)
  }
})
