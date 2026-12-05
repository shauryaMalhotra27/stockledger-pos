import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const CHROMIUM_EXE = path.join(
  process.env.LOCALAPPDATA || '',
  'ms-playwright',
  'chromium-1248',
  'chrome-win64',
  'chrome.exe',
);
const SHOTS_DIR = path.resolve(process.cwd(), '../screenshots');
fs.mkdirSync(SHOTS_DIR, { recursive: true });

async function main() {
  const browser = await chromium.launch({
    headless: true,
    executablePath: fs.existsSync(CHROMIUM_EXE) ? CHROMIUM_EXE : undefined,
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 920 } });
  const page = await context.newPage();

  const consoleErrors = [];
  const serverErrors = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => consoleErrors.push(e.message));
  page.on('response', (r) => { if (r.status() >= 500) serverErrors.push(`${r.status()} ${r.url()}`); });

  await page.goto('http://127.0.0.1:3009/', { waitUntil: 'networkidle' });
  await page.screenshot({ path: path.join(SHOTS_DIR, '01-pos-login.png'), fullPage: false });
  await page.getByRole('button', { name: 'Owner Demo' }).click();
  await page.getByText('Artisan Espresso Beans 500g').first().waitFor({ timeout: 10000 });

  // Scan/Add item & complete POS ticket
  await page.getByText('Artisan Espresso Beans 500g').first().click();
  await page.getByRole('button', { name: /Pay & Issue Tax Invoice/i }).click();
  await page.getByText(/HQ01-INV-2026-/).first().waitFor({ timeout: 10000 });
  await page.screenshot({ path: path.join(SHOTS_DIR, '02-pos-register-sale.png'), fullPage: false });

  await page.getByRole('button', { name: 'Executive KPIs' }).click();
  await page.getByText('Executive Branch KPIs').first().waitFor({ timeout: 10000 });
  await page.screenshot({ path: path.join(SHOTS_DIR, '03-executive-kpis.png'), fullPage: false });

  await page.getByRole('button', { name: 'SKUs & Barcodes' }).click();
  await page.getByText('8901058000123').first().waitFor({ timeout: 10000 });
  await page.screenshot({ path: path.join(SHOTS_DIR, '04-barcode-stickers.png'), fullPage: false });

  await page.getByRole('button', { name: /Purchase Orders/i }).click();
  await page.getByText('PO-2026-0018').first().waitFor({ timeout: 10000 });
  await page.screenshot({ path: path.join(SHOTS_DIR, '05-purchase-orders-grn.png'), fullPage: false });

  await browser.close();
  if (consoleErrors.length > 0 || serverErrors.length > 0) {
    console.error('Errors:', { consoleErrors, serverErrors });
    process.exit(1);
  }
  console.log('StockLedger POS E2E PASSED with 5 screenshots and 0 console/5xx errors.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
