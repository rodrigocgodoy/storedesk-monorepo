import { beforeEach, describe, expect, it, vi } from 'vitest'

const calls = vi.hoisted(() => ({
  uploadPhoto: vi.fn(),
  setProductImage: vi.fn(),
  setVariantImage: vi.fn(),
}))

vi.mock('@/components/catalog/upload-photo', () => ({
  uploadPhoto: calls.uploadPhoto,
}))
vi.mock('@repo/api-client/hooks', async importOriginal => ({
  ...(await importOriginal<Record<string, unknown>>()),
  setProductImage: calls.setProductImage,
  setVariantImage: calls.setVariantImage,
}))

import { savePhotos } from '@/components/catalog/save-product'

const file = (name: string) => new File(['x'], name, { type: 'image/png' })
const row = (key: string, color: string) =>
  ({ key, color }) as unknown as Parameters<typeof savePhotos>[1][number]

describe('M1 photos of one save', () => {
  beforeEach(() => vi.clearAllMocks())

  it('M1: one bad photo does not drop the good ones, and its error comes back', async () => {
    const bad = file('bad.png')
    const good = file('good.png')
    calls.uploadPhoto.mockImplementation(async (_id: string, f: File) => {
      if (f === bad) throw new Error('bad photo')
      return `key-${f.name}`
    })
    const error = await savePhotos(
      'p1',
      [row('a', 'Azul'), row('b', 'Preta')],
      new Map([
        ['a', 'v-a'],
        ['b', 'v-b'],
      ]),
      { 'row:a': bad, 'row:b': good },
    )
    expect(error).toBeInstanceOf(Error)
    expect(calls.setVariantImage).toHaveBeenCalledTimes(1)
    expect(calls.setVariantImage).toHaveBeenCalledWith('v-b', {
      key: 'key-good.png',
    })
  })

  it('M1: a bad main photo still lets the variant photos through', async () => {
    const main = file('main.png')
    const variant = file('v.png')
    calls.uploadPhoto.mockImplementation(async (_id: string, f: File) => {
      if (f === main) throw new Error('bad main')
      return 'k'
    })
    const error = await savePhotos(
      'p1',
      [row('a', 'Azul')],
      new Map([['a', 'v-a']]),
      {
        main,
        'row:a': variant,
      },
    )
    expect(error).toBeInstanceOf(Error)
    expect(calls.setVariantImage).toHaveBeenCalledWith('v-a', { key: 'k' })
  })
})

describe('removing saved photos', () => {
  beforeEach(() => vi.clearAllMocks())

  it('sends a null key for the removed slots and uploads nothing', async () => {
    await savePhotos(
      'p1',
      [row('a', 'Azul'), row('b', 'Preta')],
      new Map([
        ['a', 'v-a'],
        ['b', 'v-b'],
      ]),
      { main: null, 'color:Azul': null },
    )
    expect(calls.setProductImage).toHaveBeenCalledWith('p1', { key: null })
    expect(calls.setVariantImage).toHaveBeenCalledTimes(1)
    expect(calls.setVariantImage).toHaveBeenCalledWith('v-a', { key: null })
    expect(calls.uploadPhoto).not.toHaveBeenCalled()
  })
})
