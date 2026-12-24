import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { PhotoInput } from '@/components/catalog/photo-input'
import { render } from './helpers/render'

describe('PhotoInput', () => {
  it('lets the user drop a picked photo before saving', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:preview')
    URL.revokeObjectURL = vi.fn()
    const onClear = vi.fn()
    const file = new File(['x'], 'foto.png', { type: 'image/png' })
    await render(
      <PhotoInput
        label="Principal"
        file={file}
        onPick={vi.fn()}
        onClear={onClear}
      />,
    )
    await userEvent.click(
      screen.getByRole('button', {
        name: 'Remover foto escolhida: Principal',
      }),
    )
    expect(onClear).toHaveBeenCalledTimes(1)
  })

  it('offers to remove a stored photo, and hides it once marked', async () => {
    const onClear = vi.fn()
    const props = {
      label: 'Principal',
      current: '/a.png',
      onPick: vi.fn(),
      onClear,
    }
    const view = await render(<PhotoInput {...props} />)
    await userEvent.click(
      screen.getByRole('button', { name: 'Remover foto salva: Principal' }),
    )
    expect(onClear).toHaveBeenCalledTimes(1)
    view.unmount()

    await render(<PhotoInput {...props} file={null} />)
    expect(screen.queryByRole('button')).toBeNull()
    expect(document.querySelector('img')).toBeNull()
  })

  it('shows no remove button on an empty slot', async () => {
    await render(
      <PhotoInput label="Principal" onPick={vi.fn()} onClear={vi.fn()} />,
    )
    expect(screen.queryByRole('button')).toBeNull()
  })
})
