import { type Categories, Prisma, prisma } from '@repo/database'
import { assertDemoQuota } from '@/modules/demo/quota.js'
import { DomainError, notFound } from '@/utils/domain-error.js'
import { escapeLike, pageMeta } from '@/utils/pagination.js'
import { applyMovement, ensureStockLevel, type Tx } from '../stock/ledger.js'
import { assertQuantityFitsUnit } from '../stock/service.js'
import { type ProductRow, productInclude } from './mappers.js'

export type NewVariant = {
  sku: string
  name?: string
  attributes?: Record<string, string> | null
  priceCents: number
  costCents?: number
  minStockMilli?: number
  barcodes?: string[]
  openingStockMilli?: number
}

export type VariantPatch = Partial<
  Pick<
    NewVariant,
    'sku' | 'name' | 'attributes' | 'priceCents' | 'costCents' | 'minStockMilli'
  >
>

const json = (value: Record<string, string> | null | undefined) =>
  value === null ? Prisma.JsonNull : value

/**
 * Turns a unique-constraint violation into a 409 with a translated message.
 * Prisma reports the violated index in `meta`; we look for the column names.
 */
async function mapUnique<T>(
  work: () => Promise<T>,
  keys: { sku?: string; code?: string; name?: string },
): Promise<T> {
  try {
    return await work()
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      const where = `${JSON.stringify(error.meta ?? {})} ${error.message}`
      if (keys.sku && where.includes('sku'))
        throw new DomainError(409, keys.sku)
      if (keys.code && where.includes('code'))
        throw new DomainError(409, keys.code)
      if (keys.name && where.includes('name'))
        throw new DomainError(409, keys.name)
    }
    throw error
  }
}

/** Catalog of one store. `organizationId` is always the first argument and in every `where`. */
export class CatalogService {
  // ── Categories ────────────────────────────────────────────────────────────

  listCategories(organizationId: string): Promise<Categories[]> {
    return prisma.categories.findMany({
      where: { organizationId },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    })
  }

  private async assertCategory(
    organizationId: string,
    categoryId: string,
    key = 'catalog:categoryNotFound',
    db: Pick<Tx, 'categories'> = prisma,
  ): Promise<void> {
    const found = await db.categories.findFirst({
      where: { id: categoryId, organizationId },
      select: { id: true },
    })
    if (!found) throw notFound(key)
  }

  async createCategory(
    organizationId: string,
    input: { name: string; parentId?: string | null; sortOrder?: number },
  ): Promise<Categories> {
    if (input.parentId) {
      await this.assertCategory(
        organizationId,
        input.parentId,
        'catalog:categoryParentInvalid',
      )
    }
    return mapUnique(
      () =>
        prisma.categories.create({
          data: {
            organizationId,
            name: input.name,
            parentId: input.parentId ?? null,
            sortOrder: input.sortOrder ?? 0,
          },
        }),
      { name: 'catalog:categoryNameTaken' },
    )
  }

  async updateCategory(
    organizationId: string,
    categoryId: string,
    input: { name?: string; parentId?: string | null; sortOrder?: number },
  ): Promise<Categories> {
    // The cycle check reads other rows, so two concurrent moves (A under B and
    // B under A) could each pass it. One advisory lock per store serializes
    // category moves; it is released when the transaction ends.
    await prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`categories:${organizationId}`}))`
      await this.assertCategory(
        organizationId,
        categoryId,
        'catalog:categoryNotFound',
        tx,
      )
      if (input.parentId) {
        await this.assertCategory(
          organizationId,
          input.parentId,
          'catalog:categoryParentInvalid',
          tx,
        )
        await this.assertNoCycle(organizationId, categoryId, input.parentId, tx)
      }
      await mapUnique(
        () =>
          tx.categories.updateMany({
            where: { id: categoryId, organizationId },
            data: input,
          }),
        { name: 'catalog:categoryNameTaken' },
      )
    })
    const row = await prisma.categories.findFirst({
      where: { id: categoryId, organizationId },
    })
    if (!row) throw notFound('catalog:categoryNotFound')
    return row
  }

  /** A category cannot become its own ancestor. */
  private async assertNoCycle(
    organizationId: string,
    categoryId: string,
    newParentId: string,
    db: Pick<Tx, 'categories'> = prisma,
  ): Promise<void> {
    let cursor: string | null = newParentId
    for (let depth = 0; cursor && depth < 50; depth++) {
      if (cursor === categoryId) {
        throw new DomainError(400, 'catalog:categoryParentInvalid')
      }
      const parent: { parentId: string | null } | null =
        await db.categories.findFirst({
          where: { id: cursor, organizationId },
          select: { parentId: true },
        })
      cursor = parent?.parentId ?? null
    }
  }

  /** Products and subcategories of a deleted category are kept, just detached (ON DELETE SET NULL). */
  async deleteCategory(
    organizationId: string,
    categoryId: string,
  ): Promise<void> {
    const { count } = await prisma.categories.deleteMany({
      where: { id: categoryId, organizationId },
    })
    if (count === 0) throw notFound('catalog:categoryNotFound')
  }

  // ── Products ──────────────────────────────────────────────────────────────

  async listProducts(
    organizationId: string,
    input: {
      q?: string
      categoryId?: string
      supplierId?: string
      includeArchived?: boolean
      stockState?: 'ok' | 'low' | 'out'
      page: number
      pageSize: number
    },
  ): Promise<{ items: ProductRow[]; total: number }> {
    const where: Prisma.ProductsWhereInput = {
      organizationId,
      isActive: input.includeArchived ? undefined : true,
      categoryId: input.categoryId,
      supplierId: input.supplierId,
      ...(input.stockState
        ? await this.stockStateFilter(organizationId, input.stockState)
        : {}),
      OR: input.q
        ? [
            { name: { contains: escapeLike(input.q), mode: 'insensitive' } },
            {
              variants: {
                some: {
                  OR: [
                    {
                      sku: {
                        contains: escapeLike(input.q),
                        mode: 'insensitive',
                      },
                    },
                    { barcodes: { some: { code: input.q } } },
                  ],
                },
              },
            },
          ]
        : undefined,
    }
    const [items, total] = await Promise.all([
      prisma.products.findMany({
        where,
        include: productInclude(input.includeArchived ?? false),
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        ...pageMeta(input.page, input.pageSize),
      }),
      prisma.products.count({ where }),
    ])
    return { items, total }
  }

  /** Prisma cannot compare two columns across relations, hence the raw query. */
  private async stockStateFilter(
    organizationId: string,
    state: 'ok' | 'low' | 'out',
  ): Promise<Prisma.ProductsWhereInput> {
    const condition = {
      out: Prisma.sql`COALESCE(l."quantityMilli", 0) <= 0`,
      low: Prisma.sql`COALESCE(l."quantityMilli", 0) > 0 AND COALESCE(l."quantityMilli", 0) <= v."minStockMilli"`,
      ok: Prisma.sql`(COALESCE(l."quantityMilli", 0) <= 0 OR COALESCE(l."quantityMilli", 0) <= v."minStockMilli")`,
    }[state]
    const rows = await prisma.$queryRaw<{ productId: string }[]>`
      SELECT DISTINCT v."productId"
        FROM "product_variants" v
        LEFT JOIN "stock_levels" l ON l."variantId" = v."id"
       WHERE v."organizationId" = ${organizationId}::uuid
         AND v."isActive" = true
         AND ${condition}`
    const ids = rows.map(row => row.productId)
    return { id: state === 'ok' ? { notIn: ids } : { in: ids } }
  }

  async getProduct(
    organizationId: string,
    productId: string,
    includeArchived = true,
  ): Promise<ProductRow> {
    const row = await prisma.products.findFirst({
      where: { id: productId, organizationId },
      include: productInclude(includeArchived),
    })
    if (!row) throw notFound('catalog:productNotFound')
    return row
  }

  async createProduct(
    organizationId: string,
    userId: string,
    input: {
      name: string
      description?: string | null
      categoryId?: string | null
      supplierId?: string | null
      unit: 'UNIT' | 'KG'
      variants: NewVariant[]
    },
  ): Promise<ProductRow> {
    await assertDemoQuota('products', organizationId)
    this.assertNoDuplicates(input.variants)
    for (const v of input.variants) this.assertVariantQuantities(input.unit, v)
    if (input.categoryId)
      await this.assertCategory(organizationId, input.categoryId)
    if (input.supplierId)
      await this.assertSupplier(organizationId, input.supplierId)

    const id = await mapUnique(
      () =>
        prisma.$transaction(async tx => {
          const product = await tx.products.create({
            data: {
              organizationId,
              name: input.name,
              description: input.description ?? null,
              categoryId: input.categoryId ?? null,
              supplierId: input.supplierId ?? null,
              unit: input.unit,
            },
            select: { id: true },
          })
          for (const variant of input.variants) {
            await this.insertVariant(
              tx,
              organizationId,
              userId,
              product.id,
              variant,
            )
          }
          return product.id
        }),
      {
        sku: 'catalog:skuTaken',
        code: 'catalog:barcodeTaken',
      },
    )
    return this.getProduct(organizationId, id)
  }

  /**
   * One-request registration of a product found at the register. The SKU is the
   * barcode itself (suffixed `-2`, `-3`... when that SKU is already taken); a
   * barcode already registered in the store is a 409.
   */
  async createQuickProduct(
    organizationId: string,
    userId: string,
    input: {
      name: string
      priceCents: number
      barcode: string
      unit: 'UNIT' | 'KG'
    },
  ): Promise<ProductRow> {
    await assertDemoQuota('products', organizationId)
    const taken = await prisma.productVariants.findMany({
      where: {
        organizationId,
        sku: { startsWith: input.barcode },
      },
      select: { sku: true },
    })
    const used = new Set(taken.map(t => t.sku))
    let sku = input.barcode
    for (let n = 2; used.has(sku); n++) sku = `${input.barcode}-${n}`
    const product = await this.createProduct(organizationId, userId, {
      name: input.name,
      unit: input.unit,
      variants: [
        { sku, priceCents: input.priceCents, barcodes: [input.barcode] },
      ],
    })
    await prisma.productVariants.updateMany({
      where: { organizationId, productId: product.id },
      data: { stockPending: true },
    })
    return this.getProduct(organizationId, product.id)
  }

  async updateProduct(
    organizationId: string,
    productId: string,
    input: {
      name?: string
      description?: string | null
      categoryId?: string | null
      supplierId?: string | null
    },
  ): Promise<ProductRow> {
    if (input.categoryId)
      await this.assertCategory(organizationId, input.categoryId)
    if (input.supplierId)
      await this.assertSupplier(organizationId, input.supplierId)
    const { count } = await prisma.products.updateMany({
      where: { id: productId, organizationId },
      data: input,
    })
    if (count === 0) throw notFound('catalog:productNotFound')
    return this.getProduct(organizationId, productId)
  }

  /** Archiving hides the product and all its variants from sale; history and stock stay. */
  async archiveProduct(
    organizationId: string,
    productId: string,
  ): Promise<ProductRow> {
    const now = new Date()
    await prisma.$transaction(async tx => {
      const { count } = await tx.products.updateMany({
        where: { id: productId, organizationId },
        data: { isActive: false, archivedAt: now },
      })
      if (count === 0) throw notFound('catalog:productNotFound')
      await tx.productVariants.updateMany({
        where: { productId, organizationId, isActive: true },
        data: { isActive: false, archivedAt: now },
      })
    })
    return this.getProduct(organizationId, productId)
  }

  /**
   * Undoes `archiveProduct`. Variants archived before the product (one by one)
   * carry another timestamp and stay archived.
   */
  async restoreProduct(
    organizationId: string,
    productId: string,
  ): Promise<ProductRow> {
    await prisma.$transaction(async tx => {
      const product = await tx.products.findFirst({
        where: { id: productId, organizationId },
        select: { archivedAt: true },
      })
      if (!product) throw notFound('catalog:productNotFound')
      if (!product.archivedAt) return
      await tx.products.updateMany({
        where: { id: productId, organizationId },
        data: { isActive: true, archivedAt: null },
      })
      await tx.productVariants.updateMany({
        where: { productId, organizationId, archivedAt: product.archivedAt },
        data: { isActive: true, archivedAt: null },
      })
    })
    return this.getProduct(organizationId, productId)
  }

  // ── Variants ──────────────────────────────────────────────────────────────

  async createVariant(
    organizationId: string,
    userId: string,
    productId: string,
    input: NewVariant,
  ): Promise<ProductRow> {
    const product = await prisma.products.findFirst({
      where: { id: productId, organizationId },
      select: { unit: true, isActive: true },
    })
    if (!product) throw notFound('catalog:productNotFound')
    // A variant of an archived product would be sellable and listed in stock.
    if (!product.isActive) throw new DomainError(409, 'catalog:productArchived')
    this.assertNoDuplicates([input])
    this.assertVariantQuantities(product.unit, input)
    await mapUnique(
      () =>
        prisma.$transaction(tx =>
          this.insertVariant(tx, organizationId, userId, productId, input),
        ),
      { sku: 'catalog:skuTaken', code: 'catalog:barcodeTaken' },
    )
    return this.getProduct(organizationId, productId)
  }

  async updateVariant(
    organizationId: string,
    variantId: string,
    input: VariantPatch,
  ): Promise<ProductRow> {
    const variant = await prisma.productVariants.findFirst({
      where: { id: variantId, organizationId },
      select: { productId: true, product: { select: { unit: true } } },
    })
    if (!variant) throw notFound('catalog:variantNotFound')
    if (input.minStockMilli !== undefined) {
      assertQuantityFitsUnit(
        variant.product.unit,
        input.minStockMilli,
        'catalog:quantityNotWhole',
      )
    }
    await mapUnique(
      () =>
        prisma.productVariants.updateMany({
          where: { id: variantId, organizationId },
          data: {
            sku: input.sku,
            name: input.name,
            attributes: json(input.attributes),
            priceCents: input.priceCents,
            costCents: input.costCents,
            minStockMilli: input.minStockMilli,
          },
        }),
      { sku: 'catalog:skuTaken' },
    )
    return this.getProduct(organizationId, variant.productId)
  }

  async archiveVariant(
    organizationId: string,
    variantId: string,
  ): Promise<ProductRow> {
    const variant = await prisma.productVariants.findFirst({
      where: { id: variantId, organizationId },
      select: { productId: true },
    })
    if (!variant) throw notFound('catalog:variantNotFound')
    await prisma.productVariants.updateMany({
      where: { id: variantId, organizationId },
      data: { isActive: false, archivedAt: new Date() },
    })
    return this.getProduct(organizationId, variant.productId)
  }

  // ── Images ────────────────────────────────────────────────────────────────

  /** Checks the product exists in this store and returns it. */
  async assertProduct(organizationId: string, productId: string) {
    const product = await prisma.products.findFirst({
      where: { id: productId, organizationId },
      select: { id: true, isActive: true },
    })
    if (!product) throw notFound('catalog:productNotFound')
    return product
  }

  async setProductImage(
    organizationId: string,
    productId: string,
    key: string | null,
  ): Promise<ProductRow> {
    await this.assertProduct(organizationId, productId)
    await prisma.products.updateMany({
      where: { id: productId, organizationId },
      data: { imageKey: key },
    })
    return this.getProduct(organizationId, productId)
  }

  async productImageKey(
    organizationId: string,
    productId: string,
  ): Promise<string | null> {
    const row = await prisma.products.findFirst({
      where: { id: productId, organizationId },
      select: { imageKey: true },
    })
    return row?.imageKey ?? null
  }

  async variantImageKey(
    organizationId: string,
    variantId: string,
  ): Promise<string | null> {
    const row = await prisma.productVariants.findFirst({
      where: { id: variantId, organizationId },
      select: { imageKey: true },
    })
    return row?.imageKey ?? null
  }

  /** Variants of one colour share a file: it stays while anything points at it. */
  async isImageKeyInUse(organizationId: string, key: string): Promise<boolean> {
    const [products, variants] = await Promise.all([
      prisma.products.count({ where: { organizationId, imageKey: key } }),
      prisma.productVariants.count({
        where: { organizationId, imageKey: key },
      }),
    ])
    return products + variants > 0
  }

  /** The variant's product id, for building the key prefix. */
  async variantProductId(
    organizationId: string,
    variantId: string,
  ): Promise<string> {
    const variant = await prisma.productVariants.findFirst({
      where: { id: variantId, organizationId },
      select: { productId: true },
    })
    if (!variant) throw notFound('catalog:variantNotFound')
    return variant.productId
  }

  async setVariantImage(
    organizationId: string,
    variantId: string,
    key: string | null,
  ): Promise<ProductRow> {
    const productId = await this.variantProductId(organizationId, variantId)
    await prisma.productVariants.updateMany({
      where: { id: variantId, organizationId },
      data: { imageKey: key },
    })
    return this.getProduct(organizationId, productId)
  }

  // ── Barcodes ──────────────────────────────────────────────────────────────

  async addBarcode(
    organizationId: string,
    variantId: string,
    code: string,
  ): Promise<ProductRow> {
    const variant = await prisma.productVariants.findFirst({
      where: { id: variantId, organizationId },
      select: { productId: true },
    })
    if (!variant) throw notFound('catalog:variantNotFound')
    await mapUnique(
      () =>
        prisma.barcodes.create({ data: { organizationId, variantId, code } }),
      { code: 'catalog:barcodeTaken' },
    )
    return this.getProduct(organizationId, variant.productId)
  }

  async removeBarcode(
    organizationId: string,
    barcodeId: string,
  ): Promise<ProductRow> {
    const barcode = await prisma.barcodes.findFirst({
      where: { id: barcodeId, organizationId },
      select: { variant: { select: { productId: true } } },
    })
    if (!barcode) throw notFound('catalog:barcodeNotFound')
    await prisma.barcodes.deleteMany({
      where: { id: barcodeId, organizationId },
    })
    return this.getProduct(organizationId, barcode.variant.productId)
  }

  /** Scan lookup: exact code, only sellable (active) variants. */
  async findVariantByBarcode(organizationId: string, code: string) {
    const row = await prisma.barcodes.findFirst({
      where: {
        organizationId,
        code,
        variant: { isActive: true, product: { isActive: true } },
      },
      include: {
        variant: {
          include: {
            product: true,
            stockLevel: { select: { quantityMilli: true } },
          },
        },
      },
    })
    if (!row) throw notFound('catalog:barcodeNotFound')
    return row
  }

  // ── Internals ─────────────────────────────────────────────────────────────

  private async insertVariant(
    tx: Tx,
    organizationId: string,
    userId: string,
    productId: string,
    input: NewVariant,
  ): Promise<void> {
    const variant = await tx.productVariants.create({
      data: {
        organizationId,
        productId,
        sku: input.sku,
        name: input.name ?? '',
        attributes: json(input.attributes),
        priceCents: input.priceCents,
        costCents: input.costCents ?? 0,
        minStockMilli: input.minStockMilli ?? 0,
        barcodes: {
          create: (input.barcodes ?? []).map(code => ({
            organizationId,
            code,
          })),
        },
      },
      select: { id: true, costCents: true },
    })
    await ensureStockLevel(tx, organizationId, variant.id)
    if (input.openingStockMilli && input.openingStockMilli > 0) {
      await applyMovement(
        tx,
        organizationId,
        variant.id,
        'OPENING',
        input.openingStockMilli,
        {
          allowNegative: true,
          userId,
          unitCostCents: variant.costCents,
        },
      )
    }
  }

  private async assertSupplier(organizationId: string, supplierId: string) {
    const found = await prisma.suppliers.findFirst({
      where: { id: supplierId, organizationId },
      select: { id: true },
    })
    if (!found) throw notFound('catalog:supplierNotFound')
  }

  private assertVariantQuantities(unit: 'UNIT' | 'KG', v: NewVariant) {
    for (const quantity of [v.openingStockMilli, v.minStockMilli]) {
      if (quantity !== undefined) {
        assertQuantityFitsUnit(unit, quantity, 'catalog:quantityNotWhole')
      }
    }
  }

  private assertNoDuplicates(variants: NewVariant[]) {
    const skus = variants.map(v => v.sku)
    const codes = variants.flatMap(v => v.barcodes ?? [])
    if (
      new Set(skus).size !== skus.length ||
      new Set(codes).size !== codes.length
    ) {
      throw new DomainError(400, 'catalog:duplicateInRequest')
    }
  }
}
