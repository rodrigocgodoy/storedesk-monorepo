import { NoWrap } from '@repo/ui/components/money'
import { useTranslation } from 'react-i18next'
import { Panel } from '@/components/page'

export interface AiChartData {
  type: 'bar' | 'line' | 'pie'
  xField: string
  yField: string
  data: Record<string, string | number>[]
}

const COLORS = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
]

/**
 * Draws the chart the server built. The points come from a store tool result,
 * never from text the model typed, so the screen draws them exactly as sent
 * and adds a plain list for screen readers. Rows that do not carry a number in
 * `yField` are dropped: nothing is guessed.
 */
export function AiChart({ chart }: { chart: AiChartData }) {
  const { t, i18n } = useTranslation('assistant')
  const rows = chart.data
    .map(row => ({
      label: String(row[chart.xField] ?? ''),
      value: Number(row[chart.yField]),
    }))
    .filter(row => Number.isFinite(row.value) && row.label !== '')
  if (rows.length === 0) return null

  const format = (value: number) =>
    new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 2 }).format(
      value,
    )
  const max = Math.max(...rows.map(row => row.value), 1)
  const total = rows.reduce((sum, row) => sum + Math.max(row.value, 0), 0)

  return (
    <Panel
      data-testid="ai-chart"
      className="flex flex-col gap-3 bg-background p-4"
    >
      <p className="text-muted-foreground text-xs">
        {t('chart.caption', { x: chart.xField, y: chart.yField })}
      </p>
      {chart.type === 'bar' && (
        <ul aria-hidden className="flex h-40 items-stretch gap-1.5">
          {rows.map(row => (
            <li
              key={row.label}
              title={`${row.label}: ${format(row.value)}`}
              className="flex min-w-0 flex-1 flex-col items-center gap-1.5"
            >
              <span className="flex w-full flex-1 items-end">
                <span
                  className="w-full rounded-t-sm bg-primary"
                  style={{ height: `${(Math.max(row.value, 0) / max) * 100}%` }}
                />
              </span>
              <span className="w-full truncate text-center text-2xs text-muted-foreground">
                {row.label}
              </span>
            </li>
          ))}
        </ul>
      )}
      {chart.type === 'line' && (
        <Line
          rows={rows}
          max={max}
          title={t('chart.caption', { x: chart.xField, y: chart.yField })}
        />
      )}
      {chart.type === 'pie' && <Pie rows={rows} total={total} />}
      <table className="sr-only">
        <thead>
          <tr>
            <th scope="col">{chart.xField}</th>
            <th scope="col">{chart.yField}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(row => (
            <tr key={row.label}>
              <th scope="row">{row.label}</th>
              <td>{format(row.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {rows.map((row, index) => (
          <li key={row.label} className="flex items-center gap-1.5">
            {chart.type === 'pie' && (
              <span
                aria-hidden
                className="size-2 rounded-full"
                style={{ background: COLORS[index % COLORS.length] }}
              />
            )}
            <span className="text-muted-foreground">{row.label}</span>
            <NoWrap>{format(row.value)}</NoWrap>
          </li>
        ))}
      </ul>
    </Panel>
  )
}

function Line({
  rows,
  max,
  title,
}: {
  rows: { label: string; value: number }[]
  max: number
  title: string
}) {
  const width = 300
  const height = 120
  const step = rows.length > 1 ? width / (rows.length - 1) : 0
  const points = rows.map((row, index) => ({
    x: rows.length > 1 ? index * step : width / 2,
    y: height - (Math.max(row.value, 0) / max) * (height - 8) - 4,
    label: row.label,
  }))
  return (
    <svg
      aria-hidden
      viewBox={`0 0 ${width} ${height}`}
      className="h-40 w-full overflow-visible"
      preserveAspectRatio="none"
    >
      <title>{title}</title>
      <polyline
        points={points.map(p => `${p.x},${p.y}`).join(' ')}
        fill="none"
        stroke="var(--chart-1)"
        strokeWidth="2"
        vectorEffect="non-scaling-stroke"
      />
      {points.map(p => (
        <circle key={p.label} cx={p.x} cy={p.y} r="3" fill="var(--chart-1)">
          <title>{p.label}</title>
        </circle>
      ))}
    </svg>
  )
}

function Pie({
  rows,
  total,
}: {
  rows: { label: string; value: number }[]
  total: number
}) {
  if (total <= 0) return null
  let start = 0
  const slices = rows.map((row, index) => {
    const from = start
    start += (Math.max(row.value, 0) / total) * 100
    return `${COLORS[index % COLORS.length]} ${from}% ${start}%`
  })
  return (
    <span
      aria-hidden
      className="mx-auto block size-36 rounded-full"
      style={{ background: `conic-gradient(${slices.join(', ')})` }}
    />
  )
}
