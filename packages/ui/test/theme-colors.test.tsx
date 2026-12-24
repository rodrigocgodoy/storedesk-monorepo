import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../src/components/table'

// Fixed palette colors (stone-900 and friends) do not follow the theme: on the
// dark theme they gave 1.01:1 text on the Team screen. Components must use the
// theme tokens (text-foreground, text-muted-foreground, border-border...).
const FIXED_PALETTE =
  /\b(?:text|bg|border|ring|divide|fill|stroke)-(?:stone|zinc|slate|gray|neutral)-\d{2,3}\b/

const components = path.resolve(__dirname, '../src/components')

describe('theme colors', () => {
  it('no shared component hard-codes a palette color', () => {
    const offenders = readdirSync(components)
      .filter(file => file.endsWith('.tsx'))
      .filter(file =>
        FIXED_PALETTE.test(readFileSync(path.join(components, file), 'utf8')),
      )
    expect(offenders).toEqual([])
  })

  it('table text uses the theme foreground tokens', () => {
    render(
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Role</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell>owner@example.test</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    )
    expect(screen.getByText('owner@example.test').className).toContain(
      'text-foreground',
    )
    expect(screen.getByText('Role').className).toContain(
      'text-muted-foreground',
    )
  })
})
