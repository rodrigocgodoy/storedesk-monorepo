import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { VariantGrid } from '@/components/catalog/variant-grid'
import { emptyRow, type VariantRow } from '@/lib/variant-grid'
import { render } from './helpers/render'

function Grid({ onChange }: { onChange: (rows: VariantRow[]) => void }) {
  const [rows, setRows] = useState<VariantRow[]>([emptyRow()])
  return (
    <VariantGrid
      rows={rows}
      onChange={next => {
        setRows(next)
        onChange(next)
      }}
      productName="Camiseta básica"
      priceCents={5990}
      costCents={2500}
      unit="UNIT"
    />
  )
}

const add = async (axis: 'cor' | 'tamanho', value: string) => {
  const label = axis === 'cor' ? 'Nova cor' : 'Novo tamanho'
  await userEvent.type(screen.getByLabelText(label), `${value}{Enter}`)
}

describe('VariantGrid', () => {
  it('builds one row per color and size with a suggested SKU', async () => {
    const onChange = vi.fn<(rows: VariantRow[]) => void>()
    await render(<Grid onChange={onChange} />)

    await add('cor', 'Preta')
    await add('tamanho', 'M')
    await add('tamanho', 'G')
    await add('cor', 'Branca')

    const rows = onChange.mock.lastCall?.[0] ?? []
    expect(rows.map(r => [r.color, r.size])).toEqual(
      expect.arrayContaining([
        ['Preta', 'M'],
        ['Preta', 'G'],
        ['Branca', 'M'],
        ['Branca', 'G'],
      ]),
    )
    expect(rows).toHaveLength(4)
  })

  it('keeps a per-variant price override in cents', async () => {
    const onChange = vi.fn<(rows: VariantRow[]) => void>()
    await render(<Grid onChange={onChange} />)
    await add('tamanho', 'GG')

    await userEvent.type(screen.getByLabelText('Preço GG'), '69,90')

    expect(onChange.mock.lastCall?.[0][0]?.priceCents).toBe(6990)
  })
})
