import { apiProblem } from './api-error'

/** Translation key for the 409 codes of the stock endpoints. */
export function stockErrorKey(error: unknown) {
  switch (apiProblem(error).code) {
    case 'stock_insufficient':
      return 'stock.errors.insufficient' as const
    case 'stock_balance_out_of_range':
      return 'stock.errors.outOfRange' as const
    case 'stock_count_unchanged':
      return 'stock.errors.countUnchanged' as const
    default:
      return null
  }
}
