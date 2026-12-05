# StockLedger POS — Multi-Branch Inventory, POS & Business Management System

StockLedger POS is a multi-branch retail & wholesale POS + ERP suite combining a **NestJS 11 + Prisma 7 (`PGlite` / PostgreSQL) + PDFKit API** (`backend/` on `4009`), a **React 19 + Vite + TypeScript POS Terminal & Back-Office Console** (`web/` on `3009`), and a **Flutter Barcode Companion** (`mobile/`).

## Highlights
- **Atomic POS Checkout & Oversell Protection:** Integer minor-unit pricing & basis-point tax arithmetic (`Math.round(net * bps / 10000)`), split-tender checkout (`CASH`, `CARD`, `UPI`, `CREDIT`, `SPLIT`), and transactional stock decrements (`409 INSUFFICIENT_STOCK` on oversell).
- **PDFKit A4 Tax Invoices:** Instant binary PDF tax invoice streaming (`GET /api/v1/sales/:id/invoice.pdf`).
- **Multi-Branch Warehouse ERP:** Real-time branch switcher (`HQ01` Downtown Flagship vs `WH02` Wholesale Depot), immutable `StockMovement` ledger, inter-branch transfers (`IN_TRANSIT -> RECEIVED`), Purchase Orders + GRN receiving with automatic `LowStockAlert` resolution, and SVG EAN-13 barcode sticker generation.

## Verification Scope
- **Backend API & Math:** Verified locally via TypeScript, ESLint, `nest build`, and Jest unit + Supertest integration tests (`npm test`).
- **React + Vite POS UI (`web/`):** Verified via `tsc -b && vite build` and Playwright headless Chromium E2E across 5 screenshots (`screenshots/`).
- **Flutter Mobile Companion (`mobile/`):** Authored with barcode lookup repository and widget tests (`test/widget_test.dart`). *Note: Local host lacks Flutter/Dart SDK, so `flutter test` must run in a Flutter SDK environment.*

## Screenshots

| Screen | Preview |
|---|---|
| **POS Checkout Register** — Barcode/SKU tile register, split tender & tax PDF issuance | ![POS Register Sale](screenshots/02-pos-register-sale.png) |
| **Executive Branch KPIs** — Sales revenue, gross margin, inventory valuation & alerts | ![Executive KPIs](screenshots/03-executive-kpis.png) |
| **SKU Catalog & EAN-13 Barcodes** — Printable adhesive barcode sticker studio | ![Barcode Stickers](screenshots/04-barcode-stickers.png) |
| **Supplier Purchase Orders & GRN** — Restock order receiving & stock reconciliation | ![Purchase Orders GRN](screenshots/05-purchase-orders-grn.png) |
| **POS Terminal Sign-In** | ![POS Login](screenshots/01-pos-login.png) |
