import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { prisma } from './client.js'
import { attachSeedImages, s3ConfigFromEnv } from './seed-images.js'

/**
 * Demo store "Trama Moda" (clothing and accessories) for development and demos.
 * Idempotent: running it again changes nothing (every row is found by its
 * natural key first). NEVER runs as part of the production seed.
 * Compiled with the package so the production image can run it (the demo reset).
 *
 *   pnpm db:seed:demo
 *   SEED_OWNER_EMAIL=me@example.com pnpm db:seed:demo   # also makes that existing user the owner
 *
 * Product photos come from `seed-assets/products/` (see its SOURCES.md) and are
 * uploaded when S3/MinIO is configured (`S3_*` in .env); otherwise they are
 * skipped with one log line.
 *
 * Opening stock is written straight to the ledger tables here because a seed
 * runs outside the API; at runtime only `modules/stock/ledger.ts` does that.
 */

const SLUG = 'trama-moda'

const suppliers = [
  {
    name: 'Malhas Sul',
    document: '12345678000190',
    phone: '+55 47 3333-1000',
    contactName: 'Paula Nunes',
    whatsapp: '5547900000101',
    leadTimeDays: 12,
  },
  {
    name: 'Jeans & Cia',
    document: '23456789000101',
    phone: '+55 19 3333-2000',
    contactName: 'Rafael Lima',
    whatsapp: '5519900000202',
    leadTimeDays: 20,
  },
  {
    name: 'Acessórios Brasil',
    document: '34567890000112',
    phone: '+55 11 3333-3000',
    contactName: 'Beatriz Rocha',
    whatsapp: '5511900000303',
    leadTimeDays: 25,
  },
  {
    name: 'Calçados Vale',
    document: '45678901000123',
    phone: '+55 51 3333-4000',
    contactName: 'Diego Alves',
    whatsapp: '5551900000404',
    leadTimeDays: 30,
  },
]

type Product = {
  code: string
  name: string
  category: string
  supplier: string
  priceCents: number
  costCents: number
  sizes?: string[]
  colors?: string[]
  unit?: 'UNIT' | 'KG'
}

const TOP = ['P', 'M', 'G']
const PANTS = ['38', '40', '42']
const SHOES = ['35', '37', '39']

const products: Product[] = [
  // Camisetas
  {
    code: 'CAM-BAS',
    name: 'Camiseta Básica',
    category: 'Camisetas',
    supplier: 'Malhas Sul',
    priceCents: 4990,
    costCents: 1800,
    sizes: TOP,
    colors: ['Branca', 'Preta'],
  },
  {
    code: 'CAM-OVR',
    name: 'Camiseta Oversized',
    category: 'Camisetas',
    supplier: 'Malhas Sul',
    priceCents: 7990,
    costCents: 3000,
    sizes: TOP,
    colors: ['Off-white', 'Preta'],
  },
  {
    code: 'CAM-REG',
    name: 'Camiseta Regata',
    category: 'Camisetas',
    supplier: 'Malhas Sul',
    priceCents: 3990,
    costCents: 1400,
    sizes: TOP,
    colors: ['Branca', 'Azul'],
  },
  {
    code: 'CAM-POL',
    name: 'Camiseta Polo',
    category: 'Camisetas',
    supplier: 'Malhas Sul',
    priceCents: 8990,
    costCents: 3600,
    sizes: TOP,
    colors: ['Marinho', 'Verde'],
  },
  {
    code: 'CAM-EST',
    name: 'Camiseta Estampada',
    category: 'Camisetas',
    supplier: 'Malhas Sul',
    priceCents: 6990,
    costCents: 2500,
    sizes: TOP,
    colors: ['Branca', 'Rosa'],
  },
  {
    code: 'CAM-BBY',
    name: 'Baby Look',
    category: 'Camisetas',
    supplier: 'Malhas Sul',
    priceCents: 4490,
    costCents: 1600,
    sizes: TOP,
    colors: ['Rosa', 'Preta'],
  },
  // Blusas
  {
    code: 'BLU-CRO',
    name: 'Blusa Cropped',
    category: 'Blusas',
    supplier: 'Malhas Sul',
    priceCents: 5990,
    costCents: 2100,
    sizes: TOP,
    colors: ['Preta', 'Vermelha'],
  },
  {
    code: 'BLU-MLG',
    name: 'Blusa Manga Longa',
    category: 'Blusas',
    supplier: 'Malhas Sul',
    priceCents: 7490,
    costCents: 2800,
    sizes: TOP,
    colors: ['Cinza', 'Preta'],
  },
  {
    code: 'BLU-CAN',
    name: 'Blusa Canelada',
    category: 'Blusas',
    supplier: 'Malhas Sul',
    priceCents: 6490,
    costCents: 2300,
    sizes: TOP,
    colors: ['Bege', 'Preta'],
  },
  {
    code: 'CAM-SOC',
    name: 'Camisa Social Feminina',
    category: 'Blusas',
    supplier: 'Jeans & Cia',
    priceCents: 12990,
    costCents: 5200,
    sizes: TOP,
    colors: ['Branca', 'Azul'],
  },
  {
    code: 'CAM-LIN',
    name: 'Camisa de Linho',
    category: 'Blusas',
    supplier: 'Jeans & Cia',
    priceCents: 14990,
    costCents: 6200,
    sizes: TOP,
    colors: ['Cru', 'Verde'],
  },
  // Calças e bermudas
  {
    code: 'CAL-SKI',
    name: 'Calça Jeans Skinny',
    category: 'Calças',
    supplier: 'Jeans & Cia',
    priceCents: 15990,
    costCents: 6400,
    sizes: PANTS,
    colors: ['Azul', 'Preta'],
  },
  {
    code: 'CAL-RET',
    name: 'Calça Jeans Reta',
    category: 'Calças',
    supplier: 'Jeans & Cia',
    priceCents: 16990,
    costCents: 6800,
    sizes: PANTS,
    colors: ['Azul', 'Clara'],
  },
  {
    code: 'CAL-ALF',
    name: 'Calça de Alfaiataria',
    category: 'Calças',
    supplier: 'Jeans & Cia',
    priceCents: 18990,
    costCents: 7600,
    sizes: PANTS,
    colors: ['Preta', 'Caramelo'],
  },
  {
    code: 'CAL-LEG',
    name: 'Calça Legging',
    category: 'Calças',
    supplier: 'Malhas Sul',
    priceCents: 5990,
    costCents: 2000,
    sizes: TOP,
    colors: ['Preta', 'Cinza'],
  },
  {
    code: 'SHO-JNS',
    name: 'Short Jeans',
    category: 'Calças',
    supplier: 'Jeans & Cia',
    priceCents: 10990,
    costCents: 4300,
    sizes: PANTS,
    colors: ['Azul', 'Clara'],
  },
  {
    code: 'BER-SAR',
    name: 'Bermuda de Sarja',
    category: 'Calças',
    supplier: 'Jeans & Cia',
    priceCents: 11990,
    costCents: 4700,
    sizes: PANTS,
    colors: ['Bege', 'Verde'],
  },
  // Vestidos
  {
    code: 'VES-MID',
    name: 'Vestido Midi',
    category: 'Vestidos',
    supplier: 'Malhas Sul',
    priceCents: 17990,
    costCents: 7000,
    sizes: TOP,
    colors: ['Preto', 'Vinho'],
  },
  {
    code: 'VES-FLO',
    name: 'Vestido Curto Floral',
    category: 'Vestidos',
    supplier: 'Malhas Sul',
    priceCents: 13990,
    costCents: 5400,
    sizes: TOP,
    colors: ['Floral', 'Azul'],
  },
  {
    code: 'VES-LON',
    name: 'Vestido Longo',
    category: 'Vestidos',
    supplier: 'Malhas Sul',
    priceCents: 21990,
    costCents: 8800,
    sizes: TOP,
    colors: ['Verde', 'Preto'],
  },
  {
    code: 'VES-TUB',
    name: 'Vestido Tubinho',
    category: 'Vestidos',
    supplier: 'Malhas Sul',
    priceCents: 15990,
    costCents: 6200,
    sizes: TOP,
    colors: ['Preto', 'Vermelho'],
  },
  {
    code: 'MAC-LON',
    name: 'Macacão Longo',
    category: 'Vestidos',
    supplier: 'Jeans & Cia',
    priceCents: 19990,
    costCents: 8000,
    sizes: TOP,
    colors: ['Preto', 'Caramelo'],
  },
  // Moletons e casacos
  {
    code: 'MOL-CAN',
    name: 'Moletom Canguru',
    category: 'Casacos',
    supplier: 'Malhas Sul',
    priceCents: 14990,
    costCents: 5800,
    sizes: TOP,
    colors: ['Cinza', 'Preto'],
  },
  {
    code: 'MOL-ZIP',
    name: 'Moletom com Zíper',
    category: 'Casacos',
    supplier: 'Malhas Sul',
    priceCents: 15990,
    costCents: 6300,
    sizes: TOP,
    colors: ['Cinza', 'Marinho'],
  },
  {
    code: 'JAQ-JNS',
    name: 'Jaqueta Jeans',
    category: 'Casacos',
    supplier: 'Jeans & Cia',
    priceCents: 23990,
    costCents: 9600,
    sizes: TOP,
    colors: ['Azul', 'Preta'],
  },
  {
    code: 'CAS-TRI',
    name: 'Casaco de Tricô',
    category: 'Casacos',
    supplier: 'Malhas Sul',
    priceCents: 19990,
    costCents: 7900,
    sizes: TOP,
    colors: ['Bege', 'Vinho'],
  },
  {
    code: 'COL-MAT',
    name: 'Colete Matelassê',
    category: 'Casacos',
    supplier: 'Malhas Sul',
    priceCents: 16990,
    costCents: 6700,
    sizes: TOP,
    colors: ['Preto', 'Verde'],
  },
  // Acessórios (variante única ou só cor)
  {
    code: 'ACE-CIN',
    name: 'Cinto de Couro',
    category: 'Acessórios',
    supplier: 'Acessórios Brasil',
    priceCents: 7990,
    costCents: 2800,
    colors: ['Preto', 'Marrom'],
  },
  {
    code: 'ACE-BON',
    name: 'Boné',
    category: 'Acessórios',
    supplier: 'Acessórios Brasil',
    priceCents: 5990,
    costCents: 2000,
    colors: ['Preto', 'Bege'],
  },
  {
    code: 'ACE-BOL',
    name: 'Bolsa Tiracolo',
    category: 'Acessórios',
    supplier: 'Acessórios Brasil',
    priceCents: 12990,
    costCents: 4900,
    colors: ['Preta', 'Caramelo'],
  },
  {
    code: 'ACE-CAR',
    name: 'Carteira',
    category: 'Acessórios',
    supplier: 'Acessórios Brasil',
    priceCents: 6990,
    costCents: 2400,
    colors: ['Preta', 'Vinho'],
  },
  {
    code: 'ACE-LEN',
    name: 'Lenço de Seda',
    category: 'Acessórios',
    supplier: 'Acessórios Brasil',
    priceCents: 4990,
    costCents: 1600,
  },
  {
    code: 'ACE-MEI',
    name: 'Meia Cano Médio',
    category: 'Acessórios',
    supplier: 'Malhas Sul',
    priceCents: 1990,
    costCents: 600,
    colors: ['Branca', 'Preta'],
  },
  {
    code: 'ACE-BRI',
    name: 'Brinco Argola',
    category: 'Acessórios',
    supplier: 'Acessórios Brasil',
    priceCents: 3990,
    costCents: 1100,
  },
  {
    code: 'ACE-COL',
    name: 'Colar Dourado',
    category: 'Acessórios',
    supplier: 'Acessórios Brasil',
    priceCents: 5490,
    costCents: 1700,
  },
  {
    code: 'ACE-OCU',
    name: 'Óculos de Sol',
    category: 'Acessórios',
    supplier: 'Acessórios Brasil',
    priceCents: 8990,
    costCents: 3000,
    colors: ['Preto', 'Tartaruga'],
  },
  {
    code: 'ACE-CHA',
    name: 'Chapéu de Palha',
    category: 'Acessórios',
    supplier: 'Acessórios Brasil',
    priceCents: 7490,
    costCents: 2500,
  },
  // Saias
  {
    code: 'SAI-MID',
    name: 'Saia Midi',
    category: 'Saias',
    supplier: 'Malhas Sul',
    priceCents: 11990,
    costCents: 4600,
    sizes: TOP,
    colors: ['Vinho', 'Preta'],
  },
  // Calçados
  {
    code: 'CAL-SAN',
    name: 'Sandália Rasteira',
    category: 'Calçados',
    supplier: 'Calçados Vale',
    priceCents: 8990,
    costCents: 3300,
    sizes: SHOES,
    colors: ['Nude', 'Preta'],
  },
  {
    code: 'CAL-TEN',
    name: 'Tênis Casual',
    category: 'Calçados',
    supplier: 'Calçados Vale',
    priceCents: 19990,
    costCents: 8200,
    sizes: SHOES,
    colors: ['Branco', 'Preto'],
  },
  // Vendido a peso (demo de venda por kg)
  {
    code: 'GRA-RET',
    name: 'Retalho de Tecido (kg)',
    category: 'Granel',
    supplier: 'Malhas Sul',
    priceCents: 3990,
    costCents: 1500,
    unit: 'KG',
  },
]

/** EAN-13 with a valid check digit; "789" is the Brazilian prefix. */
function ean13(serial: number): string {
  const base = `789${String(serial).padStart(9, '0')}`
  const sum = Array.from(base).reduce(
    (acc, digit, i) => acc + Number(digit) * (i % 2 === 0 ? 1 : 3),
    0,
  )
  return `${base}${(10 - (sum % 10)) % 10}`
}

const slug = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '')
    .slice(0, 4)
    .toUpperCase()

export async function seedDemoCatalog() {
  const organization = await prisma.organization.upsert({
    where: { slug: SLUG },
    create: { name: 'Trama Moda', slug: SLUG },
    update: {},
  })
  const organizationId = organization.id

  const ownerEmail = process.env.SEED_OWNER_EMAIL
  if (ownerEmail) {
    const user = await prisma.users.findUnique({ where: { email: ownerEmail } })
    if (user) {
      const member = await prisma.member.findFirst({
        where: { userId: user.id, organizationId },
      })
      if (!member) {
        await prisma.member.create({
          data: { userId: user.id, organizationId, role: 'owner' },
        })
      }
    } else {
      console.warn(`[seed:demo] SEED_OWNER_EMAIL user not found: ${ownerEmail}`)
    }
  }

  await prisma.storeSettings.upsert({
    where: { organizationId },
    create: {
      organizationId,
      legalName: 'Trama Moda Ltda',
      timezone: 'America/Sao_Paulo',
      allowNegativeStock: false,
      receiptFooter: 'Obrigado pela preferência!',
    },
    update: {},
  })

  const supplierIds = new Map<string, string>()
  for (const s of suppliers) {
    const existing = await prisma.suppliers.findFirst({
      where: { organizationId, name: s.name },
    })
    // Existing rows get the contact fields too (added after the first seed).
    const row = existing
      ? await prisma.suppliers.update({
          where: { id: existing.id },
          data: {
            contactName: existing.contactName ?? s.contactName,
            whatsapp: existing.whatsapp ?? s.whatsapp,
            leadTimeDays: existing.leadTimeDays ?? s.leadTimeDays,
          },
        })
      : await prisma.suppliers.create({ data: { organizationId, ...s } })
    supplierIds.set(s.name, row.id)
  }

  const categoryIds = new Map<string, string>()
  const categoryNames = Array.from(new Set(products.map(p => p.category)))
  for (const [index, name] of Array.from(categoryNames.entries())) {
    const row = await prisma.categories.upsert({
      where: { organizationId_name: { organizationId, name } },
      create: { organizationId, name, sortOrder: index },
      update: {},
    })
    categoryIds.set(name, row.id)
  }

  let serial = 0
  let variantIndex = 0
  let createdVariants = 0
  for (const p of products) {
    let product = await prisma.products.findFirst({
      where: { organizationId, name: p.name },
    })
    product ??= await prisma.products.create({
      data: {
        organizationId,
        name: p.name,
        unit: p.unit ?? 'UNIT',
        categoryId: categoryIds.get(p.category),
        supplierId: supplierIds.get(p.supplier),
      },
    })

    const sizes = p.sizes ?? [undefined]
    const colors = p.colors ?? [undefined]
    for (const size of sizes) {
      for (const color of colors) {
        serial += 1 // advance even when skipping, so barcodes stay stable across runs
        variantIndex += 1
        const sku = [p.code, size, color && slug(color)]
          .filter(Boolean)
          .join('-')
        const attributes: Record<string, string> = {}
        if (size) attributes.size = size
        if (color) attributes.color = color
        const name = [size, color].filter(Boolean).join(' / ')
        const isKg = p.unit === 'KG'

        const variant = await prisma.productVariants.upsert({
          where: { organizationId_sku: { organizationId, sku } },
          create: {
            organizationId,
            productId: product.id,
            sku,
            name,
            attributes: Object.keys(attributes).length ? attributes : undefined,
            priceCents: p.priceCents,
            costCents: p.costCents,
            minStockMilli: isKg ? 2000 : 2000,
          },
          update: {},
        })
        createdVariants += 1

        await prisma.barcodes.upsert({
          where: {
            organizationId_code: { organizationId, code: ean13(serial) },
          },
          create: {
            organizationId,
            variantId: variant.id,
            code: ean13(serial),
          },
          update: {},
        })

        // Deterministic opening stock: 0..8 units (a few at zero or below the minimum on purpose).
        const openingMilli = isKg ? 12_500 : ((variantIndex * 5) % 9) * 1000
        await prisma.stockLevels.upsert({
          where: { variantId: variant.id },
          create: { organizationId, variantId: variant.id, quantityMilli: 0 },
          update: {},
        })
        const hasHistory = await prisma.stockMovements.count({
          where: { organizationId, variantId: variant.id },
        })
        if (hasHistory === 0 && openingMilli > 0) {
          await prisma.$transaction([
            prisma.stockMovements.create({
              data: {
                organizationId,
                variantId: variant.id,
                type: 'OPENING',
                quantityMilli: openingMilli,
                balanceAfterMilli: openingMilli,
                unitCostCents: p.costCents,
                reason: 'Demo opening stock',
              },
            }),
            prisma.stockLevels.update({
              where: { variantId: variant.id },
              data: { quantityMilli: openingMilli },
            }),
          ])
        }
      }
    }
  }

  const s3 = s3ConfigFromEnv()
  if (s3) {
    const photos = await attachSeedImages({
      prisma,
      organizationId,
      dir: path.resolve(
        path.dirname(fileURLToPath(import.meta.url)),
        '../prisma/seed-assets/products',
      ),
      s3,
    })
    console.log(
      `[seed:demo] photos: ${photos.uploaded} uploaded, ${photos.unchanged} unchanged` +
        (photos.unmatched.length
          ? `, no matching product/color: ${photos.unmatched.join(', ')}`
          : ''),
    )
  } else {
    console.log(
      '[seed:demo] photos skipped: storage not configured (set S3_* in .env, see UPGRADES.md)',
    )
  }

  console.log(
    `[seed:demo] ${organization.name}: ${products.length} products, ${createdVariants} variants`,
  )
}
