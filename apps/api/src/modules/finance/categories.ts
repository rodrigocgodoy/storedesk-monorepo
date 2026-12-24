import { prisma } from '@repo/database'

/**
 * Categories every store starts with. `systemKey` is stable (the front-end and
 * the reports rely on it); the name is only the initial label and may be
 * renamed by the store.
 */
export const DEFAULT_CATEGORIES = [
  { systemKey: 'sales', kind: 'INCOME', name: 'Vendas' },
  { systemKey: 'other_income', kind: 'INCOME', name: 'Outras receitas' },
  { systemKey: 'suppliers', kind: 'EXPENSE', name: 'Fornecedores' },
  { systemKey: 'rent', kind: 'EXPENSE', name: 'Aluguel' },
  { systemKey: 'payroll', kind: 'EXPENSE', name: 'Salários' },
  { systemKey: 'utilities', kind: 'EXPENSE', name: 'Água, luz e internet' },
  { systemKey: 'taxes', kind: 'EXPENSE', name: 'Impostos e taxas' },
  { systemKey: 'marketing', kind: 'EXPENSE', name: 'Marketing' },
  { systemKey: 'other_expense', kind: 'EXPENSE', name: 'Outras despesas' },
] as const

/** Idempotent and safe to run in parallel: existing rows are skipped. */
export async function ensureDefaultCategories(organizationId: string) {
  await prisma.financialCategories.createMany({
    data: DEFAULT_CATEGORIES.map(c => ({ organizationId, ...c })),
    skipDuplicates: true,
  })
}
