import { z } from 'zod'

/**
 * Every schema here is a strict object: an extra field is rejected. No tool
 * input has an organization, store or user id: the server decides the scope.
 */

const date = z.iso.date()
const period = { from: date, to: date }
const limit = z.number().int().min(1).max(20)

export const salesSummaryInput = z.strictObject({
  ...period,
  groupBy: z.enum([
    'none',
    'day',
    'week',
    'month',
    'weekday',
    'hour',
    'payment_method',
  ]),
})
export const rankProductsInput = z.strictObject({
  ...period,
  by: z.enum(['quantity', 'revenue', 'profit']),
  order: z.enum(['desc', 'asc']),
  level: z.enum(['product', 'variant', 'category']),
  categoryName: z.string().max(80).nullable(),
  limit,
})
export const findProductsInput = z.strictObject({
  query: z.string().min(1).max(80),
  limit,
})
export const stockStatusInput = z.strictObject({
  filter: z.enum(['all', 'below_minimum', 'out_of_stock', 'no_sales']),
  noSalesDays: z.number().int().min(1).max(90).nullable(),
  productId: z.uuid().nullable(),
  limit,
})
export const restockInput = z.strictObject({
  targetDays: z.number().int().min(7).max(90),
  limit,
})
export const cashSessionsInput = z.strictObject({
  ...period,
  onlyWithDifference: z.boolean(),
})
export const financialsInput = z.strictObject({
  ...period,
  view: z.enum(['payables', 'receivables', 'cash_flow', 'monthly_result']),
})

export const TOOL_INPUTS = {
  get_sales_summary: salesSummaryInput,
  rank_products: rankProductsInput,
  find_products: findProductsInput,
  get_stock_status: stockStatusInput,
  get_restock_suggestions: restockInput,
  get_cash_sessions: cashSessionsInput,
  get_financials: financialsInput,
} as const

export type ToolName = keyof typeof TOOL_INPUTS

export const TOOL_DESCRIPTIONS: Record<ToolName, string> = {
  get_sales_summary:
    'Revenue, sales count, items sold, average ticket, discount and profit for a date range, optionally grouped by day, week, month, weekday, hour or payment method.',
  rank_products:
    'Rank products, variants or categories by quantity, revenue or profit in a date range.',
  find_products:
    'Find products by name, SKU or barcode. Returns variants with price, cost and current stock.',
  get_stock_status:
    'Current stock per variant: below minimum, out of stock, or without sales in N days.',
  get_restock_suggestions:
    'Variants that need restocking, with average daily sales, coverage in days and the suggested quantity (computed by the server).',
  get_cash_sessions:
    'Cash register sessions in a date range with expected, counted and difference. Never includes operator names.',
  get_financials:
    'Payables, receivables, cash flow or monthly result for a date range.',
}

/** Final answer of "Ask your store". */
export const chatAnswerSchema = z.strictObject({
  status: z.enum([
    'answered',
    'no_data',
    'out_of_scope',
    'needs_clarification',
  ]),
  answer: z.string(),
  chart: z
    .strictObject({
      type: z.enum(['bar', 'line', 'pie']),
      toolCallId: z.string(),
      xField: z.string(),
      yField: z.string(),
    })
    .nullable(),
})
export type ChatAnswer = z.infer<typeof chatAnswerSchema>

const field = z.strictObject({
  value: z.string().nullable(),
  confidence: z.enum(['high', 'low']),
})

/** Photo / invoice reading. Text exactly as printed; the CODE converts it. */
export const extractionSchema = z.strictObject({
  documentType: z.enum([
    'product_photo',
    'label',
    'supplier_invoice',
    'unrecognized',
  ]),
  supplierName: z.string().nullable(),
  invoiceNumber: z.string().nullable(),
  invoiceTotalText: z.string().nullable(),
  items: z.array(
    z.strictObject({
      name: field,
      barcode: field,
      size: field,
      color: field,
      unit: z.enum(['un', 'kg']).nullable(),
      quantityText: z.string().nullable(),
      unitCostText: z.string().nullable(),
      salePriceText: z.string().nullable(),
    }),
  ),
  warnings: z.array(z.string()),
})
export type Extraction = z.infer<typeof extractionSchema>

export const closingSummarySchema = z.strictObject({
  headline: z.string(),
  highlights: z.array(z.string()),
  anomalies: z.array(z.string()),
  runningOut: z.array(z.string()),
})
export type ClosingSummary = z.infer<typeof closingSummarySchema>

/** The model has NO quantity field: quantities come from the code. */
export const restockPlanSchema = z.strictObject({
  summary: z.string(),
  groups: z.array(
    z.strictObject({
      supplierRef: z.string().nullable(),
      items: z.array(
        z.strictObject({
          variantRef: z.string(),
          urgency: z.enum(['now', 'soon', 'watch']),
          reason: z.string(),
        }),
      ),
    }),
  ),
})
export type RestockPlan = z.infer<typeof restockPlanSchema>

export const jsonSchemaOf = (schema: z.ZodType): Record<string, unknown> =>
  z.toJSONSchema(schema) as Record<string, unknown>

/** What the model sees for each tool. */
export const toolDefs = () =>
  (Object.keys(TOOL_INPUTS) as ToolName[]).map(name => ({
    name,
    description: TOOL_DESCRIPTIONS[name],
    inputSchema: jsonSchemaOf(TOOL_INPUTS[name]),
  }))
