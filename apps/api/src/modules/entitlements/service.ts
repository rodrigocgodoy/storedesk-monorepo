import { prisma } from '@repo/database'
import { SubscriptionService } from '@/modules/subscription/service.js'
import {
  canUseFeature,
  evaluateQuota,
  type Features,
  numericLimit,
  type QuotaResult,
  toFeatures,
} from './quota.js'

/** Plano free usado como baseline de limites quando não há assinatura ativa. */
const FREE_PLAN_SLUG = 'starter'

/**
 * Métricas resolvidas por contagem viva (na fonte), não por contador medido.
 * `seats` = nº de membros da organização — sempre exato, sem incremento manual.
 */
const LIVE_METRICS = new Set(['seats'])

/** Chave mensal do período de uso ("YYYY-MM"). Virar o mês reseta implícito. */
function monthKey(now = new Date()): string {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`
}

export type UsageSummary = {
  period: string
  metrics: QuotaResult[]
}

/**
 * Entitlements / limites por plano (#7). Transforma `plan.features` em regras de
 * uso: resumo de consumo, checagem de quota e consumo medido (atômico). O
 * escopo é a **organização** (mesma fronteira do billing/`requireActivePlan`).
 */
export class EntitlementsService {
  constructor(
    private readonly subscriptions: SubscriptionService = new SubscriptionService(),
  ) {}

  /** Features efetivas da org: do plano ativo, ou do plano free (baseline). */
  async getFeatures(orgId: string): Promise<Features> {
    const { subscription, isActive } = await this.subscriptions.getActive(
      orgId,
      'ORGANIZATION',
    )
    if (isActive && subscription) return toFeatures(subscription.plan.features)
    const free = await prisma.plans.findUnique({
      where: { slug: FREE_PLAN_SLUG },
    })
    return toFeatures(free?.features)
  }

  /** Feature liga/desliga (flag booleana ou limite numérico ≠ 0). */
  async canUseFeature(orgId: string, feature: string): Promise<boolean> {
    return canUseFeature(await this.getFeatures(orgId), feature)
  }

  /** Consumo atual de uma métrica no período (vivo p/ seats; contador p/ resto). */
  private async currentUsage(
    orgId: string,
    metric: string,
    period: string,
  ): Promise<number> {
    if (LIVE_METRICS.has(metric)) {
      if (metric === 'seats') {
        return prisma.member.count({ where: { organizationId: orgId } })
      }
      return 0
    }
    const row = await prisma.usageCounters.findUnique({
      where: {
        organizationId_metric_period: { organizationId: orgId, metric, period },
      },
    })
    return row?.used ?? 0
  }

  /** Quota de uma métrica: limite do plano vs consumo atual. */
  async checkQuota(orgId: string, metric: string): Promise<QuotaResult> {
    const features = await this.getFeatures(orgId)
    const used = await this.currentUsage(orgId, metric, monthKey())
    return evaluateQuota(numericLimit(features, metric), used, metric)
  }

  /** Resumo de uso de todas as métricas numéricas do plano (alimenta a UI). */
  async getUsage(orgId: string): Promise<UsageSummary> {
    const features = await this.getFeatures(orgId)
    const period = monthKey()
    const numericMetrics = Object.keys(features).filter(
      k => typeof features[k] === 'number',
    )
    const metrics = await Promise.all(
      numericMetrics.map(async metric => {
        const used = await this.currentUsage(orgId, metric, period)
        return evaluateQuota(numericLimit(features, metric), used, metric)
      }),
    )
    return { period, metrics }
  }

  /**
   * Reserves `amount` of a metered metric with ONE conditional statement, so two
   * concurrent callers can never both pass the limit (no read-then-write):
   *
   *   UPDATE usage_counters SET used = used + amount
   *    WHERE …key… AND used <= limit - amount
   *
   * The row is created first (`used = 0`, skip if it exists). `limit` and
   * `period` default to the plan's limit and the current month; the AI code
   * passes its own for per-day and per-visitor counters. Returns the new state
   * with `allowed=false` (and nothing counted) when it does not fit.
   */
  async reserve(
    orgId: string,
    metric: string,
    amount = 1,
    options: { limit?: number | null; period?: string } = {},
  ): Promise<QuotaResult & { period: string }> {
    const limit =
      options.limit !== undefined
        ? options.limit
        : numericLimit(await this.getFeatures(orgId), metric)
    const period = options.period ?? monthKey()
    const key = { organizationId: orgId, metric, period }

    await prisma.usageCounters.createMany({
      data: [{ ...key, used: 0 }],
      skipDuplicates: true,
    })
    const unlimited = limit === null || limit < 0
    const counted = await prisma.usageCounters.updateMany({
      where: unlimited ? key : { ...key, used: { lte: limit - amount } },
      data: { used: { increment: amount } },
    })
    const row = await prisma.usageCounters.findUnique({
      where: { organizationId_metric_period: key },
    })
    const used = row?.used ?? 0
    return {
      ...evaluateQuota(limit, used, metric),
      // Reaching the limit with this very call is still a success.
      allowed: counted.count === 1,
      period,
    }
  }

  /**
   * Gives back (`delta < 0`) or adds (`delta > 0`) to a counter after the real
   * amount is known: a failed model call refunds its reservation, a finished
   * one settles the real spend against the estimate. Never goes below zero.
   */
  async adjust(
    orgId: string,
    metric: string,
    period: string,
    delta: number,
  ): Promise<void> {
    if (delta === 0) return
    const key = { organizationId: orgId, metric, period }
    await prisma.usageCounters.updateMany({
      where: delta < 0 ? { ...key, used: { gte: -delta } } : key,
      data: { used: { increment: delta } },
    })
  }

  /**
   * Consume `amount` of a metered metric within the plan's quota. Atomic (see
   * `reserve`). Live-count metrics (seats) are not consumed: `checkQuota`.
   */
  async consume(
    orgId: string,
    metric: string,
    amount = 1,
  ): Promise<QuotaResult> {
    if (LIVE_METRICS.has(metric)) return this.checkQuota(orgId, metric)
    const { period: _period, ...quota } = await this.reserve(
      orgId,
      metric,
      amount,
    )
    return quota
  }
}
