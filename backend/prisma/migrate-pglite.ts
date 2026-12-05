import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';

async function main() {
  const dbUrl = process.env.DATABASE_URL ?? 'pglite://./data/stockledger-pg';
  const dataDir = dbUrl.startsWith('pglite://') ? dbUrl.replace('pglite://', '') : './data/stockledger-pg';
  fs.mkdirSync(path.dirname(dataDir), { recursive: true });

  const client = new PGlite(dataDir);
  await client.waitReady;

  const migrationsDir = path.resolve(process.cwd(), 'prisma/migrations');
  const entries = fs
    .readdirSync(migrationsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .sort((a, b) => a.name.localeCompare(b.name));

  await client.exec(`
    CREATE TABLE IF NOT EXISTS _pglite_migrations (
      id SERIAL PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  for (const dir of entries) {
    const applied = await client.query<{ name: string }>(
      'SELECT name FROM _pglite_migrations WHERE name = $1',
      [dir.name],
    );
    if (applied.rows.length > 0) continue;
    const sqlPath = path.join(migrationsDir, dir.name, 'migration.sql');
    if (!fs.existsSync(sqlPath)) continue;
    const rawSql = fs.readFileSync(sqlPath, 'utf-8').replace(/^\uFEFF/, '');
    await client.exec(rawSql);
    await client.query('INSERT INTO _pglite_migrations (name) VALUES ($1)', [dir.name]);
    console.log(`Applied migration ${dir.name}`);
  }

  await client.close();
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
