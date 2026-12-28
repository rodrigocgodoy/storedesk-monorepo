import { prisma } from './client.js'

/**
 * The plans of the app, as data. `prisma/seed.ts` seeds them for a normal
 * install; the public demo seeds them on its first boot and on every daily
 * reset (the reset truncates every table, `plans` included). Without them the
 * free plan is missing and every AI quota reads as 0.
 *
 * `externalProductId` stays null here: fill it with the id of the product made
 * in the AbacatePay store (`prod_...`) to turn on native recurring billing.
 */
/**
 * AI quotas per store and month. Every plan declares all of them: a missing AI
 * metric blocks the feature (it never means "unlimited"). `aiSpendMicroUsd` is
 * the hard ceiling in millionths of a US dollar (2,000,000 = US$ 2).
 */
export const aiFeatures = {
  aiChat: 300,
  aiExtraction: 150,
  aiSummary: 60,
  aiRestock: 30,
  aiSpendMicroUsd: 2_000_000,
}

export const plans = [
  {
    slug: 'starter',
    name: 'Starter',
    description: 'Plano gratuito para começar.',
    priceCents: 0,
    interval: 'MONTHLY',
    trialDays: 0,
    externalProductId: null,
    features: { seats: 1, projects: 1, apiCalls: 1_000, ...aiFeatures },
    sortOrder: 0,
  },
  {
    slug: 'pro-monthly',
    name: 'Pro (mensal)',
    description: 'Recursos completos, cobrança mensal.',
    priceCents: 4990,
    interval: 'MONTHLY',
    trialDays: 7,
    externalProductId: null,
    features: { seats: 5, projects: 20, apiCalls: 100_000, ...aiFeatures },
    sortOrder: 1,
  },
  {
    slug: 'pro-annual',
    name: 'Pro (anual)',
    description: 'Recursos completos, cobrança anual (2 meses grátis).',
    priceCents: 49900,
    interval: 'ANNUALLY',
    trialDays: 7,
    externalProductId: null,
    features: { seats: 5, projects: 20, apiCalls: 100_000, ...aiFeatures },
    sortOrder: 2,
  },
]

/** Idempotent: upsert by `slug`. Returns how many plans exist after it. */
export async function seedPlans(): Promise<number> {
  for (const plan of plans) {
    await prisma.plans.upsert({
      where: { slug: plan.slug },
      create: plan,
      update: {
        name: plan.name,
        description: plan.description,
        priceCents: plan.priceCents,
        interval: plan.interval,
        trialDays: plan.trialDays,
        features: plan.features,
        sortOrder: plan.sortOrder,
      },
    })
  }
  return plans.length
}
