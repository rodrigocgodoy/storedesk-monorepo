import { randomUUID } from 'node:crypto'
import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
} from '@aws-sdk/client-s3'
import { createPresignedPost } from '@aws-sdk/s3-presigned-post'
import { effectiveUploadMaxBytes } from '@/modules/demo/uploads.js'
import { DomainError } from '@/utils/domain-error.js'
import { env } from '@/utils/environment.js'
import { getS3Client, publicUrlFor } from './client.js'

/** Tipos de imagem aceitos para avatar → extensão do arquivo. */
const AVATAR_TYPES: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
}

/** Product photos: no GIF (animated files are heavy on a shop screen). */
const PRODUCT_IMAGE_TYPES: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
}

/** Image type told by the first bytes of a file (not by its name or header). */
export function sniffImageType(
  bytes: Uint8Array,
): 'png' | 'jpg' | 'webp' | null {
  const at = (i: number) => bytes[i] ?? -1
  const ascii = (from: number, text: string) =>
    [...text].every((ch, i) => at(from + i) === ch.charCodeAt(0))
  if (
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every(
      (byte, i) => at(i) === byte,
    )
  ) {
    return 'png'
  }
  if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return 'jpg'
  if (ascii(0, 'RIFF') && ascii(8, 'WEBP')) return 'webp'
  return null
}

export type AvatarPresign = {
  /** URL do bucket para o POST multipart. */
  url: string
  /** Campos que devem ir no form-data (inclui a policy assinada). */
  fields: Record<string, string>
  /** URL pública final do objeto (salve em `user.image` após o upload). */
  publicUrl: string
}

export type ProductImagePresign = AvatarPresign & {
  /** Send this back to `PUT /products/:id/image` once the upload finishes. */
  key: string
  maxBytes: number
}

export class StorageService {
  /** `true` se o `contentType` é uma imagem aceita para avatar. */
  isAllowedAvatarType(contentType: string): boolean {
    return contentType in AVATAR_TYPES
  }

  /**
   * Gera um POST pré-assinado para o upload **direto** do avatar pro S3. A
   * policy força o tipo de conteúdo e limita o tamanho (`AVATAR_MAX_BYTES`) —
   * validação do lado do storage, não só do client.
   */
  async presignAvatar(
    userId: string,
    contentType: string,
  ): Promise<AvatarPresign> {
    const ext = AVATAR_TYPES[contentType]
    const key = `avatars/${userId}/${randomUUID()}.${ext}`
    const { url, fields } = await createPresignedPost(getS3Client(), {
      Bucket: env.S3_BUCKET,
      Key: key,
      Conditions: [
        ['content-length-range', 1, env.AVATAR_MAX_BYTES],
        ['eq', '$Content-Type', contentType],
      ],
      Fields: { 'Content-Type': contentType },
      Expires: 120,
    })
    return { url, fields, publicUrl: publicUrlFor(key) }
  }

  isAllowedProductImageType(contentType: string): boolean {
    return contentType in PRODUCT_IMAGE_TYPES
  }

  /** Every product (and variant) photo of a store lives under this prefix. */
  productImagePrefix(organizationId: string, productId: string): string {
    return `stores/${organizationId}/products/${productId}/`
  }

  /** `true` when `key` is a photo key of this product, in this store. */
  isProductImageKey(
    organizationId: string,
    productId: string,
    key: string,
  ): boolean {
    const prefix = this.productImagePrefix(organizationId, productId)
    return (
      key.startsWith(prefix) &&
      /^[0-9a-f-]{36}\.(png|jpg|webp)$/.test(key.slice(prefix.length))
    )
  }

  /**
   * Presigned POST for a product photo. The policy pins the content type and
   * limits the size (`PRODUCT_IMAGE_MAX_BYTES`) on the storage side, and the
   * key is built here, so the client cannot write outside its own product.
   */
  async presignProductImage(
    organizationId: string,
    productId: string,
    contentType: string,
  ): Promise<ProductImagePresign> {
    const ext = PRODUCT_IMAGE_TYPES[contentType]
    const maxBytes = effectiveUploadMaxBytes(env.PRODUCT_IMAGE_MAX_BYTES)
    const key = `${this.productImagePrefix(organizationId, productId)}${randomUUID()}.${ext}`
    const { url, fields } = await createPresignedPost(getS3Client(), {
      Bucket: env.S3_BUCKET,
      Key: key,
      Conditions: [
        ['content-length-range', 1, maxBytes],
        ['eq', '$Content-Type', contentType],
      ],
      Fields: { 'Content-Type': contentType },
      Expires: 120,
    })
    return {
      url,
      fields,
      key,
      publicUrl: publicUrlFor(key),
      maxBytes,
    }
  }

  /**
   * Deletes a product photo nothing points at anymore. Only keys of this store
   * are touched. Best-effort: the data is already saved, so a storage failure
   * leaves an orphan file instead of failing the request.
   */
  async deleteProductImage(organizationId: string, key: string): Promise<void> {
    if (!key.startsWith(`stores/${organizationId}/products/`)) return
    try {
      await getS3Client().send(
        new DeleteObjectCommand({ Bucket: env.S3_BUCKET, Key: key }),
      )
    } catch (error) {
      // biome-ignore lint/suspicious/noConsole: orphan file, not a user error
      console.error('[storage] could not delete product photo', key, error)
    }
  }

  /**
   * The storage policy pins the declared type, but that is only a header the
   * browser sends. Before a key is attached to a product, read its first bytes
   * and check they are really a PNG, JPEG or WebP matching the key's extension.
   * A file that fails is deleted, so nothing broken stays in the bucket.
   */
  async assertProductImageContent(key: string): Promise<void> {
    const ext = key.split('.').pop()
    let head: Uint8Array
    try {
      const res = await getS3Client().send(
        new GetObjectCommand({
          Bucket: env.S3_BUCKET,
          Key: key,
          Range: 'bytes=0-15',
        }),
      )
      head = (await res.Body?.transformToByteArray()) ?? new Uint8Array()
    } catch {
      // Nothing was uploaded under this key (or the storage is unreachable).
      throw new DomainError(400, 'catalog:imageMissing')
    }
    if (sniffImageType(head) !== ext) {
      await getS3Client()
        .send(new DeleteObjectCommand({ Bucket: env.S3_BUCKET, Key: key }))
        .catch(() => {})
      throw new DomainError(400, 'catalog:imageContentInvalid')
    }
  }

  /**
   * Demo reset: deletes every file of the bucket under `stores/` and `avatars/`
   * (what the API writes) that is not in `keep`. Anything else in the bucket is
   * left alone. Returns how many files were deleted.
   */
  async pruneExcept(keep: ReadonlySet<string>): Promise<number> {
    const s3 = getS3Client()
    let deleted = 0
    for (const Prefix of ['stores/', 'avatars/']) {
      let ContinuationToken: string | undefined
      do {
        const page = await s3.send(
          new ListObjectsV2Command({
            Bucket: env.S3_BUCKET,
            Prefix,
            ContinuationToken,
          }),
        )
        const doomed = (page.Contents ?? [])
          .map(object => object.Key)
          .filter(
            (key): key is string => Boolean(key) && !keep.has(key as string),
          )
        if (doomed.length > 0) {
          await s3.send(
            new DeleteObjectsCommand({
              Bucket: env.S3_BUCKET,
              Delete: { Objects: doomed.map(Key => ({ Key })), Quiet: true },
            }),
          )
          deleted += doomed.length
        }
        ContinuationToken = page.IsTruncated
          ? page.NextContinuationToken
          : undefined
      } while (ContinuationToken)
    }
    return deleted
  }
}
