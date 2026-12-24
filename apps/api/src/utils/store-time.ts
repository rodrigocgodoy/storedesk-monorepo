import { Prisma, prisma } from '@repo/database'

/**
 * "Today", "this month" and "per hour" are those of the store, not of the
 * server (ADR 0007, ADR 0012). Calendar days travel as `YYYY-MM-DD` strings.
 */

export const DEFAULT_TIMEZONE = 'America/Sao_Paulo'

const DAY_MS = 86_400_000

export async function storeTimezone(organizationId: string): Promise<string> {
  const settings = await prisma.storeSettings.findUnique({
    where: { organizationId },
    select: { timezone: true },
  })
  return settings?.timezone ?? DEFAULT_TIMEZONE
}

/** The calendar day of an instant in a timezone. */
export function localDate(instant: Date, timezone: string): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instant)
}

export function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS)
    .toISOString()
    .slice(0, 10)
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS)
}

/** First and last day of a `YYYY-MM` month. */
export function monthRange(month: string): { from: string; to: string } {
  const [year, number] = month.split('-').map(Number) as [number, number]
  const last = new Date(Date.UTC(year, number, 0)).getUTCDate()
  return {
    from: `${month}-01`,
    to: `${month}-${String(last).padStart(2, '0')}`,
  }
}

/** A `DATE` column value for a calendar day. */
export const dateValue = (day: string) => new Date(`${day}T00:00:00Z`)

/** A `DATE` column value back to its calendar day. */
export const dayOf = (value: Date) => value.toISOString().slice(0, 10)

/** UTC instant (as stored in `timestamp` columns) at which a local day starts. */
export const startOfDaySql = (day: string, timezone: string) =>
  Prisma.sql`((${day}::date::timestamp AT TIME ZONE ${timezone}) AT TIME ZONE 'UTC')`

/** A stored UTC `timestamp` column seen as store-local wall time. */
export const localTimeSql = (column: Prisma.Sql, timezone: string) =>
  Prisma.sql`((${column} AT TIME ZONE 'UTC') AT TIME ZONE ${timezone})`
