import 'dotenv/config';
import { PGlite } from '@electric-sql/pglite';
import { PrismaPg } from '@prisma/adapter-pg';
import bcrypt from 'bcryptjs';
import { Pool } from 'pg';
import { PrismaPGlite } from 'pglite-prisma-adapter';
import { PrismaClient } from '../generated/prisma/client';

function buildPrisma() {
  const dbUrl = process.env.DATABASE_URL ?? 'pglite://./data/stockledger-pg';
  if (dbUrl.startsWith('pglite://')) {
    const client = new PGlite(dbUrl.replace('pglite://', ''));
    const prisma = new PrismaClient({ adapter: new PrismaPGlite(client) as any });
    return {
      prisma,
      close: async () => {
        await prisma.$disconnect();
        await client.close();
      },
    };
  }
  const pool = new Pool({ connectionString: dbUrl });
  const prisma = new PrismaClient({ adapter: new PrismaPg(pool) as any });
  return {
    prisma,
    close: async () => {
      await prisma.$disconnect();
      await pool.end();
    },
  };
}

export async function runSeed(prisma: PrismaClient) {
  const passwordHash = await bcrypt.hash('DemoUser123!', 10);

  const existingOrg = await prisma.organization.findFirst({ where: { name: 'MetroMart Distribution & Retail' } });
  const org =
    existingOrg ||
    (await prisma.organization.create({
      data: { name: 'MetroMart Distribution & Retail', taxId: 'US-94-8821902', currencyCode: 'USD', invoicePrefix: 'INV' },
    }));

  const hq = await prisma.branch.upsert({
    where: { organizationId_code: { organizationId: org.id, code: 'HQ01' } },
    update: {},
    create: {
      organizationId: org.id,
      code: 'HQ01',
      name: 'Downtown Flagship Store',
      address: '410 Mission St, San Francisco, CA',
      isDefault: true,
    },
  });

  const wh = await prisma.branch.upsert({
    where: { organizationId_code: { organizationId: org.id, code: 'WH02' } },
    update: {},
    create: {
      organizationId: org.id,
      code: 'WH02',
      name: 'North Wholesale Depot',
      address: '1900 Cesar Chavez St, San Francisco, CA',
      isDefault: false,
    },
  });

  const owner = await prisma.user.upsert({
    where: { email: 'owner@stockledger.demo' },
    update: { passwordHash, role: 'OWNER' },
    create: {
      organizationId: org.id,
      email: 'owner@stockledger.demo',
      passwordHash,
      pinCode: '0000',
      fullName: 'Evelyn Mercer (Owner)',
      role: 'OWNER',
    },
  });

  const cashier = await prisma.user.upsert({
    where: { email: 'cashier@stockledger.demo' },
    update: { passwordHash, role: 'CASHIER' },
    create: {
      organizationId: org.id,
      email: 'cashier@stockledger.demo',
      passwordHash,
      pinCode: '1234',
      fullName: 'Maya Lin (Cashier)',
      role: 'CASHIER',
    },
  });

  for (const usr of [owner, cashier]) {
    await prisma.userBranchAccess.upsert({
      where: { userId_branchId: { userId: usr.id, branchId: hq.id } },
      update: {},
      create: { userId: usr.id, branchId: hq.id },
    });
  }
  await prisma.userBranchAccess.upsert({
    where: { userId_branchId: { userId: owner.id, branchId: wh.id } },
    update: {},
    create: { userId: owner.id, branchId: wh.id },
  });

  const catSeed = [
    { slug: 'beverages', name: 'Specialty Beverages' },
    { slug: 'electronics', name: 'POS & Peripherals' },
    { slug: 'packaged-foods', name: 'Artisan Pantry' },
    { slug: 'office', name: 'Stationery & Desk' },
  ];
  const cats: Record<string, string> = {};
  for (const c of catSeed) {
    const saved = await prisma.category.upsert({
      where: { organizationId_slug: { organizationId: org.id, slug: c.slug } },
      update: {},
      create: { organizationId: org.id, slug: c.slug, name: c.name },
    });
    cats[c.slug] = saved.id;
  }

  const prodSeed = [
    { sku: 'COF-ESP-500', barcode: '8901058000123', cat: 'beverages', name: 'Artisan Espresso Beans 500g', cost: 850, sell: 1499, bps: 500, hqQty: 32, whQty: 80, rp: 10 },
    { sku: 'TEA-MAT-100', barcode: '8901058000130', cat: 'beverages', name: 'Ceremonial Matcha Tin 100g', cost: 1100, sell: 1850, bps: 500, hqQty: 6, whQty: 25, rp: 10 },
    { sku: 'ELC-BAR-128', barcode: '8901058000147', cat: 'electronics', name: 'Wireless Laser Barcode Scanner', cost: 2800, sell: 5900, bps: 1800, hqQty: 14, whQty: 30, rp: 5 },
    { sku: 'ELC-USB-65W', barcode: '8901058000154', cat: 'electronics', name: '65W GaN Triple Charger', cost: 1600, sell: 3400, bps: 1800, hqQty: 4, whQty: 20, rp: 8 },
    { sku: 'PNT-OAT-012', barcode: '8901058000161', cat: 'packaged-foods', name: 'Barista Oat Milk Case (12x)', cost: 1450, sell: 2499, bps: 500, hqQty: 21, whQty: 60, rp: 12 },
    { sku: 'OFF-THM-080', barcode: '8901058000178', cat: 'office', name: '80mm Thermal Receipt Rolls (10pk)', cost: 650, sell: 1299, bps: 1200, hqQty: 40, whQty: 100, rp: 15 },
    { sku: 'OFF-NOT-DOT', barcode: '8901058000185', cat: 'office', name: 'Dot-Grid Engineer Pad A4', cost: 420, sell: 950, bps: 1200, hqQty: 26, whQty: 45, rp: 10 },
    { sku: 'ELC-HUB-07P', barcode: '8901058000192', cat: 'electronics', name: '7-Port Aluminum USB-C Hub', cost: 2100, sell: 4200, bps: 1800, hqQty: 9, whQty: 18, rp: 6 },
  ];

  const prodMap: Record<string, string> = {};
  for (const p of prodSeed) {
    const saved = await prisma.product.upsert({
      where: { organizationId_sku: { organizationId: org.id, sku: p.sku } },
      update: {},
      create: {
        organizationId: org.id,
        categoryId: cats[p.cat],
        sku: p.sku,
        barcode: p.barcode,
        barcodeFormat: 'EAN13',
        name: p.name,
        costPriceCents: p.cost,
        sellingPriceCents: p.sell,
        taxRateBps: p.bps,
      },
    });
    prodMap[p.sku] = saved.id;

    await prisma.branchStock.upsert({
      where: { branchId_productId: { branchId: hq.id, productId: saved.id } },
      update: {},
      create: { branchId: hq.id, productId: saved.id, quantityOnHand: p.hqQty, reorderPoint: p.rp, binLocation: 'A1-S2' },
    });
    await prisma.branchStock.upsert({
      where: { branchId_productId: { branchId: wh.id, productId: saved.id } },
      update: {},
      create: { branchId: wh.id, productId: saved.id, quantityOnHand: p.whQty, reorderPoint: p.rp, binLocation: 'WH-B1' },
    });

    if (p.hqQty <= p.rp) {
      const existsAlert = await prisma.lowStockAlert.findFirst({ where: { branchId: hq.id, productId: saved.id, status: 'OPEN' } });
      if (!existsAlert) {
        await prisma.lowStockAlert.create({
          data: { branchId: hq.id, productId: saved.id, currentQty: p.hqQty, reorderPoint: p.rp, status: 'OPEN' },
        });
      }
    }
  }

  const sup = await prisma.supplier.create({
    data: { organizationId: org.id, name: 'Pacific Roasters & Hardware Supply', contactPerson: 'Sam Ortiz', email: 'orders@pacificsupply.demo', phone: '+1-415-555-0881' },
  });

  if (!(await prisma.purchaseOrder.findFirst({ where: { poNumber: 'PO-2026-0018' } }))) {
    await prisma.purchaseOrder.create({
      data: {
        organizationId: org.id,
        branchId: hq.id,
        supplierId: sup.id,
        poNumber: 'PO-2026-0018',
        status: 'ORDERED',
        subtotalCents: 32000,
        taxCents: 1600,
        totalCents: 33600,
        items: {
          create: [
            { productId: prodMap['ELC-USB-65W'], orderedQty: 20, unitCostCents: 1600 },
          ],
        },
      },
    });
  }

  const acmeCust = await prisma.customer.upsert({
    where: { organizationId_phone: { organizationId: org.id, phone: '+14155550900' } },
    update: {},
    create: {
      organizationId: org.id,
      name: 'Acme Studio Cafe (B2B)',
      phone: '+14155550900',
      email: 'ap@acmestudio.demo',
      loyaltyPoints: 140,
      creditLimitCents: 250000,
      currentBalanceCents: 15000,
    },
  });

  if (!(await prisma.sale.findFirst({ where: { invoiceNumber: 'HQ01-INV-2026-00041' } }))) {
    await prisma.sale.create({
      data: {
        organizationId: org.id,
        branchId: hq.id,
        cashierId: cashier.id,
        customerId: acmeCust.id,
        invoiceNumber: 'HQ01-INV-2026-00041',
        status: 'COMPLETED',
        paymentMethod: 'CARD',
        subtotalCents: 2998,
        discountCents: 0,
        taxCents: 150,
        totalCents: 3148,
        paidCents: 3148,
        items: {
          create: {
            productId: prodMap['COF-ESP-500'],
            skuSnapshot: 'COF-ESP-500',
            nameSnapshot: 'Artisan Espresso Beans 500g',
            quantity: 2,
            unitPriceCents: 1499,
            costPriceSnapshotCents: 850,
            taxRateBps: 500,
            taxCents: 150,
            lineTotalCents: 3148,
          },
        },
        payments: { create: { method: 'CARD', amountCents: 3148, referenceCode: 'AUTH-9910' } },
      },
    });
  }
}

if (require.main === module) {
  const { prisma, close } = buildPrisma();
  runSeed(prisma)
    .then(() => console.log('Seeded StockLedger branches, SKUs, barcodes, alerts, POs, and sales.'))
    .finally(close);
}
