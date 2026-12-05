# StockLedger POS — Project Overview

**Project Folder:** `09-inventory-pos-system`  
**Product Name:** **StockLedger POS**  
**Category:** Enterprise Inventory, Point of Sale (POS) & Multi-Branch Business Management System  
**Target Domain:** Small-to-Medium Retailers, Wholesalers, Cash-and-Carry Outlets & Regional Distributors

---

## 1. Product Vision

**StockLedger POS** is a unified, multi-branch retail and wholesale operations platform that replaces fragmented spreadsheets, standalone billing machines, and disconnected warehouse ledgers with one real-time operational source of truth. Designed for speed at the checkout counter and precision in the back office, StockLedger POS unifies keyboard-first Point-of-Sale billing, barcode scanning and sticker generation, multi-warehouse stock tracking, supplier procurement (Purchase Orders and Goods Receipt Notes), customer credit/loyalty ledgers, GST/VAT-compliant PDF invoicing, and immutable branch-scoped audit trails.

The monorepo pairs a **NestJS + Prisma 7 + PostgreSQL** transactional core with a **React + Vite + TypeScript + Tailwind CSS** operator console/POS register and a **Flutter** mobile barcode & stock-lookup companion app.

---

## 2. Problem Statement

Independent retailers, multi-outlet specialty stores, and wholesale distributors routinely suffer from four costly operational gaps:

1. **Phantom Inventory & Stockouts:** POS sales deduct stock slowly (or via end-of-day CSV imports), causing overselling on fast-moving SKUs and missed reorder windows until shelves are empty.
2. **Manual Procurement & Margin Blindness:** Purchase orders are sent over email or WhatsApp without tying supplier receipts (GRNs) back to weighted-average cost prices, leaving owners unaware of true gross margin per branch.
3. **Slow Checkout & Hardware Friction:** Browser-based back-office ERPs lack keyboard shortcuts, barcode-wedge auto-focus, held/parked carts, and split-payment tendering (Cash + Card + UPI), creating checkout queues.
4. **Weak Multi-Branch Governance:** Without branch-scoped Role-Based Access Control (RBAC) and immutable stock/void audit logs, shrinkage, unauthorized discounts, and untracked manual stock adjustments go unnoticed.

---

## 3. Target Audience & Personas

| Persona | Role in System | Primary Goals | Pain Points Solved |
|---|---|---|---|
| **Business Owner / Managing Director** | `OWNER` | Monitor consolidated revenue, gross margin, and stock valuation across all branches; prevent shrinkage. | Eliminates blind spots with real-time branch P&L dashboards, void audit logs, and low-stock alert rollups. |
| **Branch Manager** | `MANAGER` | Approve purchase orders, oversee inter-branch transfers, manage staff shifts, handle returns/voids. | Single workspace to approve restocks, review daily Z-reports, and enforce role limits on discounts. |
| **POS Cashier** | `CASHIER` | Ring up baskets in under 15 seconds via USB/camera barcode scan, accept split payments, print/download PDF bills. | Keyboard-driven POS register (`F2` search, `F8` hold cart, `F12` checkout), offline scan queue, instant receipt PDF. |
| **Inventory / Warehouse Clerk** | `INVENTORY_CLERK` | Receive supplier deliveries (GRN), perform stock counts, print barcode labels, transfer stock between stores. | Mobile Flutter barcode lookup + web stock-in/out workflow with bin locations and automatic cost updates. |
| **Accountant / Bookkeeper** | `ACCOUNTANT` | Reconcile tax collected (GST/VAT slabs), audit supplier payables, export sales & purchase registers. | Exportable tax-breakup invoice ledgers, purchase order histories, and customer credit balance statements. |

---

## 4. Core Business Use Cases

1. **High-Throughput POS Checkout:** Cashier scans EAN-13 or Code128 barcodes (USB HID wedge or webcam via ZXing), adjusts quantities, applies item/cart discounts within role limits, selects Cash/Card/UPI/Split/Customer Credit, completes atomic stock deduction + ledger posting, and downloads or prints a GST/VAT-compliant PDF tax invoice.
2. **Park / Hold & Resume Carts:** Cashier pauses an incomplete basket (e.g., customer forgets wallet) and serves the next customer immediately without losing line items.
3. **Procurement & Goods Receipt (PO -> GRN):** Manager raises a Purchase Order for low-stock items suggested by reorder thresholds; Warehouse Clerk receives partial or full quantities against the PO, automatically incrementing `BranchStock`, writing `PURCHASE_RECEIPT` movements, and resolving open `LowStockAlert` rows.
4. **Inter-Branch Stock Transfers:** Branch A transfers excess inventory to Branch B through a two-step `IN_TRANSIT` -> `RECEIVED` workflow so stock never disappears or double-counts mid-transit.
5. **Barcode Label Studio:** Staff generate and print batches of Code128/EAN-13 adhesive barcode stickers directly from any product record.
6. **Mobile Floor Stock Check (Flutter Companion):** Floor staff scan shelf tags on Android/iOS to inspect live stock levels across all branches, check unit pricing, and submit quick physical count adjustments.
7. **Compliance & Shrinkage Auditing:** Owners inspect immutable `AuditLog` entries for every price edit, manual stock adjustment, sale void, or permission change.

---

## 5. Unique Selling Points (USPs)

- **Atomic Ledger-First Inventory:** Every change to `quantity_on_hand` is forced through an ACID database transaction creating an immutable `StockMovement` row with `balance_after`, making inventory counts mathematically reconcilable at any timestamp.
- **Zero-Friction Dual Barcode Support:** Works seamlessly with standard USB keyboard-wedge scanners (global keystroke buffer listener) AND browser/mobile cameras via ZXing.
- **True Multi-Branch Cost & Tax Precision:** Monetary math executes exclusively in integer minor units (`*_cents`) and basis points (`tax_rate_bps`) to guarantee zero IEEE-754 floating-point penny drift across invoices and tax reports.
- **Deterministic Local Execution + Production Scalability:** Configured for PostgreSQL + Prisma 7 + Redis in production, while running cleanly on embedded PGlite (`@electric-sql/pglite`) + in-memory cache fallback locally without requiring Docker, PostgreSQL, or Redis daemons.

---

## 6. Reference & Competitor Products

| Reference Product | Inspiration Taken | How StockLedger POS Differentiates |
|---|---|---|
| **InRetail Inventory SaaS** | Clean multi-KPI dashboard, branch switcher, low-stock alert badges, dark-slate sidebar ergonomics. | Adds full end-to-end PO -> GRN procurement, inter-branch transfers, and a dedicated Flutter floor companion. |
| **BissBill GST Billing** | Fast item-line tax calculation, printable A4/thermal-friendly PDF tax invoices, customer balance tracking. | Replaces desktop-only lock-in with multi-branch cloud web access, RBAC, and immutable audit logging. |
| **SBX WMS / Square POS** | Keyboard-shortcut POS register, barcode label generation, SKU movement ledger. | Integrates wholesale supplier terms, partial PO receipts, and branch-scoped accounting exports in one monorepo. |

---

## 7. Monorepo & Environment Scope

| Workspace Package | Stack | Local Execution Status |
|---|---|---|
| `backend/` | NestJS 11, TypeScript, Prisma 7, PGlite (local) / PostgreSQL (`@prisma/adapter-pg` prod), Redis / In-Memory Cache Adapter, PDFKit | **100% runnable & verified locally** (`Node 26.13.1`, pure-JS `bcryptjs` + `pdfkit` + `@electric-sql/pglite` — zero native C++ build dependencies). |
| `web/` | React 19, Vite 6, TypeScript, Tailwind CSS, TanStack Query, Zustand, ZXing, JsBarcode, Recharts | **100% runnable & verified locally** (unit tests + Playwright Chromium E2E). |
| `mobile/` | Flutter 3.24+, Dart 3.5+, Riverpod, `mobile_scanner`, `dio` | **Complete production source & widget/unit tests authored cleanly**; local compilation/test execution is explicitly documented as blocked where Flutter/Dart SDK is absent on the build host. |
