import { randomUUID } from 'node:crypto'
import { createPresignedPost } from '@aws-sdk/s3-presigned-post'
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
    const key = `${this.productImagePrefix(organizationId, productId)}${randomUUID()}.${ext}`
    const { url, fields } = await createPresignedPost(getS3Client(), {
      Bucket: env.S3_BUCKET,
      Key: key,
      Conditions: [
        ['content-length-range', 1, env.PRODUCT_IMAGE_MAX_BYTES],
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
      maxBytes: env.PRODUCT_IMAGE_MAX_BYTES,
    }
  }
}
