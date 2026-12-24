import { createHash } from 'node:crypto'
import { EXTRACTION_SYSTEM, extractionSchema, jsonSchemaOf } from '@repo/ai'
import { Prisma, prisma } from '@repo/database'
import { AUDIT_ACTIONS } from '@/modules/audit/actions.js'
import type { AuditService } from '@/modules/audit/service.js'
import type { CatalogService } from '@/modules/catalog/service.js'
import { demoActionDisabled, isDemoMode } from '@/modules/demo/guard.js'
import type { PurchaseService } from '@/modules/purchases/service.js'
import { DomainError, notFound } from '@/utils/domain-error.js'
import { env } from '@/utils/environment.js'
import {
  buildDraftPayload,
  type DraftPayload,
  detectImageType,
  MAX_IMAGE_BYTES,
} from './extraction.js'
import { type AiContext, type AiService, parseJsonBlock } from './service.js'

const DRAFT_TTL_MS = 48 * 3600 * 1000

/**
 * SHA-256 (hex) of the sample images the public demo may read. In demo mode a
 * visitor cannot send their own photo (each read costs money), only one of
 * these. Empty until the sample images exist: the upload stays closed.
 */
export const DEMO_SAMPLE_IMAGE_SHA256 = new Set<string>()

export type ConfirmLine = {
  lineId: number
  include: boolean
  variantId?: string | null
  name?: string
  unit?: 'UNIT' | 'KG'
  barcode?: string | null
  size?: string | null
  color?: string | null
  quantityMilli: number
  unitCostCents: number
  priceCents?: number | null
}

export type ConfirmInput = {
  supplierId?: string | null
  invoiceNumber?: string | null
  lines: ConfirmLine[]
}

type DraftResult = {
  purchaseId: string | null
  createdVariantIds: string[]
  receivedVariantIds: string[]
}

/** What is saved in `confirmedPayload` while and after confirming. */
type Confirmed = {
  /** lineId -> variant created for it (kept so a retry never duplicates a product). */
  created: Record<string, string>
  result: DraftResult | null
}

const asConfirmed = (value: unknown): Confirmed => {
  const v = (value ?? {}) as Partial<Confirmed>
  return { created: v.created ?? {}, result: v.result ?? null }
}

/**
 * Photo / invoice drafts. The AI only proposes: nothing reaches the catalog or
 * the stock until a person reviews the lines and confirms, and the writes go
 * through the same services as the normal screens (so every rule applies).
 */
export class AiDraftService {
  constructor(
    private readonly ai: AiService,
    private readonly catalog: CatalogService,
    private readonly purchases: PurchaseService,
    private readonly audit: AuditService,
  ) {}

  // ── Reading ───────────────────────────────────────────────────────────────

  async extract(ctx: AiContext, dataBase64: string, locale: string) {
    const bytes = Buffer.from(dataBase64, 'base64')
    if (
      isDemoMode() &&
      !DEMO_SAMPLE_IMAGE_SHA256.has(
        createHash('sha256').update(bytes).digest('hex'),
      )
    )
      throw demoActionDisabled()
    if (bytes.length > MAX_IMAGE_BYTES)
      throw new DomainError(413, 'ai:fileTooLarge')
    const mediaType = detectImageType(bytes)
    if (!mediaType) throw new DomainError(415, 'ai:fileTypeUnsupported')

    const model = env.AI_MODEL_EXTRACTION
    const reading = await this.ai.guarded({
      organizationId: ctx.organizationId,
      userId: ctx.userId,
      feature: 'extraction',
      model,
      reservations: await this.ai.storeReservations(
        ctx.organizationId,
        'extraction',
        this.ai.estimate(model, 1, 4000),
      ),
      run: async client => {
        const res = await client.createMessage({
          model,
          maxTokens: 4000,
          system: EXTRACTION_SYSTEM,
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'image',
                  source: {
                    type: 'base64',
                    media_type: mediaType,
                    data: bytes.toString('base64'),
                  },
                },
                {
                  type: 'text',
                  text: `Language: ${locale}\nRead this document.`,
                },
              ],
            },
          ],
          outputSchema: jsonSchemaOf(extractionSchema),
          effort: 'low',
        })
        const parsed = parseJsonBlock(res.content, extractionSchema)
        const ok = res.stopReason === 'end_turn' && parsed !== null
        return {
          value: {
            extraction: ok ? parsed : null,
            refused: res.stopReason === 'refusal',
          },
          usage: res.usage,
          model: res.model,
          // An unreadable photo still cost money (spend is settled) but is not
          // a used extraction: the count goes back so the person can retry.
          outcome: ok
            ? parsed.documentType === 'unrecognized'
              ? 'unrecognized'
              : 'ok'
            : res.stopReason === 'refusal'
              ? 'refused'
              : 'invalid',
        }
      },
    })
    if (reading.refused) throw new DomainError(422, 'ai:refused')
    if (!reading.extraction) throw new DomainError(502, 'ai:invalidAnswer')
    if (reading.extraction.documentType === 'unrecognized')
      throw new DomainError(422, 'ai:notRecognized')

    // The photo is not stored anywhere: only what was read.
    const payload = await buildDraftPayload(
      ctx.organizationId,
      reading.extraction,
    )
    const draft = await prisma.aiDrafts.create({
      data: {
        organizationId: ctx.organizationId,
        createdById: ctx.userId,
        kind: 'CATALOG_EXTRACTION',
        payload: payload as unknown as Prisma.InputJsonValue,
        model,
        expiresAt: new Date(Date.now() + DRAFT_TTL_MS),
      },
    })
    return this.view(draft)
  }

  // ── Reading a draft ───────────────────────────────────────────────────────

  private async load(organizationId: string, draftId: string) {
    const draft = await prisma.aiDrafts.findFirst({
      where: { id: draftId, organizationId },
    })
    if (!draft) throw notFound('ai:draftNotFound')
    if (draft.status === 'PENDING' && draft.expiresAt.getTime() < Date.now()) {
      await prisma.aiDrafts.updateMany({
        where: { id: draft.id, status: 'PENDING' },
        data: { status: 'EXPIRED' },
      })
      return { ...draft, status: 'EXPIRED' as const }
    }
    return draft
  }

  view(draft: {
    id: string
    kind: 'CATALOG_EXTRACTION' | 'RESTOCK_PLAN'
    status: 'PENDING' | 'CONFIRMED' | 'DISCARDED' | 'EXPIRED'
    payload: unknown
    confirmedPayload: unknown
    expiresAt: Date
    createdAt: Date
  }) {
    return {
      id: draft.id,
      kind: draft.kind,
      status: draft.status,
      expiresAt: draft.expiresAt.toISOString(),
      createdAt: draft.createdAt.toISOString(),
      payload: draft.payload as never,
      result: asConfirmed(draft.confirmedPayload).result,
    }
  }

  async get(organizationId: string, draftId: string) {
    return this.view(await this.load(organizationId, draftId))
  }

  // ── Discard ───────────────────────────────────────────────────────────────

  async discard(ctx: AiContext, draftId: string) {
    const { count } = await prisma.aiDrafts.updateMany({
      where: {
        id: draftId,
        organizationId: ctx.organizationId,
        status: 'PENDING',
      },
      data: { status: 'DISCARDED' },
    })
    if (count === 0) {
      const draft = await this.load(ctx.organizationId, draftId)
      // Discarding twice is fine; anything else cannot be discarded.
      if (draft.status !== 'DISCARDED')
        throw new DomainError(409, 'ai:draftNotPending')
    } else {
      await this.audit.record({
        action: AUDIT_ACTIONS.aiDraftDiscard,
        actorId: ctx.userId,
        organizationId: ctx.organizationId,
        targetType: 'ai_draft',
        targetId: draftId,
        metadata: { origin: 'ai' },
      })
    }
    return { draftId, status: 'DISCARDED' as const }
  }

  // ── Confirm ───────────────────────────────────────────────────────────────

  async confirm(ctx: AiContext, draftId: string, input: ConfirmInput) {
    const draft = await this.load(ctx.organizationId, draftId)
    if (draft.kind !== 'CATALOG_EXTRACTION') throw notFound('ai:draftNotFound')
    if (draft.status === 'CONFIRMED') {
      const result = asConfirmed(draft.confirmedPayload).result
      if (result) return { draftId, alreadyConfirmed: true, ...result }
      throw new DomainError(409, 'ai:draftNotPending')
    }
    if (draft.status === 'EXPIRED')
      throw new DomainError(409, 'ai:draftExpired')
    if (draft.status !== 'PENDING')
      throw new DomainError(409, 'ai:draftNotPending')

    const source = draft.payload as unknown as DraftPayload
    const known = new Map(source.lines.map(l => [l.lineId, l]))
    const lines = input.lines.filter(l => l.include)
    if (lines.length === 0) throw new DomainError(400, 'ai:lineInvalid')
    const seen = new Set<number>()
    for (const line of lines) {
      if (!known.has(line.lineId) || seen.has(line.lineId))
        throw new DomainError(400, 'ai:lineInvalid')
      seen.add(line.lineId)
      if (!line.variantId) {
        if (!(line.name ?? known.get(line.lineId)?.name))
          throw new DomainError(400, 'ai:lineInvalid')
        if (!line.priceCents) throw new DomainError(400, 'ai:priceRequired')
      }
    }
    // Existing variants must belong to this store.
    const existing = [
      ...new Set(lines.flatMap(l => (l.variantId ? [l.variantId] : []))),
    ]
    if (existing.length > 0) {
      const found = await prisma.productVariants.count({
        where: { id: { in: existing }, organizationId: ctx.organizationId },
      })
      if (found !== existing.length) throw notFound('catalog:variantNotFound')
    }

    // One winner: the PENDING -> CONFIRMED switch is a single conditional update.
    const claimed = await prisma.aiDrafts.updateMany({
      where: {
        id: draftId,
        organizationId: ctx.organizationId,
        status: 'PENDING',
      },
      data: {
        status: 'CONFIRMED',
        confirmedAt: new Date(),
        confirmedById: ctx.userId,
      },
    })
    if (claimed.count === 0) {
      const again = await this.load(ctx.organizationId, draftId)
      const result = asConfirmed(again.confirmedPayload).result
      if (again.status === 'CONFIRMED' && result)
        return { draftId, alreadyConfirmed: true, ...result }
      throw new DomainError(409, 'ai:draftNotPending')
    }

    const progress = asConfirmed(draft.confirmedPayload)
    try {
      const result = await this.write(
        ctx,
        draftId,
        input,
        lines,
        source,
        progress,
      )
      await prisma.aiDrafts.update({
        where: { id: draftId },
        data: {
          confirmedPayload: {
            created: progress.created,
            result,
            reviewedLines: lines.length,
          } as unknown as Prisma.InputJsonValue,
        },
      })
      await this.audit.record({
        action: AUDIT_ACTIONS.aiDraftConfirm,
        actorId: ctx.userId,
        organizationId: ctx.organizationId,
        targetType: 'ai_draft',
        targetId: draftId,
        metadata: {
          origin: 'ai',
          kind: draft.kind,
          model: draft.model,
          createdProducts: result.createdVariantIds.length,
          receivedItems: result.receivedVariantIds.length,
          purchaseId: result.purchaseId,
        },
      })
      return { draftId, alreadyConfirmed: false, ...result }
    } catch (error) {
      // Back to PENDING so the person can fix the line and try again. What was
      // already created stays in `created` and is reused, never duplicated.
      await prisma.aiDrafts.updateMany({
        where: { id: draftId, organizationId: ctx.organizationId },
        data: {
          status: 'PENDING',
          confirmedAt: null,
          confirmedById: null,
          confirmedPayload: {
            created: progress.created,
            result: null,
          } as unknown as Prisma.InputJsonValue,
        },
      })
      throw error
    }
  }

  private async write(
    ctx: AiContext,
    draftId: string,
    input: ConfirmInput,
    lines: ConfirmLine[],
    source: DraftPayload,
    progress: Confirmed,
  ): Promise<DraftResult> {
    const prefix = draftId.replace(/-/g, '').slice(0, 6).toUpperCase()
    const createdVariantIds: string[] = []
    const items: {
      variantId: string
      quantityMilli: number
      unitCostCents: number
    }[] = []

    for (const line of lines) {
      const printed = source.lines.find(l => l.lineId === line.lineId)
      let variantId = line.variantId ?? progress.created[String(line.lineId)]
      if (!line.variantId && !variantId) {
        const variantName =
          [line.size ?? printed?.size, line.color ?? printed?.color]
            .filter(Boolean)
            .join(' / ') || undefined
        const barcode = line.barcode ?? printed?.barcode ?? null
        const product = await this.catalog.createProduct(
          ctx.organizationId,
          ctx.userId,
          {
            name: (line.name ?? printed?.name) as string,
            unit: line.unit ?? printed?.unit ?? 'UNIT',
            variants: [
              {
                sku: `AI${prefix}-${line.lineId}`,
                name: variantName,
                priceCents: line.priceCents as number,
                costCents: line.unitCostCents,
                barcodes:
                  barcode && /^\d{6,14}$/.test(barcode) ? [barcode] : [],
              },
            ],
          },
        )
        variantId = product.variants[0]?.id
        if (!variantId) throw new DomainError(500, 'ai:lineInvalid')
        progress.created[String(line.lineId)] = variantId
        // Persist right away: a failure later must not lose the link.
        await prisma.aiDrafts.update({
          where: { id: draftId },
          data: {
            confirmedPayload: {
              created: progress.created,
              result: null,
            } as unknown as Prisma.InputJsonValue,
          },
        })
      }
      if (!line.variantId && variantId) createdVariantIds.push(variantId)
      if (variantId && line.quantityMilli > 0)
        items.push({
          variantId,
          quantityMilli: line.quantityMilli,
          unitCostCents: line.unitCostCents,
        })
    }
    // Lines that reused a product created by an earlier try are "created" too.
    for (const id of Object.values(progress.created))
      if (
        !createdVariantIds.includes(id) &&
        lines.some(l => progress.created[String(l.lineId)] === id)
      )
        createdVariantIds.push(id)

    let purchaseId: string | null = null
    if (items.length > 0) {
      try {
        const received = await this.purchases.receive(
          ctx.organizationId,
          ctx.userId,
          {
            supplierId: input.supplierId ?? source.supplierMatch?.id,
            invoiceNumber:
              input.invoiceNumber ?? source.invoiceNumber ?? undefined,
            items,
            aiDraftId: draftId,
          },
        )
        purchaseId = received.purchase.id
      } catch (error) {
        // `aiDraftId` is unique: a purchase of an earlier try already exists.
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          const earlier = await prisma.purchases.findFirst({
            where: { aiDraftId: draftId, organizationId: ctx.organizationId },
            select: { id: true },
          })
          purchaseId = earlier?.id ?? null
        } else throw error
      }
    }
    return {
      purchaseId,
      createdVariantIds,
      receivedVariantIds: items.map(i => i.variantId),
    }
  }
}
