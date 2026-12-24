import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { CentsInput } from '@/components/shared/cents-input'
import { render } from './helpers/render'

function Field({ start = null }: { start?: number | null }) {
  const [value, setValue] = useState<number | null>(start)
  return (
    <>
      <CentsInput aria-label="Valor" value={value} onValueChange={setValue} />
      <output>{value === null ? 'vazio' : value}</output>
    </>
  )
}

describe('CentsInput', () => {
  it('fills from the right, like the payment keypad', async () => {
    await render(<Field />)
    const field = screen.getByLabelText('Valor')
    await userEvent.type(field, '150')
    expect(field).toHaveValue('1,50')
    expect(screen.getByRole('status')).toHaveTextContent('150')
  })

  it('takes a typed decimal as written and drops one digit on backspace', async () => {
    await render(<Field />)
    const field = screen.getByLabelText('Valor')
    await userEvent.type(field, '150,50')
    expect(field).toHaveValue('150,50')
    await userEvent.type(field, '{Backspace}')
    expect(field).toHaveValue('15,05')
  })

  it('reads a pasted amount as written', async () => {
    await render(<Field />)
    const field = screen.getByLabelText('Valor')
    await userEvent.click(field)
    await userEvent.paste('1.234,5')
    expect(field).toHaveValue('1.234,50')
  })

  it('is empty again when every digit is erased', async () => {
    await render(<Field start={0} />)
    const field = screen.getByLabelText('Valor')
    expect(field).toHaveValue('0,00')
    await userEvent.clear(field)
    expect(field).toHaveValue('')
    expect(screen.getByRole('status')).toHaveTextContent('vazio')
  })
})
