import { prisma } from '@repo/database'
import { verifyPassword } from 'better-auth/crypto'
import { DomainError } from '@/utils/domain-error.js'
import { parseStoreRole, type StoreContext } from '@/utils/store.js'
import { hashPin, verifyPin } from './pin.js'

/** Failed PIN attempts allowed per window (ADR 0010). */
const WINDOW_MS = 15 * 60_000
const LIMIT_PER_USER = 5
const LIMIT_PER_STORE = 20
/** With the store over its limit, one typo does not lock an operator out. */
const LIMIT_PER_USER_UNDER_PRESSURE = 2

/** Failures only, in memory and per process (same caveat as the barcode limiter). */
class FailureWindow {
  private readonly hits = new Map<string, number[]>()

  private recent(key: string, now: number): number[] {
    const list = (this.hits.get(key) ?? []).filter(t => now - t < WINDOW_MS)
    this.hits.set(key, list)
    return list
  }

  /** Seconds until the key may try again, or 0 when it may. */
  blockedFor(key: string, limit: number, now: number): number {
    const list = this.recent(key, now)
    if (list.length < limit) return 0
    return Math.max(1, Math.ceil((WINDOW_MS - (now - (list[0] ?? now))) / 1000))
  }

  forget(key: string): void {
    this.hits.delete(key)
  }

  add(key: string, now: number): void {
    this.recent(key, now).push(now)
    if (this.hits.size > 5000) {
      for (const [k, v] of this.hits) {
        if (v.every(t => now - t >= WINDOW_MS)) this.hits.delete(k)
      }
    }
  }

  clear(): void {
    this.hits.clear()
  }
}

export type Approval = { approverId: string }

/**
 * Manager approval by PIN (ADR 0010). The PIN of an owner or manager of THE
 * SAME store releases actions a cashier cannot do alone: a discount above the
 * limit, selling without stock online, cancelling a sale.
 */
export class ApprovalService {
  private readonly failures = new FailureWindow()

  /** Tests only: forget failed attempts. */
  resetLimits(): void {
    this.failures.clear()
  }

  async setPin(
    organizationId: string,
    userId: string,
    pin: string,
  ): Promise<void> {
    const pinHash = await hashPin(pin)
    await prisma.approvalPins.upsert({
      where: { organizationId_userId: { organizationId, userId } },
      create: { organizationId, userId, pinHash },
      update: { pinHash },
    })
  }

  /**
   * Changing an existing PIN needs the current PIN or the account password, so
   * a session left open cannot be used to take over the approval. The first PIN
   * needs neither. Wrong answers are limited like wrong PINs.
   */
  async confirmChange(
    organizationId: string,
    userId: string,
    proof: { currentPin?: string; password?: string },
    now = Date.now(),
  ): Promise<void> {
    const row = await prisma.approvalPins.findUnique({
      where: { organizationId_userId: { organizationId, userId } },
      select: { pinHash: true },
    })
    if (!row) return
    if (!proof.currentPin && !proof.password) {
      throw new DomainError(403, 'approval:confirmationRequired', {
        code: 'approval_pin_confirmation_required',
      })
    }
    const key = `c:${organizationId}:${userId}`
    const wait = this.failures.blockedFor(key, LIMIT_PER_USER, now)
    if (wait > 0) {
      throw new DomainError(429, 'approval:tooManyAttempts', {
        code: 'approval_rate_limited',
        retryAfterSeconds: wait,
      })
    }
    // Counted before the slow check, so parallel guesses cannot slip through.
    this.failures.add(key, now)
    const confirmed = proof.currentPin
      ? await verifyPin(proof.currentPin, row.pinHash)
      : await this.isAccountPassword(userId, proof.password ?? '')
    if (!confirmed) {
      throw new DomainError(403, 'approval:confirmationInvalid', {
        code: 'approval_pin_confirmation_invalid',
      })
    }
    this.failures.forget(key)
  }

  private async isAccountPassword(
    userId: string,
    password: string,
  ): Promise<boolean> {
    const account = await prisma.accounts.findFirst({
      where: { userId, providerId: 'credential' },
      select: { password: true },
    })
    if (!account?.password) return false
    return verifyPassword({ hash: account.password, password })
  }

  async hasPin(organizationId: string, userId: string): Promise<boolean> {
    const row = await prisma.approvalPins.findUnique({
      where: { organizationId_userId: { organizationId, userId } },
      select: { id: true },
    })
    return row !== null
  }

  /**
   * Finds the owner or manager of this store whose PIN is `pin`. Wrong PINs are
   * counted per requester and per store; over the limit the answer is 429 and
   * the PIN is not even checked. The store limit only holds back requesters with
   * two wrong attempts of their own, and a right PIN clears the requester's
   * count. When several approvers share the PIN, an owner wins, then the oldest
   * PIN. The PIN is never logged or returned.
   */
  async verify(
    organizationId: string,
    requesterId: string,
    pin: string,
    now = Date.now(),
  ): Promise<Approval> {
    const userKey = `u:${organizationId}:${requesterId}`
    const storeKey = `s:${organizationId}`
    const wait = Math.max(
      this.failures.blockedFor(userKey, LIMIT_PER_USER, now),
      // Over the store limit: whichever of the two windows frees up first.
      Math.min(
        this.failures.blockedFor(storeKey, LIMIT_PER_STORE, now),
        this.failures.blockedFor(userKey, LIMIT_PER_USER_UNDER_PRESSURE, now),
      ),
    )
    if (wait > 0) {
      throw new DomainError(429, 'approval:tooManyAttempts', {
        code: 'approval_rate_limited',
        retryAfterSeconds: wait,
      })
    }

    const pins = await prisma.approvalPins.findMany({
      where: { organizationId },
      select: { userId: true, pinHash: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    })
    const members = await prisma.member.findMany({
      where: { organizationId, userId: { in: pins.map(p => p.userId) } },
      select: { userId: true, role: true },
    })
    const approvers = new Set(
      members
        .filter(m => parseStoreRole(m.role) !== 'cashier')
        .map(m => m.userId),
    )
    const owners = new Set(
      members
        .filter(m => parseStoreRole(m.role) === 'owner')
        .map(m => m.userId),
    )
    const ordered = [...pins].sort(
      (a, b) => Number(owners.has(b.userId)) - Number(owners.has(a.userId)),
    )
    for (const candidate of ordered) {
      if (!approvers.has(candidate.userId)) continue
      if (await verifyPin(pin, candidate.pinHash)) {
        this.failures.forget(userKey)
        return { approverId: candidate.userId }
      }
    }
    this.failures.add(userKey, now)
    this.failures.add(storeKey, now)
    throw new DomainError(403, 'approval:invalidPin', {
      code: 'approval_invalid_pin',
    })
  }

  /**
   * Who approves this action? An owner or manager approves their own action;
   * a cashier needs `pin`. Without it: 403 `approval_required` with the reason,
   * so the POS can open the PIN dialog.
   */
  async resolve(
    ctx: StoreContext,
    pin: string | undefined,
    reason:
      | 'discount'
      | 'stock'
      | 'cancel'
      | 'withdrawal'
      | 'return'
      | 'quickProduct',
  ): Promise<Approval> {
    if (ctx.role !== 'cashier') return { approverId: ctx.userId }
    if (!pin) {
      throw new DomainError(403, 'approval:required', {
        code: 'approval_required',
        reason,
      })
    }
    return this.verify(ctx.organizationId, ctx.userId, pin)
  }

  async approverName(userId: string): Promise<string> {
    const user = await prisma.users.findUnique({
      where: { id: userId },
      select: { name: true },
    })
    return user?.name ?? ''
  }
}
