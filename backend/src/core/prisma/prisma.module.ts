import { Global, Injectable, Module, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PGlite } from '@electric-sql/pglite';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { PrismaPGlite } from 'pglite-prisma-adapter';
import { PrismaClient } from '../../../generated/prisma/client';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private pgliteClient?: PGlite;
  private pgPool?: Pool;

  constructor() {
    const dbUrl = process.env.DATABASE_URL ?? 'pglite://./data/stockledger-pg';
    if (dbUrl.startsWith('pglite://')) {
      const target = dbUrl.replace('pglite://', '');
      const client = target === 'memory://' ? new PGlite() : new PGlite(target);
      super({ adapter: new PrismaPGlite(client) as any });
      this.pgliteClient = client;
    } else {
      const pool = new Pool({ connectionString: dbUrl });
      super({ adapter: new PrismaPg(pool) as any });
      this.pgPool = pool;
    }
  }

  async onModuleInit() {
    if (this.pgliteClient) await this.pgliteClient.waitReady;
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
    if (this.pgPool) await this.pgPool.end();
    if (this.pgliteClient) await this.pgliteClient.close();
  }
}

@Global()
@Module({ providers: [PrismaService], exports: [PrismaService] })
export class PrismaModule {}
