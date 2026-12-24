import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import {
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3'
import type { PrismaClient } from '../generated/client/index.js'

/**
 * Photos for the demo store. One file per product in `seed-assets/products/`:
 *
 *   calca-jeans-reta.jpg          -> image of the product "Calça Jeans Reta"
 *   calca-jeans-reta--azul.jpg    -> image of its variants whose color is "Azul"
 *
 * Product name and color are matched in kebab-case without accents. A product
 * without a file keeps no image. Files are uploaded to the same key layout the
 * API uses (`stores/<org>/products/<product>/<uuid>.<ext>`), with a uuid
 * derived from the file content, so a second run finds the same key and
 * uploads nothing.
 */

export type SeedS3Config = {
  endpoint?: string
  region: string
  accessKeyId: string
  secretAccessKey: string
  bucket: string
}

const CONTENT_TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
}
// Extension used in the key (the API only accepts png, jpg and webp).
const KEY_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

/** `Calça Jeans Reta` -> `calca-jeans-reta`. */
export function kebab(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** Reads the S3 settings from the environment; `null` when storage is off. */
export function s3ConfigFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): SeedS3Config | null {
  const { S3_BUCKET, S3_ACCESS_KEY, S3_SECRET_KEY } = env
  if (!S3_BUCKET || !S3_ACCESS_KEY || !S3_SECRET_KEY) return null
  return {
    endpoint: env.S3_ENDPOINT || undefined,
    region: env.S3_REGION || 'auto',
    accessKeyId: S3_ACCESS_KEY,
    secretAccessKey: S3_SECRET_KEY,
    bucket: S3_BUCKET,
  }
}

/** Deterministic uuid-shaped id (the API only accepts `[0-9a-f-]{36}`). */
function uuidFrom(seed: string): string {
  const h = createHash('sha256').update(seed).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`
}

export type SeedImageResult = {
  uploaded: number
  unchanged: number
  /** Files that matched no product (or no variant color). */
  unmatched: string[]
}

export async function attachSeedImages(options: {
  prisma: PrismaClient
  organizationId: string
  dir: string
  s3: SeedS3Config
}): Promise<SeedImageResult> {
  const { prisma, organizationId, dir, s3 } = options
  const client = new S3Client({
    region: s3.region,
    endpoint: s3.endpoint,
    forcePathStyle: Boolean(s3.endpoint),
    credentials: {
      accessKeyId: s3.accessKeyId,
      secretAccessKey: s3.secretAccessKey,
    },
  })

  const result: SeedImageResult = { uploaded: 0, unchanged: 0, unmatched: [] }
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
  const files = entries
    .filter(
      e => e.isFile() && path.extname(e.name).toLowerCase() in CONTENT_TYPES,
    )
    .map(e => e.name)
    .sort()

  const products = await prisma.products.findMany({
    where: { organizationId },
    select: { id: true, name: true, imageKey: true },
  })
  const bySlug = new Map(products.map(p => [kebab(p.name), p]))

  const exists = (key: string) =>
    client
      .send(new HeadObjectCommand({ Bucket: s3.bucket, Key: key }))
      .then(() => true)
      .catch(() => false)

  /** Content-derived key: same file, same key, on every run. */
  const keyFor = (
    productId: string,
    file: string,
    body: Buffer,
    contentType: string,
  ) => {
    const hash = createHash('sha256').update(body).digest('hex')
    return `stores/${organizationId}/products/${productId}/${uuidFrom(`${file}:${hash}`)}.${KEY_EXT[contentType]}`
  }

  for (const file of files) {
    const ext = path.extname(file)
    const [productSlug, colorSlug] = path.basename(file, ext).split('--')
    const product = bySlug.get(productSlug ?? '')
    if (!product) {
      result.unmatched.push(file)
      continue
    }
    const contentType = CONTENT_TYPES[ext.toLowerCase()] as string
    const body = await readFile(path.join(dir, file))
    const key = keyFor(product.id, file, body, contentType)

    const targets: { current: string | null; save: () => Promise<unknown> }[] =
      []
    if (colorSlug) {
      const variants = await prisma.productVariants.findMany({
        where: { organizationId, productId: product.id },
        select: { id: true, attributes: true, imageKey: true },
      })
      for (const v of variants) {
        const color = (v.attributes as { color?: string } | null)?.color
        if (color && kebab(color) === colorSlug) {
          targets.push({
            current: v.imageKey,
            save: () =>
              prisma.productVariants.update({
                where: { id: v.id },
                data: { imageKey: key },
              }),
          })
        }
      }
      if (targets.length === 0) {
        result.unmatched.push(file)
        continue
      }
    } else {
      targets.push({
        current: product.imageKey,
        save: () =>
          prisma.products.update({
            where: { id: product.id },
            data: { imageKey: key },
          }),
      })
    }

    const stale = targets.filter(t => t.current !== key)
    const present = await exists(key)
    if (!present) {
      await client.send(
        new PutObjectCommand({
          Bucket: s3.bucket,
          Key: key,
          Body: body,
          ContentType: contentType,
        }),
      )
      result.uploaded += 1
    } else if (stale.length === 0) {
      result.unchanged += 1
    }
    for (const t of stale) await t.save()
  }

  client.destroy()
  return result
}
