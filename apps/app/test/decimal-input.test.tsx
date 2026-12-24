import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { MoneyInput, QuantityInput } from '@/components/decimal-input'
import { render } from './helpers/render'

function Money({ onChange }: { onChange: (value: number | null) => void }) {
  const [value, setValue] = useState<number | null>(null)
  return (
    <MoneyInput
      aria-label="preço"
      value={value}
      onValueChange={next => {
        setValue(next)
        onChange(next)
      }}
    />
  )
}

function Quantity({
  unit,
  onChange,
}: {
  unit: 'UNIT' | 'KG'
  onChange: (value: number | null) => void
}) {
  const [value, setValue] = useState<number | null>(null)
  return (
    <QuantityInput
      aria-label="quantidade"
      unit={unit}
      value={value}
      onValueChange={next => {
        setValue(next)
        onChange(next)
      }}
    />
  )
}

const plain = (text: string) => text.replace(/\u00a0/g, ' ')

describe('MoneyInput', () => {
  it('parses to integer cents and formats on blur', async () => {
    const onChange = vi.fn()
    await render(<Money onChange={onChange} />)
    const input = screen.getByLabelText<HTMLInputElement>('preço')

    await userEvent.type(input, '1234,56')
    expect(onChange).toHaveBeenLastCalledWith(123456)
    await userEvent.tab()
    expect(plain(input.value)).toBe('R$ 1.234,56')
  })

  it('does not drift on values that floats get wrong', async () => {
    const onChange = vi.fn()
    await render(<Money onChange={onChange} />)
    await userEvent.type(screen.getByLabelText('preço'), '1,15')
    expect(onChange).toHaveBeenLastCalledWith(115)
  })

  it('refuses letters and a third decimal', async () => {
    const onChange = vi.fn()
    await render(<Money onChange={onChange} />)
    const input = screen.getByLabelText<HTMLInputElement>('preço')
    await userEvent.type(input, '9a,999')
    expect(input.value).toBe('9,99')
    expect(onChange).toHaveBeenLastCalledWith(999)
  })

  it('is null again when cleared', async () => {
    const onChange = vi.fn()
    await render(<Money onChange={onChange} />)
    const input = screen.getByLabelText('preço')
    await userEvent.type(input, '5')
    await userEvent.clear(input)
    expect(onChange).toHaveBeenLastCalledWith(null)
  })
})

describe('QuantityInput', () => {
  it('parses weight to thousandths', async () => {
    const onChange = vi.fn()
    await render(<Quantity unit="KG" onChange={onChange} />)
    await userEvent.type(screen.getByLabelText('quantidade'), '1,235')
    expect(onChange).toHaveBeenLastCalledWith(1235)
  })

  it('accepts only whole pieces', async () => {
    const onChange = vi.fn()
    await render(<Quantity unit="UNIT" onChange={onChange} />)
    const input = screen.getByLabelText<HTMLInputElement>('quantidade')
    await userEvent.type(input, '2,5')
    expect(input.value).toBe('25')
    expect(onChange).toHaveBeenLastCalledWith(25000)
  })
})
