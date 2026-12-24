import { fireEvent } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ProductPhoto } from '@/components/sale/product-photo'
import { render } from './helpers/render'

describe('ProductPhoto', () => {
  it('fills its box instead of letterboxing the photo', async () => {
    const { container } = await render(
      <ProductPhoto url="/photo.jpg" className="size-40" />,
    )
    const img = container.querySelector('img')
    expect(img).toHaveClass('object-cover', 'size-full')
    expect(img).not.toHaveClass('object-contain')
  })

  it('shows the placeholder when the photo fails to load', async () => {
    const { container } = await render(<ProductPhoto url="/missing.jpg" />)
    const img = container.querySelector('img') as HTMLImageElement
    fireEvent.error(img)
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('svg')).not.toBeNull()
  })
})
