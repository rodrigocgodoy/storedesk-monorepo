import { createAccessControl } from 'better-auth/plugins/access'
import { memberAc, ownerAc } from 'better-auth/plugins/organization/access'

/**
 * Access Control (RBAC) of the Better Auth organization plugin (ADR 0005).
 *
 * Shared between server (`better-auth/configs.ts`) and client (`auth-client.ts`);
 * both sides must see identical definitions.
 *
 * Roles of a store: owner > manager > cashier. A new member defaults to cashier.
 * Domain resources use the same action vocabulary as the plugin defaults.
 */
export const statement = {
  organization: ['update', 'delete'],
  member: ['create', 'update', 'delete'],
  invitation: ['create', 'cancel'],
  team: ['create', 'update', 'delete'],
  ac: ['create', 'read', 'update', 'delete'],
  catalog: ['create', 'read', 'update', 'delete'],
  supplier: ['create', 'read', 'update', 'delete'],
  stock: ['read', 'history', 'adjust'],
  stockCost: ['read'],
  sale: ['create', 'read', 'cancel', 'review'],
  cashSession: ['open', 'review'],
  register: ['read', 'manage'],
  approvalPin: ['manage'],
  audit: ['read'],
  // Back-office money: accounts payable/receivable, cash flow, profit and loss.
  finance: ['read', 'manage'],
  report: ['read'],
  // AI assistant (ask, read invoices, summaries): owner and manager only.
  ai: ['use'],
  cardFee: ['manage'],
} as const

export const ac = createAccessControl(statement)

/** Cashier: reads the catalog (no cost) and stock quantities only. */
export const cashier = ac.newRole({
  ...memberAc.statements,
  catalog: ['read'],
  stock: ['read'],
  // Sells and works its own cash session; cancelling needs a manager PIN.
  sale: ['create', 'read'],
  cashSession: ['open'],
  register: ['read'],
})

/**
 * Manager: runs the store day to day (catalog, suppliers, stock).
 * No team, invitations, store settings or API keys: those are owner only (ADR 0005).
 */
export const manager = ac.newRole({
  ...memberAc.statements,
  catalog: ['create', 'read', 'update', 'delete'],
  supplier: ['create', 'read', 'update', 'delete'],
  stock: ['read', 'history', 'adjust'],
  stockCost: ['read'],
  sale: ['create', 'read', 'cancel', 'review'],
  cashSession: ['open', 'review'],
  register: ['read'],
  approvalPin: ['manage'],
  finance: ['read', 'manage'],
  report: ['read'],
  ai: ['use'],
})

/** Owner: everything. */
export const owner = ac.newRole({
  ...ownerAc.statements,
  catalog: ['create', 'read', 'update', 'delete'],
  supplier: ['create', 'read', 'update', 'delete'],
  stock: ['read', 'history', 'adjust'],
  stockCost: ['read'],
  sale: ['create', 'read', 'cancel', 'review'],
  cashSession: ['open', 'review'],
  register: ['read', 'manage'],
  approvalPin: ['manage'],
  finance: ['read', 'manage'],
  report: ['read'],
  ai: ['use'],
  cardFee: ['manage'],
  // The trail names who did what: the owner reads it, nobody else.
  audit: ['read'],
})

export const roles = { owner, manager, cashier }

export type StoreRole = keyof typeof roles
