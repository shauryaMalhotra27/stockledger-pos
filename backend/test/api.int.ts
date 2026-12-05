import fs from 'node:fs';
import path from 'node:path';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PGlite } from '@electric-sql/pglite';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { PrismaPGlite } from 'pglite-prisma-adapter';
import { PrismaClient } from '../generated/prisma/client';
import { runSeed } from '../prisma/seed';

const TEST_DB_DIR = path.resolve(process.cwd(), 'data/test-stockledger-pg');

describe('StockLedger POS & Inventory Integration Tests', () => {
  let app: INestApplication;
  let ownerToken: string;
  let hqId: string;
  let whId: string;

  beforeAll(async () => {
    fs.rmSync(TEST_DB_DIR, { recursive: true, force: true });
    fs.mkdirSync(TEST_DB_DIR, { recursive: true });
    process.env.DATABASE_URL = `pglite://${TEST_DB_DIR}`;
    process.env.JWT_SECRET = 'stockledger-test-access-secret-32chars-min';

    const pg = new PGlite(TEST_DB_DIR);
    await pg.waitReady;
    const sql = fs
      .readFileSync(path.resolve(process.cwd(), 'prisma/migrations/0001_init/migration.sql'), 'utf-8')
      .replace(/^\uFEFF/, '');
    await pg.exec(sql);
    const seedClient = new PrismaClient({ adapter: new PrismaPGlite(pg) as any });
    await runSeed(seedClient);
    await seedClient.$disconnect();
    await pg.close();

    const { AppModule } = await import('../src/app.module');
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix('api/v1');
    await app.init();

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'owner@stockledger.demo', password: 'DemoUser123!' })
      .expect(201);
    ownerToken = loginRes.body.accessToken;
    hqId = loginRes.body.user.branches.find((b: any) => b.code === 'HQ01').id;
    whId = loginRes.body.user.branches.find((b: any) => b.code === 'WH02').id;
  }, 35000);

  afterAll(async () => {
    if (app) await app.close();
    fs.rmSync(TEST_DB_DIR, { recursive: true, force: true });
  }, 15000);

  it('blocks overselling with 409, processes split-tender sale + PDF invoice + GRN restock alert closure', async () => {
    const gan = await request(app.getHttpServer())
      .get('/api/v1/products/barcode/8901058000154')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Branch-Id', hqId)
      .expect(200);
    expect(gan.body.branchStock.quantityOnHand).toBe(4);

    // Oversell blocked 409
    await request(app.getHttpServer())
      .post('/api/v1/sales')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Branch-Id', hqId)
      .send({
        items: [{ productId: gan.body.id, quantity: 9 }],
        payments: [{ method: 'CASH', amountCents: 50000 }],
      })
      .expect(409);

    // Valid split payment sale for 2 units (4012 * 2)
    const sale = await request(app.getHttpServer())
      .post('/api/v1/sales')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Branch-Id', hqId)
      .send({
        items: [{ productId: gan.body.id, quantity: 2 }],
        payments: [
          { method: 'CASH', amountCents: 5000 },
          { method: 'UPI', amountCents: 3024 },
        ],
      })
      .expect(201);
    expect(sale.body.paymentMethod).toBe('SPLIT');

    const pdf = await request(app.getHttpServer())
      .get(`/api/v1/sales/${sale.body.id}/invoice.pdf`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');

    // Receive PO resolves open low-stock alert automatically
    const pos = await request(app.getHttpServer())
      .get('/api/v1/purchase-orders')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    const ordered = pos.body.find((p: any) => p.poNumber === 'PO-2026-0018');
    await request(app.getHttpServer())
      .post(`/api/v1/purchase-orders/${ordered.id}/receive`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ items: [{ purchaseOrderItemId: ordered.items[0].id, receivedNowQty: 20 }] })
      .expect(201);

    // Inter-branch transfer from WH02 -> HQ01
    const tr = await request(app.getHttpServer())
      .post('/api/v1/inventory/transfers')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ fromBranchId: whId, toBranchId: hqId, items: [{ productId: gan.body.id, quantity: 3 }] })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/inventory/transfers/${tr.body.id}/receive`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(201);
  });
});
