import { loadSnapshot, saveSnapshot } from './outbox'

/**
 * Who was working on this device, kept so the cashier can open with no
 * connection (ADR 0004). Names and ids only: the session cookie stays
 * HttpOnly and nothing here can authenticate against the API.
 */
export interface Operator {
  userId: string
  userName: string
  storeId: string
  storeName: string
  role: string
  /** When the server session ends; no offline start after it. */
  expiresAt: string
}

const OPERATOR_KEY = 'operator'
/** Signed out while the API was away: the server session still has to end. */
const SIGN_OUT_KEY = 'storedesk-pos:sign-out-pending'

export const cashSessionSnapshotKey = (storeId: string) =>
  `cash-session:${storeId}`

let remembered: Operator | null = null

/**
 * Who was last at the till in this tab. Kept when the session ends, so a sale
 * queued at that moment still carries its operator.
 */
export const lastOperator = () => remembered

export const saveOperator = (operator: Operator) => {
  remembered = operator
  return saveSnapshot(OPERATOR_KEY, operator)
}

export const clearOperator = () => saveSnapshot(OPERATOR_KEY, null)

/**
 * The operator the device may open for with no connection: signed in, session
 * not expired and a cash session open when it last worked.
 */
export async function loadOfflineOperator(
  now = Date.now(),
): Promise<Operator | null> {
  if (isSignOutPending()) return null
  const operator = await loadSnapshot<Operator | null>(OPERATOR_KEY)
  if (!operator || !(Date.parse(operator.expiresAt) > now)) return null
  const cash = await loadSnapshot(cashSessionSnapshotKey(operator.storeId))
  if (!cash) return null
  remembered = operator
  return operator
}

export const isSignOutPending = () =>
  localStorage.getItem(SIGN_OUT_KEY) !== null
export const markSignOutPending = () => localStorage.setItem(SIGN_OUT_KEY, '1')
export const clearSignOutPending = () => localStorage.removeItem(SIGN_OUT_KEY)
