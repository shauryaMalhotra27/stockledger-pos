# StockLedger POS — Development Roadmap

**Product:** StockLedger POS (`09-inventory-pos-system`)  
**Execution Model:** Phased incremental delivery with verification gate at every milestone.

---

## Phase 1: Monorepo & Core Backend Foundation (`backend/`)
- **Deliverables:**
  - Initialize NestJS 11 + TypeScript strict configuration, Helmet, CORS, Throttler, Swagger (`/api/docs`), and Zod env validation.
  - Configure Prisma 7 (`prisma/schema.prisma`, `prisma.config.ts`) with dual driver adapter (`@electric-sql/pglite` + `pglite-prisma-adapter` locally; `@prisma/adapter-pg` in production).
  - Implement `CacheService` (Redis via `ioredis` + automatic in-memory TTL fallback when `REDIS_URL` is omitted).
  - Implement `AuthModule` (`bcryptjs`, JWT access + rotating SHA-256 refresh tokens, PIN verification, `RolesGuard`, `BranchGuard`) and `BranchesModule` + `UsersModule`.
  - Write idempotent `prisma/seed.ts` creating MetroMart multi-branch demo data.
- **Exit Criteria:** `prisma generate`, database migration/sync, seed script, and Auth/RBAC unit + Supertest integration tests pass cleanly.

## Phase 2: Catalog, Multi-Branch Inventory & Procurement (`backend/`)
- **Deliverables:**
  - Implement `CatalogModule`: hierarchical categories, products, EAN-13 check-digit generator, barcode lookup (`GET /products/barcode/:code`), and CSV bulk import.
  - Implement `InventoryModule`: `BranchStock`, atomic `StockMovement` service (`STOCK_IN`, `STOCK_OUT`, `ADJUSTMENT`), inter-branch `StockTransfer` (`IN_TRANSIT` -> `RECEIVED`), and automatic `LowStockAlert` creation/resolution.
  - Implement `ProcurementModule`: `Suppliers`, `PurchaseOrders`, state machine (`DRAFT` -> `ORDERED` -> `PARTIALLY_RECEIVED` -> `RECEIVED` / `CANCELLED`), and transactional GRN receiving.
- **Exit Criteria:** Integration tests verify stock transfer balances, partial GRN status transitions, and low-stock alert auto-resolution.

## Phase 3: POS Checkout, Customers, PDF Invoicing, Reports & Audit (`backend/`)
- **Deliverables:**
  - Implement `PosModule`: integer-cent cart & tax calculation engine, `HELD` carts, split `SalePayment` validation, credit limit check, atomic conditional stock deduction, and Manager/Owner `void` stock reversal.
  - Implement `CustomersModule`: customer CRUD, loyalty point accrual/redemption, and credit repayment ledger.
  - Implement `PdfModule` (`pdfkit` pure JS): Tax Invoice PDF (`GET /sales/:id/invoice.pdf`) and Purchase Order PDF (`GET /purchase-orders/:id/pdf`).
  - Implement `ReportsModule` (sales series, margin, valuation, CSV exports) and `AuditModule` (`AuditLog` service wired across sensitive mutations).
- **Exit Criteria:** Full backend test suite (unit + integration) passes, including concurrency/oversell rejection test and valid `%PDF-` header verification on invoice downloads.

## Phase 4: Web POS & Business Management Frontend (`web/`)
- **Deliverables:**
  - Initialize React 19 + Vite 6 + TypeScript + Tailwind CSS + TanStack Query + Zustand + React Router.
  - Build App Shell with Branch Switcher, Role-aware Sidebar, and `Shift+?` Shortcut Legend.
  - Build Keyboard-First **POS Register** (`useBarcodeWedge` USB HID listener, `@zxing/browser` webcam scanner, Hold/Resume carts, Split Payment modal, PDF download).
  - Build **Products & Barcode Studio** (`jsbarcode` printable sticker modal, CSV import), **Inventory & Transfers**, **Purchase Orders & GRN**, **Customers**, **Reports** (`recharts` + CSV export), **Staff/Branches**, and **Audit Log Diff Viewer**.
- **Exit Criteria:** `tsc --noEmit`, `vite build`, Vitest unit tests, and Playwright Chromium E2E tests covering POS checkout, stock adjustment, PO receipt, and PDF invoice download pass locally.

## Phase 5: Flutter Mobile Stock Companion (`mobile/`)
- **Deliverables:**
  - Author complete Flutter 3.24+ Clean Architecture app (`pubspec.yaml`, `dio` JWT/branch interceptor, `mobile_scanner` barcode scanner, cross-branch stock comparison, quick count adjustment, low-stock alerts feed, and Flutter unit/widget tests).
  - Document local Windows host Flutter/Dart SDK absence clearly in README and `EXECUTION_LOG.md`.
- **Exit Criteria:** Static code review confirms zero missing imports/providers and clean separation matching backend REST contracts; ready for `flutter test` in any Flutter SDK environment.

## Phase 6: Containerization, Documentation & Portfolio Polish
- **Deliverables:**
  - Add production `Dockerfile`s, `docker-compose.yml` (PostgreSQL 16 + Redis 7 + NestJS + Nginx/Vite), `.env.example` templates, and root `README.md` with architecture overview and verified local startup commands.
  - Capture Playwright browser screenshots across desktop & mobile viewports for portfolio presentation.
