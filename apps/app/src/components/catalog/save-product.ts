import {
  addBarcode,
  archiveVariant,
  createProduct,
  createVariant,
  getProduct,
  removeBarcode,
  setProductImage,
  setVariantImage,
  updateProduct,
  updateVariant,
} from '@repo/api-client/hooks'
import { parseBarcodes, type VariantRow, variantName } from '@/lib/variant-grid'
import {
  attributesOf,
  liveVariants,
  type ProductDetail,
  type ProductValues,
  skuOf,
} from './product-values'
import { uploadPhoto } from './upload-photo'

/**
 * Photo changes waiting for the save, by "main", "color:<name>" or "row:<key>".
 * A file is a new photo; `null` removes the stored one.
 */
export type PendingPhotos = Record<string, File | null>

function variantBody(values: ProductValues, row: VariantRow) {
  const cost = row.costCents ?? values.costCents
  return {
    sku: skuOf(values.name, row),
    priceCents: row.priceCents ?? values.priceCents ?? 0,
    ...(cost !== null && { costCents: cost }),
    minStockMilli: row.minStockMilli ?? 0,
  }
}

function header(values: ProductValues) {
  return {
    name: values.name.trim(),
    categoryId: values.categoryId || null,
    supplierId: values.supplierId || null,
  }
}

async function create(values: ProductValues) {
  const { data } = await createProduct({
    ...header(values),
    unit: values.unit,
    variants: values.variants.map(row => ({
      ...variantBody(values, row),
      name: variantName(row),
      attributes: attributesOf(row),
      barcodes: parseBarcodes(row.barcodes),
      openingStockMilli: row.openingStockMilli ?? 0,
    })),
  })
  const bySku = new Map(data.variants.map(v => [v.sku, v.id]))
  return {
    productId: data.id,
    variantIds: new Map(
      values.variants.map(row => [row.key, bySku.get(skuOf(values.name, row))]),
    ),
  }
}

async function update(
  values: ProductValues,
  product: ProductDetail,
  onCreated: (key: string, variantId: string) => void,
) {
  await updateProduct(product.id, header(values))

  const existing = new Map(liveVariants(product).map(v => [v.id, v]))
  const kept = new Set(values.variants.map(row => row.variantId))
  for (const id of existing.keys()) {
    if (!kept.has(id)) await archiveVariant(id)
  }

  const variantIds = new Map<string, string | undefined>()
  for (const row of values.variants) {
    const body = variantBody(values, row)
    const before = row.variantId ? existing.get(row.variantId) : undefined
    const codes = parseBarcodes(row.barcodes)

    if (!before) {
      const { data } = await createVariant(product.id, {
        ...body,
        name: variantName(row),
        attributes: attributesOf(row),
        barcodes: codes,
        openingStockMilli: row.openingStockMilli ?? 0,
      })
      onCreated(row.key, data.id)
      variantIds.set(row.key, data.id)
      continue
    }

    variantIds.set(row.key, before.id)
    const attributes = attributesOf(row, before.attributes)
    const renamed =
      (before.attributes?.color ?? '') !== row.color ||
      (before.attributes?.size ?? '') !== row.size
    const changed =
      renamed ||
      body.sku !== before.sku ||
      body.priceCents !== before.priceCents ||
      body.minStockMilli !== before.minStockMilli ||
      ('costCents' in before &&
        body.costCents !== undefined &&
        body.costCents !== before.costCents)
    if (changed) {
      await updateVariant(before.id, {
        ...body,
        ...(renamed && { name: variantName(row), attributes }),
      })
    }
    for (const barcode of before.barcodes) {
      if (!codes.includes(barcode.code)) await removeBarcode(barcode.id)
    }
    for (const code of codes) {
      if (!before.barcodes.some(b => b.code === code)) {
        await addBarcode(before.id, { code })
      }
    }
  }
  return { productId: product.id, variantIds }
}

/**
 * Uploads each file once and points the product or variants at it. One bad
 * photo never drops the good ones of the same save: every photo is tried and
 * the first failure is returned.
 */
export async function savePhotos(
  productId: string,
  rows: VariantRow[],
  variantIds: Map<string, string | undefined>,
  photos: PendingPhotos,
): Promise<unknown> {
  let firstError: unknown
  const fail = (error: unknown) => {
    firstError ??= error
  }
  if (photos.main === null) {
    try {
      await setProductImage(productId, { key: null })
    } catch (error) {
      fail(error)
    }
  } else if (photos.main) {
    try {
      const key = await uploadPhoto(productId, photos.main)
      await setProductImage(productId, { key })
    } catch (error) {
      fail(error)
    }
  }
  const uploaded = new Map<File, string | Error>()
  for (const row of rows) {
    const rowSlot = `row:${row.key}`
    const file =
      rowSlot in photos ? photos[rowSlot] : photos[`color:${row.color}`]
    const variantId = variantIds.get(row.key)
    if (file === undefined || !variantId) continue
    try {
      if (file === null) {
        await setVariantImage(variantId, { key: null })
        continue
      }
      let key = uploaded.get(file)
      if (key instanceof Error) throw key
      if (!key) {
        try {
          key = await uploadPhoto(productId, file)
        } catch (error) {
          uploaded.set(file, error as Error)
          throw error
        }
        uploaded.set(file, key)
      }
      await setVariantImage(variantId, { key })
    } catch (error) {
      fail(error)
    }
  }
  return firstError
}

/**
 * Saves the data first and the photos after, so missing storage never costs the
 * user what was typed. A photo failure comes back in `photoError`.
 */
export async function saveProduct({
  values,
  product,
  photos,
  onCreated,
}: {
  values: ProductValues
  product?: ProductDetail
  photos: PendingPhotos
  onCreated: (key: string, variantId: string) => void
}) {
  const { productId, variantIds } = product
    ? await update(values, product, onCreated)
    : await create(values)

  const photoError = await savePhotos(
    productId,
    values.variants,
    variantIds,
    photos,
  )
  return { productId, photoError }
}

export async function fetchProduct(productId: string) {
  return (await getProduct(productId)).data
}
