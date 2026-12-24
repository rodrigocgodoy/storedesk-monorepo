import { useTranslation } from 'react-i18next'

/** "2026-12-24" as the start or end of that day in the browser's timezone. */
export function dayBound(day: string | undefined, time: string) {
  return day ? new Date(`${day}T${time}`).toISOString() : undefined
}

/** Dates and times written in the language the screen is in. */
export function useDateFormat() {
  const { i18n } = useTranslation()
  const locale = i18n.resolvedLanguage

  return {
    dateTime: (iso: string) =>
      new Date(iso).toLocaleString(locale, {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      }),
    /** A calendar day ("2026-12-24"), never shifted by a timezone. */
    day: (day: string, options?: Intl.DateTimeFormatOptions) =>
      new Date(`${day.slice(0, 10)}T12:00:00`).toLocaleDateString(
        locale,
        options ?? { day: '2-digit', month: 'short' },
      ),
    time: (date: Date) =>
      date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }),
  }
}
