# StockLedger POS — System Architecture

**Product:** StockLedger POS (`09-inventory-pos-system`)  
**Architecture Style:** Modular Monolith API (`NestJS`) + SPA Client (`React/Vite`) + Mobile Companion (`Flutter`)

---

## 1. High-Level System Architecture

```mermaid
flowchart LR
    subgraph Clients["Client Applications"]
        WebPOS["Web POS & Admin Console (React 19 + Vite + Tailwind)"]
        FlutterApp["Mobile Companion App (Flutter + ZXing/MobileScanner)"]
        Scanner["USB HID / Webcam Barcode Scanner"]
    end

    subgraph API["NestJS 11 Backend (Modular Monolith)"]
        Gateway["HTTP Controllers + ValidationPipe + Throttler"]
        AuthGuards["JwtAuthGuard + RolesGuard + BranchGuard"]
        CoreModules["Domain Modules (Catalog, Inventory, POS, PO, Customers, Reports, Audit)"]
        PdfEngine["PDFKit Document Service (Invoices & POs)"]
        CacheAdapter["CacheService Abstraction (Redis / In-Memory TTL Fallback)"]
        OrmLayer["Prisma 7 Service (Driver Adapter Selector)"]
    end

    subgraph Data["Persistence & Cache Layer"]
        Postgres["PostgreSQL 16 (Prod: @prisma/adapter-pg)"]
        PGlite["Embedded PGlite (Local Dev / Test: pglite-prisma-adapter)"]
        Redis["Redis 7 (Prod Cache & Rate Limit Store)"]
        InMem["In-Process Map Store (Local Fallback)"]
    end

    Scanner --> WebPOS
    WebPOS -->|"HTTPS REST + JWT + X-Branch-Id"| Gateway
    FlutterApp -->|"HTTPS REST + JWT + X-Branch-Id"| Gateway
    Gateway --> AuthGuards --> CoreModules
    CoreModules --> PdfEngine
    CoreModules --> CacheAdapter
    CoreModules --> OrmLayer
    CacheAdapter -->|"REDIS_URL set"| Redis
    CacheAdapter -->|"REDIS_URL omitted"| InMem
    OrmLayer -->|"Production"| Postgres
    OrmLayer -->|"Local / CI"| PGlite
```

---

## 2. Monorepo Structure

```text
09-inventory-pos-system/
├── backend/                     # NestJS 11 API + Prisma 7 + PDFKit
│   ├── prisma/
│   │   ├── schema.prisma        # Prisma 7 datasource & schema models
│   │   ├── prisma.config.ts     # Prisma 7 CLI config
│   │   ├── migrations/          # SQL migrations
│   │   └── seed.ts              # Deterministic multi-branch demo seed
│   ├── src/
│   │   ├── common/              # Guards, decorators, filters, interceptors, money math
│   │   ├── config/              # Env validation (Zod), DB & Cache adapter factories
│   │   ├── prisma/              # PrismaService (PGlite / PrismaPg switcher)
│   │   ├── cache/               # CacheService (Redis / In-Memory fallback)
│   │   ├── auth/                # Login, refresh rotation, PIN verify, RBAC
│   │   ├── branches/            # Branch CRUD & user branch assignments
│   │   ├── catalog/             # Categories, Products, Barcode generator, CSV import
│   │   ├── inventory/           # BranchStock, StockMovements, Transfers, LowStockAlerts
│   │   ├── pos/                 # Sales checkout, Hold/Resume, Void/Refund, Split payments
│   │   ├── procurement/         # Suppliers, PurchaseOrders, GRN receiving
│   │   ├── customers/           # Customer directory, loyalty points, credit repayments
│   │   ├── pdf/                 # Pure-JS PDFKit Tax Invoice & Purchase Order generators
│   │   ├── reports/             # Sales, Margin, Tax, Valuation & CSV export endpoints
│   │   └── audit/               # AuditLog service & read endpoints
│   └── test/                    # Vitest/Jest unit & Supertest integration tests
├── web/                         # React 19 + Vite + TypeScript + Tailwind CSS
│   ├── src/
│   │   ├── api/                 # Typed Axios/Fetch client + TanStack Query hooks
│   │   ├── stores/              # Zustand auth, activeBranch & POS cart stores
│   │   ├── hooks/               # useBarcodeWedge, useKeyboardShortcuts
│   │   ├── components/          # UI primitives, BarcodeModal, CameraScanner, Layout
│   │   ├── pages/               # POSRegister, Products, Inventory, Purchases, Reports, etc.
│   │   └── utils/               # Currency/tax formatters, CSV helpers
│   └── e2e/                     # Playwright Chromium E2E test suite
└── mobile/                      # Flutter 3.24+ Companion App (Clean Architecture + Riverpod)
    ├── lib/
    │   ├── core/                # Dio client, auth interceptor, secure token storage
    │   ├── features/
    │   │   ├── auth/            # Login & branch picker
    │   │   ├── scanner/         # mobile_scanner barcode lookup screen
    │   │   ├── stock/           # Product detail, multi-branch qty & quick adjustment
    │   │   └── alerts/          # Low-stock alerts feed
    │   └── main.dart
    ├── test/                    # Unit & Widget tests
    └── pubspec.yaml
```

---

## 3. Backend Architecture (NestJS Modular Monolith)

### 3.1 Request Lifecycle & Security Pipeline
1. **Helmet & CORS Middleware:** Applies security headers (`X-Content-Type-Options`, `X-Frame-Options`, strict CSP for API) and configures origin allowlist (`FRONTEND_URL`).
2. **Global Rate Limiter (`ThrottlerGuard`):** Default 120 requests/minute per IP; tightened to 10 requests/minute on `/api/v1/auth/login` and `/api/v1/auth/refresh`.
3. **Global ValidationPipe:** Uses `class-validator` + `class-transformer` with `whitelist: true`, `forbidNonWhitelisted: true`, and `transform: true` to strip/reject unknown properties and coerce types safely.
4. **Authentication (`JwtAuthGuard`):** Verifies `Authorization: Bearer <accessToken>` signed with HS256 (`JWT_ACCESS_SECRET`), hydrating `req.user = { userId, organizationId, role, assignedBranchIds }`.
5. **Authorization (`RolesGuard` & `BranchGuard`):**
   - `@Roles('OWNER', 'MANAGER')` checks user role membership.
   - `@RequireBranch()` verifies `X-Branch-Id` (or route/query `branchId`) belongs to the user's organization and `assignedBranchIds` (with `OWNER` and `ACCOUNTANT` granted org-wide branch visibility).
6. **Global Exception Filter:** Normalizes Prisma unique/foreign-key errors (`P2002` -> `409 Conflict`, `P2025` -> `404 Not Found`) and business exceptions into consistent RFC-7807-inspired JSON responses without leaking stack traces in production.

### 3.2 Dual Database Strategy (Prisma 7 + PGlite / PostgreSQL)
Because local developer/CI environments may lack a running PostgreSQL server or C++ compiler:
- `prisma/schema.prisma` targets `provider = "postgresql"` with `generator client { provider = "prisma-client", output = "../generated" }`.
- `PrismaService` inspects `DATABASE_URL` / `USE_PGLITE`:
  - **Local Embedded Mode (`USE_PGLITE=true` or `pglite://` URL):** Instantiates `@electric-sql/pglite` backed by `./data/pglite` (persisted on disk) or `memory://` (for isolated tests), runs schema initialization/migrations, and wraps it with `PrismaPGlite` (`pglite-prisma-adapter`). Zero external Postgres daemon or native C++ addon needed!
  - **Production PostgreSQL Mode (`postgresql://...`):** Instantiates `PrismaPg` from `@prisma/adapter-pg` with `pg.Pool` connection pooling.

### 3.3 Cache Adapter Strategy (Redis / In-Memory Fallback)
- `CacheService` exposes `get<T>(key)`, `set(key, value, ttlSeconds)`, `del(key)`, and `delByPrefix(prefix)`.
- When `REDIS_URL` is configured, connects via `ioredis` with non-blocking retries and key prefixing (`stockledger:`).
- When `REDIS_URL` is omitted (local dev/tests), seamlessly instantiates an in-process `Map` with passive/interval TTL expiration so cache invalidation behavior (`catalog:org:{id}:branch:{id}`, `dashboard:kpis:{branchId}`, `alerts:count:{branchId}`) executes identically across environments.

### 3.4 Pure-JS PDF Generation (`PdfService`)
- Uses **`pdfkit`** (pure JavaScript, zero headless Chromium memory overhead, zero native C++ binaries) to stream A4 Tax Invoices and Purchase Order PDFs directly as `application/pdf` buffers with `Content-Disposition: attachment; filename="INV-2026-00042.pdf"`.
- Renders crisp vector tables, GST/VAT tax slab summaries, customer billing/GSTIN blocks, and embedded barcode metadata.

---

## 4. POS Checkout & Concurrency Sequence

```mermaid
sequenceDiagram
    actor Cashier
    participant WebPOS as "Web POS Register"
    participant API as "PosController & PosService"
    participant DB as "PostgreSQL / PGlite ($transaction)"
    participant Cache as "CacheService (Redis/Mem)"

    Cashier->>WebPOS: Scan items & click Pay (F12)
    WebPOS->>API: POST /api/v1/sales (JWT, X-Branch-Id, items, payments)
    API->>API: Validate DTO, payments total == computed total, discount <= role limit
    API->>DB: BEGIN TRANSACTION
    DB->>DB: Conditional UPDATE BranchStock SET qty = qty - n WHERE qty >= n
    alt Insufficient Stock & allow_negative_stock == false
        DB-->>API: 0 rows affected -> Rollback
        API-->>WebPOS: 409 Conflict (INSUFFICIENT_STOCK + SKU details)
    else Stock Reserved
        DB->>DB: INSERT Sale, SaleItem snapshots, SalePayment rows
        DB->>DB: INSERT StockMovement (SALE) & upsert LowStockAlert if qty <= reorder_point
        DB->>DB: UPDATE Customer loyalty_points / credit_balance if applicable
        DB->>DB: INSERT AuditLog (SALE_COMPLETED)
        DB-->>API: COMMIT -> Sale + invoiceNumber
        API->>Cache: Invalidate branch catalog & KPI cache keys
        API-->>WebPOS: 201 Created (Sale payload + invoicePdfUrl)
    end
    Cashier->>WebPOS: Click Download Invoice PDF
    WebPOS->>API: GET /api/v1/sales/:id/invoice.pdf
    API-->>WebPOS: 200 OK (application/pdf stream)
```

---

## 5. Frontend Architecture (`web/`)

- **State Boundaries:**
  - **Server State (TanStack Query v5):** Products, branch stock, suppliers, purchase orders, customers, reports, alerts, audit logs. Automatically refetches/invalidates on mutations and branch switches.
  - **Client/POS State (Zustand + `localStorage` persistence):** Authenticated user profile, `activeBranchId`, active POS cart items, held/parked carts array, and offline barcode scan queue.
- **Barcode Input Layer:**
  - `useBarcodeWedge` hook listens to `window` `keydown` events outside text inputs (or inside the dedicated quick-scan bar): detects inter-keystroke intervals `< 45ms` ending in `Enter` (standard USB HID scanner signature) and dispatches instant catalog lookup without stealing manual typing focus.
  - `CameraBarcodeModal` integrates `@zxing/browser` `BrowserMultiFormatReader` supporting EAN-13, UPC-A, Code128, and QR codes via device camera.
- **Barcode Label Generation:**
  - `BarcodeLabelSheet` renders crisp SVG barcodes via `jsbarcode` in printable CSS `@media print` 3x10 or thermal sticker layouts.

---

## 6. Mobile Companion Architecture (`mobile/` — Flutter)

- **Clean Architecture + Riverpod:**
  - `core/network/dio_client.dart`: Injects `Authorization` Bearer token and `X-Branch-Id` header; automatically attempts token refresh on `401`.
  - `features/scanner`: Uses `mobile_scanner` to read EAN-13/Code128 shelf labels and triggers `GET /api/v1/products/barcode/:code`.
  - `features/stock`: Displays cross-branch inventory comparison (`Main Store: 42`, `Airport Kiosk: 3`) and quick cycle-count adjustment form (`POST /api/v1/inventory/movements`).
  - `features/alerts`: Shows unresolved `LowStockAlert` notifications sorted by severity.
- **Local Toolchain Constraint:** Because Flutter/Dart SDK is not installed on the current Windows host, `mobile/` will be authored cleanly with complete Dart sources, `pubspec.yaml`, and unit/widget tests, and explicitly marked as pending SDK build verification in CI or a Flutter workstation.
