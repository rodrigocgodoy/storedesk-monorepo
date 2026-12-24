/**
 * Slug of the demo store. The demo seed creates it, the demo users and the demo
 * sales look it up by it, and the AI demo resolves the store from it: the id
 * changes at every daily reset (the tables are truncated), the slug does not.
 *
 * The catalog seed lives in `@repo/database` and cannot import from the API, so
 * it repeats this value (`packages/database/src/seed-demo.ts`).
 */
export const DEMO_STORE_SLUG = 'trama-moda'
