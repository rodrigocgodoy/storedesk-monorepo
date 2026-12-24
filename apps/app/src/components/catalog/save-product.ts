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

/** Photos waiting for the save, by "main", "color:<name>" or "row:<key>". */
export type PendingPhotos = Record<string, File>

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

/** Uploads each file once and points the product or variants at it. */
async function savePhotos(
  productId: string,
  rows: VariantRow[],
  variantIds: Map<string, string | undefined>,
  photos: PendingPhotos,
) {
  if (photos.main) {
    const key = await uploadPhoto(productId, photos.main)
    await setProductImage(productId, { key })
  }
  const uploaded = new Map<File, string>()
  for (const row of rows) {
    const file = photos[`row:${row.key}`] ?? photos[`color:${row.color}`]
    const variantId = variantIds.get(row.key)
    if (!file || !variantId) continue
    let key = uploaded.get(file)
    if (!key) {
      key = await uploadPhoto(productId, file)
      uploaded.set(file, key)
    }
    await setVariantImage(variantId, { key })
  }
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

  let photoError: unknown
  try {
    await savePhotos(productId, values.variants, variantIds, photos)
  } catch (error) {
    photoError = error
  }
  return { productId, photoError }
}

export async function fetchProduct(productId: string) {
  return (await getProduct(productId)).data
}
