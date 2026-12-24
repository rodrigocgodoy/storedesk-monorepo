import type { Extraction } from '@repo/ai'
import { prisma } from '@repo/database'

/**
 * Photo / invoice reading, the deterministic half. The model only copies what
 * is printed; everything below (parsing numbers, checking the invoice total,
 * matching existing products) is plain code, so a wrong digit is never "AI
 * arithmetic".
 */

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024
export const MAX_LINES = 100

export type ImageType = 'image/jpeg' | 'image/png' | 'image/webp'

/** The real type from the first bytes. The declared type is never trusted. */
export const detectImageType = (bytes: Uint8Array): ImageType | null => {
  const b = bytes
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff)
    return 'image/jpeg'
  if (
    b.length >= 8 &&
    b[0] === 0x89 &&
    b[1] === 0x50 &&
    b[2] === 0x4e &&
    b[3] === 0x47 &&
    b[4] === 0x0d &&
    b[5] === 0x0a &&
    b[6] === 0x1a &&
    b[7] === 0x0a
  )
    return 'image/png'
  if (
    b.length >= 12 &&
    b[0] === 0x52 &&
    b[1] === 0x49 &&
    b[2] === 0x46 &&
    b[3] === 0x46 &&
    b[8] === 0x57 &&
    b[9] === 0x45 &&
    b[10] === 0x42 &&
    b[11] === 0x50
  )
    return 'image/webp'
  return null
}

/**
 * Splits a printed number into integer and fraction digits.
 * "1.234,56" and "1,234.56" -> 1234 / 56. A lone separator followed by exactly
 * three digits is a thousands mark when `thousands` says so ("1.234" = 1234).
 */
const splitDecimal = (
  raw: string,
  maxFraction: number,
  thousandsWhenThree: boolean,
): { int: string; frac: string } | null => {
  const text = raw.replace(/[^\d.,]/g, '')
  if (!/\d/.test(text)) return null
  const dots = text.split('.').length - 1
  const commas = text.split(',').length - 1
  if (dots === 0 && commas === 0) return { int: text, frac: '' }

  if (dots > 0 && commas > 0) {
    // Both kinds present: the last one is the decimal mark.
    const last = Math.max(text.lastIndexOf('.'), text.lastIndexOf(','))
    const frac = text.slice(last + 1)
    if (frac.length > maxFraction) return null
    return { int: text.slice(0, last).replace(/[.,]/g, ''), frac }
  }

  const sep = dots > 0 ? '.' : ','
  if (Math.max(dots, commas) > 1)
    return { int: text.replace(/[.,]/g, ''), frac: '' }
  const last = text.lastIndexOf(sep)
  const after = text.slice(last + 1)
  if (after.length === 0) return { int: text.slice(0, last), frac: '' }
  if (after.length === 3 && thousandsWhenThree)
    return { int: text.replace(sep, ''), frac: '' }
  if (after.length > maxFraction) return null
  return { int: text.slice(0, last), frac: after }
}

const toScaled = (
  parts: { int: string; frac: string } | null,
  scale: number,
): number | null => {
  if (!parts || parts.int.length > 12) return null
  const digits = String(scale).length - 1
  const frac = parts.frac.padEnd(digits, '0').slice(0, digits)
  const value = Number(parts.int || '0') * scale + Number(frac || '0')
  return Number.isSafeInteger(value) ? value : null
}

/** "R$ 1.234,56", "12,50", "12.5", "9" -> cents. null when it is not a price. */
export const parseMoneyToCents = (text: string | null): number | null => {
  if (!text) return null
  if (/-/.test(text)) return null
  return toScaled(splitDecimal(text, 2, true), 100)
}

/** Quantity text -> milli (thousandths). Pieces stay whole numbers. */
export const parseQuantityMilli = (
  text: string | null,
  unit: 'UNIT' | 'KG',
): number | null => {
  if (!text) return null
  if (/-/.test(text)) return null
  const parts = splitDecimal(text, 3, unit === 'UNIT')
  const milli = toScaled(parts, 1000)
  if (milli === null) return null
  if (unit === 'UNIT' && milli % 1000 !== 0) return null
  return milli
}

/** Lowercase, no accents, single spaces: for exact name matching. */
export const normalizeName = (name: string): string =>
  name
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()

export type LineMatch = {
  variantId: string
  productName: string
  variantName: string
}

export type DraftLine = {
  lineId: number
  name: string | null
  barcode: string | null
  size: string | null
  color: string | null
  unit: 'UNIT' | 'KG'
  quantityMilli: number | null
  unitCostCents: number | null
  /** Only a price printed on a label. Never invented. */
  labelPriceCents: number | null
  match: LineMatch | null
  /** Fields the model was not sure about, or the code could not parse. */
  needsReview: string[]
}

export type DraftPayload = {
  documentType: Extraction['documentType']
  supplierName: string | null
  supplierMatch: { id: string; name: string } | null
  invoiceNumber: string | null
  invoiceTotalCents: number | null
  itemsTotalCents: number | null
  /** null when there is nothing to compare. */
  totalMatches: boolean | null
  lines: DraftLine[]
  warnings: string[]
}

/** Matches a printed line with an existing product. Ambiguity means "new". */
export const matchLine = async (
  organizationId: string,
  line: { barcode: string | null; name: string | null },
): Promise<LineMatch | null> => {
  const barcode = line.barcode?.replace(/\s+/g, '') ?? ''
  if (/^\d{6,14}$/.test(barcode)) {
    const row = await prisma.barcodes.findFirst({
      where: {
        organizationId,
        code: barcode,
        variant: { isActive: true, product: { isActive: true } },
      },
      select: {
        variant: {
          select: { id: true, name: true, product: { select: { name: true } } },
        },
      },
    })
    if (row)
      return {
        variantId: row.variant.id,
        productName: row.variant.product.name,
        variantName: row.variant.name ?? '',
      }
  }
  if (!line.name) return null
  const wanted = normalizeName(line.name)
  const candidates = await prisma.products.findMany({
    where: {
      organizationId,
      isActive: true,
      name: { equals: line.name.trim(), mode: 'insensitive' },
    },
    select: {
      name: true,
      variants: {
        where: { isActive: true },
        select: { id: true, name: true },
        take: 2,
      },
    },
    take: 3,
  })
  const exact = candidates.filter(c => normalizeName(c.name) === wanted)
  const only = exact.length === 1 ? exact[0] : undefined
  if (!only || only.variants.length !== 1) return null
  const variant = only.variants[0]
  if (!variant) return null
  return {
    variantId: variant.id,
    productName: only.name,
    variantName: variant.name ?? '',
  }
}

const cleaned = (value: string | null | undefined, max: number) => {
  const text = value?.replace(/\s+/g, ' ').trim()
  return text ? text.slice(0, max) : null
}

/** The extraction (model text) -> a draft the person can review. */
export const buildDraftPayload = async (
  organizationId: string | null,
  extraction: Extraction,
): Promise<DraftPayload> => {
  const warnings = extraction.warnings
    .map(w => cleaned(w, 200))
    .filter((w): w is string => !!w)
    .slice(0, 10)
  const source = extraction.items.slice(0, MAX_LINES)
  if (extraction.items.length > MAX_LINES)
    warnings.push(`Only the first ${MAX_LINES} lines were kept.`)

  const lines: DraftLine[] = []
  for (const [index, item] of source.entries()) {
    const unit: 'UNIT' | 'KG' = item.unit === 'kg' ? 'KG' : 'UNIT'
    const name = cleaned(item.name.value, 120)
    const barcode = cleaned(item.barcode.value, 20)?.replace(/\s+/g, '') ?? null
    const needsReview: string[] = []
    if (item.name.confidence === 'low') needsReview.push('name')
    if (item.barcode.value && item.barcode.confidence === 'low')
      needsReview.push('barcode')

    const quantityMilli = parseQuantityMilli(item.quantityText, unit)
    if (item.quantityText && quantityMilli === null)
      needsReview.push('quantity')
    const unitCostCents = parseMoneyToCents(item.unitCostText)
    if (item.unitCostText && unitCostCents === null)
      needsReview.push('unitCost')
    const labelPriceCents = parseMoneyToCents(item.salePriceText)

    lines.push({
      lineId: index + 1,
      name,
      barcode,
      size: cleaned(item.size.value, 20),
      color: cleaned(item.color.value, 30),
      unit,
      quantityMilli,
      unitCostCents,
      labelPriceCents:
        labelPriceCents && labelPriceCents > 0 ? labelPriceCents : null,
      match: organizationId
        ? await matchLine(organizationId, { barcode, name })
        : null,
      needsReview,
    })
  }

  const priced = lines.filter(
    l => l.quantityMilli !== null && l.unitCostCents !== null,
  )
  const itemsTotalCents =
    priced.length === 0
      ? null
      : priced.reduce(
          (sum, l) =>
            sum +
            Math.round(
              ((l.quantityMilli as number) * (l.unitCostCents as number)) /
                1000,
            ),
          0,
        )
  const invoiceTotalCents = parseMoneyToCents(extraction.invoiceTotalText)
  const totalMatches =
    itemsTotalCents === null || invoiceTotalCents === null
      ? null
      : Math.abs(itemsTotalCents - invoiceTotalCents) <=
        Math.max(1, lines.length)
  if (totalMatches === false)
    warnings.push('The sum of the items does not match the invoice total.')

  const supplierName = cleaned(extraction.supplierName, 120)
  let supplierMatch: DraftPayload['supplierMatch'] = null
  if (organizationId && supplierName) {
    const found = await prisma.suppliers.findMany({
      where: {
        organizationId,
        archivedAt: null,
        name: { equals: supplierName, mode: 'insensitive' },
      },
      select: { id: true, name: true },
      take: 2,
    })
    if (found.length === 1 && found[0]) supplierMatch = found[0]
  }

  return {
    documentType: extraction.documentType,
    supplierName,
    supplierMatch,
    invoiceNumber: cleaned(extraction.invoiceNumber, 60),
    invoiceTotalCents,
    itemsTotalCents,
    totalMatches,
    lines,
    warnings,
  }
}
