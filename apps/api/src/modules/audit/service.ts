import { type AuditLogs, prisma } from '@repo/database'

export type AuditEntry = {
  /** Ação sensível (ex.: "member.remove", "subscription.cancel"). */
  action: string
  actorId?: string | null
  organizationId?: string | null
  targetType?: string | null
  targetId?: string | null
  metadata?: unknown
  ip?: string | null
  userAgent?: string | null
}

/**
 * Trilha de auditoria (#8). `record` é **best-effort**: nunca lança no caminho
 * do request — uma falha de auditoria não pode derrubar a ação de negócio.
 */
export class AuditService {
  async record(entry: AuditEntry): Promise<void> {
    try {
      await prisma.auditLogs.create({
        data: {
          action: entry.action,
          actorId: entry.actorId ?? null,
          organizationId: entry.organizationId ?? null,
          targetType: entry.targetType ?? null,
          targetId: entry.targetId ?? null,
          metadata: (entry.metadata ?? undefined) as object | undefined,
          ip: entry.ip ?? null,
          userAgent: entry.userAgent ?? null,
        },
      })
    } catch (error) {
      // biome-ignore lint/suspicious/noConsole: log best-effort de auditoria
      console.error('[audit] falha ao registrar', entry.action, error)
    }
  }

  /** Trilha de uma organização (mais recentes primeiro). */
  list(organizationId: string, limit = 50): Promise<AuditLogs[]> {
    return prisma.auditLogs.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
      take: Math.min(Math.max(1, limit), 200),
    })
  }

  /** `list` with the author's name and a readable target (what the page shows). */
  async listLabelled(
    organizationId: string,
    limit = 50,
  ): Promise<
    (AuditLogs & { actorName: string | null; targetLabel: string | null })[]
  > {
    const logs = await this.list(organizationId, limit)
    const actorIds = [
      ...new Set(logs.flatMap(l => (l.actorId ? [l.actorId] : []))),
    ]
    const memberIds = [
      ...new Set(
        logs.flatMap(l =>
          l.targetType === 'member' && l.targetId && !l.targetId.includes('@')
            ? [l.targetId]
            : [],
        ),
      ),
    ]
    const targetIds = (type: string) => [
      ...new Set(
        logs.flatMap(l =>
          l.targetType === type && l.targetId ? [l.targetId] : [],
        ),
      ),
    ]
    const [users, members, sessions, pinOwners] = await Promise.all([
      prisma.users.findMany({
        where: { id: { in: actorIds } },
        select: { id: true, name: true, email: true },
      }),
      prisma.member.findMany({
        where: { id: { in: memberIds }, organizationId },
        select: { id: true, users: { select: { name: true, email: true } } },
      }),
      prisma.cashSessions.findMany({
        where: { id: { in: targetIds('cash_session') }, organizationId },
        select: {
          id: true,
          register: { select: { code: true, name: true } },
        },
      }),
      prisma.users.findMany({
        where: { id: { in: targetIds('approval_pin') } },
        select: { id: true, name: true, email: true },
      }),
    ])
    const actor = new Map(users.map(u => [u.id, u.name || u.email]))
    const member = new Map(
      members.map(m => [m.id, m.users.name || m.users.email]),
    )
    // Ids that would otherwise be shown raw: the drawer, or whose PIN it is.
    const readable = new Map([
      ...sessions.map(
        s => [s.id, `${s.register.code} · ${s.register.name}`] as const,
      ),
      ...pinOwners.map(u => [u.id, u.name || u.email] as const),
    ])
    return logs.map(log => {
      const meta = (log.metadata ?? {}) as Record<string, unknown>
      const name = typeof meta.name === 'string' ? meta.name : null
      return {
        ...log,
        actorName: log.actorId ? (actor.get(log.actorId) ?? null) : null,
        targetLabel:
          (log.targetId
            ? (member.get(log.targetId) ?? readable.get(log.targetId))
            : undefined) ??
          (log.targetType !== 'member' ? name : null) ??
          log.targetId ??
          null,
      }
    })
  }
}
