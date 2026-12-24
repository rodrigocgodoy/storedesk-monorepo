import { z } from 'zod'

/**
 * The one validator for a calendar day (`YYYY-MM-DD`) that the API receives.
 * It accepts only days that exist: `2027-02-30` or `2027-04-31` are refused
 * instead of rolling over to the next month, and `02-29` needs a leap year.
 * The message is an i18n key, translated by the error handler.
 */
export const DAY_INVALID_KEY = 'validation:invalidDay'

export const calendarDaySchema = z.iso.date({ error: DAY_INVALID_KEY })
