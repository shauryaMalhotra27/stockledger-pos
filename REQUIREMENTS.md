# StockLedger POS — Functional & Non-Functional Requirements

**Product:** StockLedger POS (`09-inventory-pos-system`)  
**Version:** 1.0.0

---

## 1. User Roles & RBAC Matrix

StockLedger POS enforces organization-level roles combined with explicit `UserBranchAccess` assignments. A user can only query or mutate data belonging to their `organization_id` and assigned `branch_id`s (except `OWNER` and `ACCOUNTANT` who can access all branches within their organization).

| Capability / Module | `OWNER` | `MANAGER` | `CASHIER` | `INVENTORY_CLERK` | `ACCOUNTANT` |
|---|---|---|---|---|---|
| Manage Organization & Tax Settings | Full | Read | None | None | Read |
| Create / Edit Branches | Full | None | None | None | None |
| Manage Staff & Branch Access | Full | Assigned Branch Only | None | None | None |
| Product & Category CRUD | Full | Full | Read | Create / Update | Read |
| Generate / Print Barcode Labels | Full | Full | Read | Full | None |
| POS Checkout & Hold/Resume Cart | Full | Full | Full | None | None |
| Void / Refund Completed Sale | Full | Assigned Branch Only | None (Requires PIN/Manager) | None | Read |
| Apply Manual Line/Cart Discount > 10% | Unlimited | Up to 25% | Blocked (Max 10%) | None | None |
| Stock-In / Stock-Out / Cycle Adjustment | Full | Assigned Branch Only | None | Assigned Branch Only | Read |
| Create & Approve Purchase Orders | Full | Assigned Branch Only | None | Draft Only | Read |
| Receive Purchase Order (GRN) | Full | Assigned Branch Only | None | Assigned Branch Only | Read |
| Inter-Branch Stock Transfers | Full | Initiate / Receive | None | Pack / Receive | Read |
| Supplier & Customer Management | Full | Full | Create/Read Customer | Read Supplier | Read Both |
| Low-Stock Alert Acknowledge/Resolve | Full | Full | None | Full | Read |
| Generate PDF Tax Invoices & PO PDFs | Full | Full | Sales Invoice Only | PO / GRN Slip | Full |
| Sales, Tax & Valuation Reports | All Branches | Assigned Branch | Shift Summary Only | Stock Valuation Only | All Branches |
| View Immutable Audit Logs | Full | Assigned Branch Only | None | None | Full |

---

## 2. Functional Requirements

### FR-01: Authentication, Session & Branch Context
- **FR-01.1:** Users authenticate with email + password (`bcryptjs` cost factor 10) receiving a short-lived JWT access token (15 min) and rotating opaque refresh token (7 days, hashed in DB).
- **FR-01.2:** Every authenticated request carries an `X-Branch-Id` header (or query/body `branchId`) validated against the user's `UserBranchAccess` permissions by `BranchGuard`.
- **FR-01.3:** Cashiers can lock/unlock the POS register screen using a fast 4–6 digit operator PIN without ending the active branch session.

### FR-02: Product, Category & Barcode Management
- **FR-02.1:** Hierarchical categories (parent -> child) with unique slugs per organization.
- **FR-02.2:** Products store unique `sku` and unique `barcode` (`EAN13`, `CODE128`, or `QR`) per organization, unit of measure (`PCS`, `KG`, `BOX`, `LITER`), `cost_price_cents`, `selling_price_cents`, `tax_rate_bps`, and `track_inventory` boolean.
- **FR-02.3:** Auto-generate valid EAN-13 (with Luhn-style GS1 check digit) or Code128 barcodes if a product is created without a pre-printed manufacturer barcode.
- **FR-02.4:** Bulk CSV import/export of products and initial branch opening stock with row-level validation error reporting.

### FR-03: Multi-Branch Inventory Tracking & Stock Movements
- **FR-03.1:** Each branch maintains an independent `BranchStock` record per product (`quantity_on_hand`, `reserved_qty`, `reorder_point`, `reorder_qty`, `bin_location`).
- **FR-03.2:** Direct edits to `quantity_on_hand` via API are forbidden; all changes execute through atomic ledger movements (`STOCK_IN`, `STOCK_OUT`, `SALE`, `SALE_VOID`, `PURCHASE_RECEIPT`, `TRANSFER_OUT`, `TRANSFER_IN`, `ADJUSTMENT`) storing `qty_delta`, `balance_after`, `reason`, and `created_by_id`.
- **FR-03.3:** Configurable negative-stock policy per organization (`allow_negative_stock`: default `false`, rejecting POS checkout if `quantity_on_hand < requested_qty`).
- **FR-03.4:** Inter-branch transfers transition `PENDING` -> `IN_TRANSIT` (deducts source branch via `TRANSFER_OUT`) -> `RECEIVED` (credits destination branch via `TRANSFER_IN`) or `CANCELLED`.

### FR-04: Point-of-Sale (POS) Register & Billing
- **FR-04.1:** Fast product lookup by SKU, name, or barcode scan (USB keyboard-wedge listener capturing rapid keystrokes ending in `Enter`, plus webcam scanning via `@zxing/browser`).
- **FR-04.2:** Real-time cart calculations in integer cents: item subtotal, line discount, invoice discount, tax breakdown (CGST/SGST or single VAT rate based on `tax_rate_bps`), net payable, tendered amount, and change due.
- **FR-04.3:** Support payment methods `CASH`, `CARD`, `UPI`, `CREDIT` (adds to `Customer.current_balance_cents` checked against `credit_limit_cents`), and `SPLIT` (multiple `SalePayment` records totaling `total_cents`).
- **FR-04.4:** Hold / Park active carts locally or server-side (`status = HELD`) with customer reference note and resume them later.
- **FR-04.5:** Void or Refund a completed sale within role permissions, reversing `BranchStock` via `SALE_VOID` movements and marking the invoice `VOIDED` or `REFUNDED` without deleting the invoice number sequence.

### FR-05: Purchase Orders (PO) & Supplier Management
- **FR-05.1:** Maintain suppliers with contact info, tax ID (GSTIN/VAT), payment terms (Net 15/30/60), and linked purchase history.
- **FR-05.2:** Create Purchase Orders (`DRAFT` -> `ORDERED` -> `PARTIALLY_RECEIVED` -> `RECEIVED` / `CANCELLED`) with automatic sequential `po_number` (`PO-YYYY-NNNN`).
- **FR-05.3:** Goods Receipt Note (GRN) workflow records received quantities per line item, increments `BranchStock`, updates weighted average `cost_price_cents` (configurable), and automatically marks `PARTIALLY_RECEIVED` or `RECEIVED`.

### FR-06: Customer Management & Credit / Loyalty Ledger
- **FR-06.1:** Store customer profile, phone/email, GSTIN/tax ID (for B2B tax invoices), loyalty points balance, `credit_limit_cents`, and `current_balance_cents`.
- **FR-06.2:** Record customer credit repayments (`POST /customers/:id/payments`) that reduce `current_balance_cents` and write an audit entry.
- **FR-06.3:** Award loyalty points on completed sales (e.g., 1 point per $10 / 1000 cents spent) and allow redemption as a cart discount.

### FR-07: PDF Invoice & Document Generation
- **FR-07.1:** Server-side PDF generation via `pdfkit` producing crisp, printable A4 GST/VAT Tax Invoices (`GET /sales/:id/invoice.pdf`) containing organization logo/header, GSTIN, branch address, invoice number, customer billing info, itemized HSN/SKU table, tax summary, payment breakup, and QR/barcode verification footer.
- **FR-07.2:** Server-side PDF generation for Purchase Orders (`GET /purchase-orders/:id/pdf`) suitable for emailing to suppliers.

### FR-08: Low-Stock Alerts & Automated Triggers
- **FR-08.1:** Whenever a `StockMovement` drops `quantity_on_hand <= reorder_point`, an open `LowStockAlert` is upserted for `(branch_id, product_id)` and cached alert counters invalidate immediately.
- **FR-08.2:** Alerts auto-resolve (`status = RESOLVED`) when replenishment (`STOCK_IN` or `PURCHASE_RECEIPT`) raises `quantity_on_hand > reorder_point`.
- **FR-08.3:** One-click "Create PO from Low-Stock Alerts" groups selected low-stock SKUs into a draft Purchase Order.

### FR-09: Reporting & Analytics
- **FR-09.1:** Daily, weekly, monthly, and custom date-range sales reports filterable by branch, cashier, and payment method.
- **FR-09.2:** Gross profit & margin report (`revenue - cost_price_snapshot_cents * qty`), top-selling SKUs, slow-moving stock, and total inventory valuation at cost and retail value.
- **FR-09.3:** CSV export of sales, tax summaries, and stock movement ledgers.

### FR-10: Audit Logging
- **FR-10.1:** Append-only `AuditLog` capturing `actor_id`, `branch_id`, `action`, `entity_type`, `entity_id`, `before_json`, `after_json`, `ip_address`, and `timestamp`.
- **FR-10.2:** Mandatory audit capture on: login/failed login, user/role change, product price change, manual stock adjustment, sale void/refund, PO approval/cancellation, and customer credit limit update.

### FR-11: Flutter Mobile Stock & Barcode Companion (`mobile/`)
- **FR-11.1:** Authenticate against NestJS `/api/v1/auth/login` and select active branch.
- **FR-11.2:** Live camera barcode scanner (`mobile_scanner`) returning instant product details, selling price, and stock across all branches.
- **FR-11.3:** Quick Stock-In / Physical Count Adjustment submission and Low-Stock Alert feed with pull-to-refresh and offline cached lookup list.

---

## 3. Core End-to-End Workflows

### Workflow A: POS Sale & Atomic Stock Deduction
1. Cashier scans barcode `8901058000123` -> Web UI looks up product in branch catalog cache / `GET /api/v1/products/barcode/8901058000123?branchId=...`.
2. Cashier verifies `quantity_on_hand` badge, optionally selects customer and applies discount.
3. Cashier clicks **Pay (`F12`)**, selects Split Payment (`Cash $20.00 + UPI $15.40`).
4. `POST /api/v1/sales` runs inside a Prisma `$transaction`:
   - Locks/validates `BranchStock` for each SKU (`quantity_on_hand >= qty`).
   - Generates sequential branch invoice number (`BR01-INV-2026-00042`).
   - Inserts `Sale`, `SaleItem` (snapshotting `cost_price_cents` & `tax_rate_bps`), and `SalePayment` rows.
   - Decrements `BranchStock.quantity_on_hand` and inserts `StockMovement(type='SALE')`.
   - Evaluates `reorder_point` and creates `LowStockAlert` if breached.
   - Invalidates branch dashboard/stock Redis cache keys.
5. Client displays receipt preview with **Download PDF Invoice** and **New Sale** buttons.

### Workflow B: Low-Stock Alert -> Purchase Order -> Goods Receipt
1. Clerk opens **Alerts** tab showing SKU `COF-ESP-500` at 4 units (`reorder_point = 15`).
2. Manager clicks **Draft PO**, selects Supplier `RoastMaster Wholesale`, orders `50` units at `$8.50/unit`, and marks PO `ORDERED`.
3. Delivery arrives (40 units now, 10 backordered). Clerk opens PO -> **Receive Stock (GRN)** -> enters `40` received.
4. `POST /api/v1/purchase-orders/:id/receive` executes transactionally: updates `PurchaseOrderItem.received_qty = 40`, transitions PO to `PARTIALLY_RECEIVED`, increments `BranchStock` by `+40`, writes `StockMovement(type='PURCHASE_RECEIPT')`, and resolves the `LowStockAlert`.

---

## 4. Non-Functional Requirements

| Category | Requirement Target | Implementation Strategy |
|---|---|---|
| **Performance** | POS barcode lookup < 80ms p95; Checkout commit < 250ms p95; Catalog pagination < 150ms. | Indexed SKU/barcode columns, Redis cache-aside on branch product catalog, single-roundtrip `$transaction` checkout. |
| **Data Integrity** | Zero negative-stock race conditions; zero penny rounding discrepancies. | Conditional atomic stock updates (`WHERE quantity_on_hand >= qty`), integer `*_cents` storage, serializable/row-locked transactions. |
| **Security** | OWASP API Top 10 compliance; strict multi-branch isolation; brute-force defense. | Helmet headers, CORS allowlist, NestJS Throttler rate limits (10 req/min on login), `bcryptjs` hashing, Zod/DTO whitelisting (`forbidNonWhitelisted: true`), server-enforced `BranchGuard`. |
| **Accessibility** | WCAG 2.1 AA compliance across Web POS & Back Office. | Full keyboard navigation in POS (`F2`, `F4`, `F8`, `F12`, arrow keys), `4.5:1` contrast, `aria-live="polite"` cart total updates, labeled form inputs. |
| **Portability & Dev DX** | Zero external DB/Redis daemons required for local evaluation & CI. | Dual Prisma 7 driver adapter (`PGlite` local / `PrismaPg` production) and dual CacheService (in-memory TTL Map local / `ioredis` production). |
