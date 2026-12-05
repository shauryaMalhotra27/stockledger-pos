# StockLedger POS — Testing & Quality Assurance Strategy

**Product:** StockLedger POS (`09-inventory-pos-system`)

---

## 1. Test Pyramid & Coverage Targets

| Layer | Framework / Tools | Scope | Execution Environment |
|---|---|---|---|
| **Backend Unit Tests** | Jest / Vitest (`backend/`) | Integer-cent tax/discount math, EAN-13 check-digit generator, RBAC guard rules, PO state transitions | Node 26 (Local & CI) |
| **Backend Integration Tests** | Supertest + NestJS TestingModule + In-Memory PGlite | Full HTTP lifecycle, JWT + `X-Branch-Id` enforcement, atomic POS stock deduction, void reversals, GRN partial receipt, PDF byte stream validation | Node 26 + Embedded PGlite (Zero external DB daemon) |
| **Frontend Unit Tests** | Vitest + React Testing Library (`web/`) | Cart calculation selectors, `useBarcodeWedge` scanner timing hook, currency formatting, role route guards | Node 26 + JSDOM |
| **End-to-End (E2E) Browser Tests** | Playwright (`chromium`) | Live NestJS + PGlite + Vite app tested end-to-end in headless Chromium (`%LOCALAPPDATA%\ms-playwright\chromium-1248`) | Local Windows & CI |
| **Mobile Companion Tests** | `flutter_test` + `mocktail` (`mobile/`) | Auth repository, barcode lookup state, stock adjustment notifier & widget tests | Requires Flutter SDK (authored cleanly; documented as SDK-blocked on current host) |

---

## 2. Critical Backend Test Cases

### 2.1 Monetary & Tax Engine (`money.spec.ts`)
- **TC-BE-01:** Line item `qty=3`, `unitPriceCents=999`, `discountCents=100`, `taxRateBps=1800` -> verifies exact integer rounding without float drift (`base=2897`, `tax=521`, `lineTotal=3418`).
- **TC-BE-02:** Split payments (`CASH 2000 + UPI 1418`) must equal `totalCents (3418)`; mismatched payment total returns `400 VALIDATION_ERROR`.
- **TC-BE-03:** EAN-13 generator produces valid 13-digit check digit accepted by barcode validator.

### 2.2 Auth, RBAC & Branch Isolation (`auth-rbac.e2e-spec.ts`)
- **TC-BE-04:** `CASHIER` assigned only to `HQ01` attempting `GET /api/v1/sales` with `X-Branch-Id: wh02` receives `403 FORBIDDEN_BRANCH`.
- **TC-BE-05:** `CASHIER` attempting `POST /api/v1/sales/:id/void` receives `403 FORBIDDEN_ROLE`; `MANAGER` of `HQ01` succeeds.
- **TC-BE-06:** `CASHIER` applying >10% invoice discount is rejected with `403 DISCOUNT_LIMIT_EXCEEDED`.
- **TC-BE-07:** Refresh token reuse after rotation immediately revokes token family and returns `401`.

### 2.3 Inventory Concurrency, GRN & Alerts (`inventory-pos.e2e-spec.ts`)
- **TC-BE-08 (Oversell Guard):** Product has `quantityOnHand = 2` in `HQ01`. Checkout requesting `quantity = 3` fails with `409 INSUFFICIENT_STOCK` and leaves `quantityOnHand = 2` and zero `Sale` rows committed.
- **TC-BE-09 (Concurrent Race):** Two parallel `POST /sales` requests each requesting `2` units when `3` remain -> exactly one returns `201 Created` and one returns `409 INSUFFICIENT_STOCK`; final stock is `1`.
- **TC-BE-10 (Low-Stock Auto-Alert & Auto-Resolve):** Sale reduces stock from `16` to `14` (`reorderPoint=15`) -> verifies `LowStockAlert(OPEN)` created. Receiving `10` units via `POST /purchase-orders/:id/receive` updates stock to `24`, transitions PO to `PARTIALLY_RECEIVED`, and sets alert to `RESOLVED`.
- **TC-BE-11 (Sale Void Reversal):** Voiding completed invoice restores `BranchStock`, inserts `StockMovement(SALE_VOID)`, deducts accrued loyalty points, and creates `AuditLog(SALE_VOID)`.
- **TC-BE-12 (PDF Invoice Integrity):** `GET /sales/:id/invoice.pdf` returns `200`, `Content-Type: application/pdf`, and payload starts with `%PDF-1.` and exceeds 1,500 bytes.

---

## 3. Critical Frontend & Playwright E2E Test Scenarios

### 3.1 Frontend Unit Tests (`web/`)
- **TC-FE-01:** `useBarcodeWedge` distinguishes rapid scanner bursts (<45ms per key + `Enter`) from normal manual typing inside `<input>` elements.
- **TC-FE-02:** Cart Zustand store supports holding multiple carts, restoring a held cart, and preserving branch isolation when switching active branches.

### 3.2 Playwright E2E Suite (`web/e2e/pos-flow.spec.ts`)
- **TC-E2E-01 (Login & Branch Switch):** Sign in as Owner -> verify Dashboard KPIs load -> switch branch `HQ01` -> `WH02` -> verify stock counts update.
- **TC-E2E-02 (POS Scan, Split Tender & PDF Receipt):** Open `/pos`, search/scan barcode `COF-ESP-500`, increment qty to `2`, select Split Payment (`Cash` + `UPI`), complete sale -> verify invoice modal appears, invoice number is displayed, and PDF download request returns HTTP `200`.
- **TC-E2E-03 (Procurement GRN Flow):** Navigate to `/purchases`, create Draft PO for low-stock item, mark `ORDERED`, click **Receive Stock**, receive full qty -> verify status becomes `RECEIVED` and branch stock increments on `/inventory`.
- **TC-E2E-04 (Barcode Sticker Preview & Audit Log):** Open `/products`, trigger Barcode Modal for a product -> verify SVG `<svg>` barcode renders -> navigate to `/audit-logs` -> verify recent sale/PO actions appear with actor and timestamp.
- **TC-E2E-05 (Responsive Viewport & A11y Checks):** Verify POS Register at `1280x800` desktop and `390x844` mobile viewports with zero horizontal overflow and zero uncaught console/page errors.

---

## 4. Security & Performance Verification Checklist
- [ ] All endpoints validate DTOs with `forbidNonWhitelisted: true` (unknown JSON fields rejected with `400`).
- [ ] SQL injection payloads in `?q=` product search or barcode lookup safely parameterized by Prisma.
- [ ] `rate-limiter` verified on `/auth/login` (`11th` rapid invalid attempt returns `429`).
- [ ] Secrets (`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `DATABASE_URL`) never appear in API responses, client bundles (`web/dist`), or logs.
- [ ] Mobile (`mobile/`) Dart codebase reviewed for secure token storage (`flutter_secure_storage`), with local Flutter SDK absence documented honestly in test reports.
