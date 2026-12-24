/** Where "Abrir o caixa" points. The POS is a separate app (apps/pos). */
export const POS_URL = process.env.VITE_POS_URL || 'http://localhost:5182'

/**
 * Screens inherited from the starter (billing, plans, premium) are outside the
 * Storedesk demo. They stay in the code and open again with this flag.
 */
export const INHERITED_PAGES = process.env.VITE_INHERITED_PAGES === 'true'
