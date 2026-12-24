import { createProductImageUpload } from '@repo/api-client/hooks'
import { PHOTO_TYPES } from './photo-input'

export class PhotoError extends Error {
  constructor(readonly reason: 'type' | 'size' | 'upload') {
    super(reason)
  }
}

/** Presigned flow: ask for a POST policy, send the file straight to storage. */
export async function uploadPhoto(
  productId: string,
  file: File,
): Promise<string> {
  const contentType = PHOTO_TYPES.find(type => type === file.type)
  if (!contentType) throw new PhotoError('type')

  const { data } = await createProductImageUpload(productId, { contentType })
  if (file.size > data.maxBytes) throw new PhotoError('size')

  const body = new FormData()
  for (const [key, value] of Object.entries(data.fields)) {
    body.append(key, value as string)
  }
  body.append('file', file)

  const response = await fetch(data.url, { method: 'POST', body })
  if (!response.ok) throw new PhotoError('upload')
  return data.key
}
