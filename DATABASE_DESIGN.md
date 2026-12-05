# StockLedger POS — Database Design

**Product:** StockLedger POS (`09-inventory-pos-system`)  
**ORM:** Prisma 7 (`provider = "prisma-client"`, `output = "../generated"`)  
**Database Engine:** PostgreSQL 16 (Prod via `@prisma/adapter-pg`) / PGlite Embedded (Local/Test via `pglite-prisma-adapter`)

---

## 1. Design Conventions

1. **Precision Financial Arithmetic:** All prices, taxes, discounts, credit balances, and totals are stored as integer minor units (`Int` `*_cents`, e.g., `$19.99` = `1999`). Tax percentages are stored in integer basis points (`tax_rate_bps`: `1800` = `18.00%`, `500` = `5.00%`).
2. **Primary Keys:** UUIDv4 strings (`@id @default(uuid())`) across all entities to prevent enumerable IDs and enable safe mobile/offline reference generation.
3. **Immutable Ledgers:** `StockMovement` and `AuditLog` are append-only; corrections are recorded via offsetting movements (`ADJUSTMENT` or `SALE_VOID`) rather than `UPDATE`/`DELETE`.
4. **Multi-Branch & Multi-Tenant Scoping:** Every domain table carries `organization_id` and/or `branch_id` with composite indexes optimized for branch-filtered queries.

---

## 2. Entity-Relationship Diagram (ERD)

```mermaid
erDiagram
    Organization ||--o{ Branch : "owns"
    Organization ||--o{ User : "employs"
    Organization ||--o{ Category : "organizes"
    Organization ||--o{ Product : "catalogs"
    Organization ||--o{ Supplier : "sources_from"
    Organization ||--o{ Customer : "sells_to"

    User ||--o{ UserBranchAccess : "assigned_to"
    Branch ||--o{ UserBranchAccess : "grants"
    User ||--o{ RefreshToken : "holds"

    Category ||--o{ Product : "groups"
    Category o|--o{ Category : "parent_of"

    Branch ||--o{ BranchStock : "tracks"
    Product ||--o{ BranchStock : "stocked_in"
    Branch ||--o{ StockMovement : "records"
    Product ||--o{ StockMovement : "moves"
    Branch ||--o{ LowStockAlert : "triggers"
    Product ||--o{ LowStockAlert : "monitored_by"

    Supplier ||--o{ PurchaseOrder : "receives"
    Branch ||--o{ PurchaseOrder : "orders_for"
    PurchaseOrder ||--o{ PurchaseOrderItem : "contains"
    Product ||--o{ PurchaseOrderItem : "ordered_as"

    Branch ||--o{ Sale : "processes"
    User ||--o{ Sale : "rings_up"
    Customer o|--o{ Sale : "purchases"
    Sale ||--o{ SaleItem : "lines"
    Product ||--o{ SaleItem : "sold_as"
    Sale ||--o{ SalePayment : "settled_by"

    Organization ||--o{ StockTransfer : "moves_between"
    StockTransfer ||--o{ StockTransferItem : "transfers"
    Organization ||--o{ AuditLog : "audits"
```

---

## 3. Complete Table & Field Definitions

### 3.1 `organizations` & `branches`
| Table | Column | Type | Constraints / Default | Purpose |
|---|---|---|---|---|
| `organizations` | `id` | `UUID` | PK | Tenant identifier |
| `organizations` | `name` | `VARCHAR(120)` | NOT NULL | Legal business name |
| `organizations` | `tax_id` | `VARCHAR(40)` | NULL | GSTIN / VAT registration number |
| `organizations` | `currency_code` | `CHAR(3)` | `'USD'` | ISO 4217 currency (`USD`, `INR`, `EUR`) |
| `organizations` | `invoice_prefix` | `VARCHAR(12)` | `'INV'` | Prefix for generated tax invoices |
| `organizations` | `allow_negative_stock` | `BOOLEAN` | `false` | Global oversell protection toggle |
| `organizations` | `default_tax_bps` | `INT` | `0` | Fallback tax rate in basis points |
| `branches` | `id` | `UUID` | PK | Branch identifier |
| `branches` | `organization_id` | `UUID` | FK -> `organizations.id` | Parent tenant |
| `branches` | `code` | `VARCHAR(16)` | UNIQUE(`organization_id`, `code`) | Short prefix e.g. `HQ01`, `WH02` |
| `branches` | `name` | `VARCHAR(120)` | NOT NULL | Display name |
| `branches` | `address` | `TEXT` | NOT NULL | Printed on branch invoices & POs |
| `branches` | `phone` | `VARCHAR(30)` | NULL | Branch contact number |
| `branches` | `is_default` | `BOOLEAN` | `false` | Default branch on login |
| `branches` | `is_active` | `BOOLEAN` | `true` | Soft disable without losing history |

### 3.2 `users`, `user_branch_access`, `refresh_tokens`
| Table | Column | Type | Constraints / Default | Purpose |
|---|---|---|---|---|
| `users` | `id` | `UUID` | PK | Staff account ID |
| `users` | `organization_id` | `UUID` | FK -> `organizations.id` | Tenant scoping |
| `users` | `email` | `VARCHAR(160)` | UNIQUE | Login identifier |
| `users` | `password_hash` | `VARCHAR(120)` | NOT NULL | `bcryptjs` hash (cost 10) |
| `users` | `pin_hash` | `VARCHAR(120)` | NULL | Optional 4-6 digit POS lock PIN hash |
| `users` | `full_name` | `VARCHAR(120)` | NOT NULL | Operator display name |
| `users` | `role` | `ENUM UserRole` | `'CASHIER'` | `OWNER \| MANAGER \| CASHIER \| INVENTORY_CLERK \| ACCOUNTANT` |
| `users` | `is_active` | `BOOLEAN` | `true` | Enables instant offboarding |
| `user_branch_access` | `user_id` | `UUID` | PK part 1, FK -> `users.id` | Staff member |
| `user_branch_access` | `branch_id` | `UUID` | PK part 2, FK -> `branches.id` | Authorized branch |
| `refresh_tokens` | `id` | `UUID` | PK | Token family ID |
| `refresh_tokens` | `user_id` | `UUID` | FK -> `users.id` | Owner |
| `refresh_tokens` | `token_hash` | `VARCHAR(128)` | UNIQUE | SHA-256 of opaque refresh token |
| `refresh_tokens` | `expires_at` | `TIMESTAMPTZ` | NOT NULL | Expiry timestamp |
| `refresh_tokens` | `revoked_at` | `TIMESTAMPTZ` | NULL | Set on rotation or logout |

### 3.3 `categories` & `products`
| Table | Column | Type | Constraints / Default | Purpose |
|---|---|---|---|---|
| `categories` | `id` | `UUID` | PK | Category ID |
| `categories` | `organization_id` | `UUID` | FK -> `organizations.id` | Tenant scope |
| `categories` | `parent_id` | `UUID` | NULL, FK -> `categories.id` | Optional parent category |
| `categories` | `name` | `VARCHAR(80)` | NOT NULL | Category title |
| `categories` | `slug` | `VARCHAR(96)` | UNIQUE(`organization_id`, `slug`) | URL/filter identifier |
| `products` | `id` | `UUID` | PK | Product ID |
| `products` | `organization_id` | `UUID` | FK -> `organizations.id` | Tenant scope |
| `products` | `category_id` | `UUID` | FK -> `categories.id` | Assigned category |
| `products` | `sku` | `VARCHAR(64)` | UNIQUE(`organization_id`, `sku`) | Internal stock keeping unit |
| `products` | `barcode` | `VARCHAR(64)` | UNIQUE(`organization_id`, `barcode`) | Scannable EAN-13 / Code128 / QR value |
| `products` | `barcode_format` | `ENUM BarcodeFormat` | `'CODE128'` | `EAN13 \| CODE128 \| QR` |
| `products` | `name` | `VARCHAR(180)` | NOT NULL | Product title |
| `products` | `hsn_code` | `VARCHAR(24)` | NULL | Optional GST/HSN classification |
| `products` | `unit` | `ENUM ProductUnit` | `'PCS'` | `PCS \| KG \| BOX \| LITER \| PACK` |
| `products` | `cost_price_cents` | `INT` | `CHECK >= 0` | Current weighted-average / unit cost |
| `products` | `selling_price_cents` | `INT` | `CHECK >= 0` | Base retail/wholesale selling price |
| `products` | `tax_rate_bps` | `INT` | `CHECK >= 0 AND <= 10000` | Tax rate in basis points (e.g. `1800` = 18%) |
| `products` | `track_inventory` | `BOOLEAN` | `true` | False for service/fee items |
| `products` | `is_active` | `BOOLEAN` | `true` | Hide discontinued products from POS |

### 3.4 `branch_stocks`, `stock_movements`, `low_stock_alerts`, `stock_transfers`
| Table | Column | Type | Constraints / Default | Purpose |
|---|---|---|---|---|
| `branch_stocks` | `id` | `UUID` | PK | Stock record ID |
| `branch_stocks` | `branch_id` | `UUID` | FK -> `branches.id` | Branch |
| `branch_stocks` | `product_id` | `UUID` | FK -> `products.id`, UNIQUE(`branch_id`, `product_id`) | Product |
| `branch_stocks` | `quantity_on_hand` | `INT` | `0` | Current available stock units |
| `branch_stocks` | `reorder_point` | `INT` | `10` | Threshold triggering `LowStockAlert` |
| `branch_stocks` | `reorder_qty` | `INT` | `25` | Suggested PO replenishment qty |
| `branch_stocks` | `bin_location` | `VARCHAR(32)` | NULL | Shelf/aisle coordinate e.g. `A3-R2` |
| `stock_movements` | `id` | `UUID` | PK | Immutable ledger entry |
| `stock_movements` | `branch_id` | `UUID` | FK -> `branches.id` | Branch affected |
| `stock_movements` | `product_id` | `UUID` | FK -> `products.id` | Product affected |
| `stock_movements` | `type` | `ENUM MovementType` | NOT NULL | `STOCK_IN \| STOCK_OUT \| SALE \| SALE_VOID \| PURCHASE_RECEIPT \| TRANSFER_OUT \| TRANSFER_IN \| ADJUSTMENT` |
| `stock_movements` | `qty_delta` | `INT` | `CHECK <> 0` | Positive for additions, negative for deductions |
| `stock_movements` | `balance_after` | `INT` | NOT NULL | Snapshot of `quantity_on_hand` after commit |
| `stock_movements` | `unit_cost_cents` | `INT` | NULL | Unit cost at time of movement |
| `stock_movements` | `reference_type` | `VARCHAR(32)` | NULL | `'SALE' \| 'PURCHASE_ORDER' \| 'TRANSFER' \| 'MANUAL'` |
| `stock_movements` | `reference_id` | `UUID` | NULL | ID of source document |
| `stock_movements` | `reason` | `VARCHAR(255)` | NULL | Mandatory note for `ADJUSTMENT` / `STOCK_OUT` |
| `stock_movements` | `created_by_id` | `UUID` | FK -> `users.id` | Operator |
| `stock_movements` | `created_at` | `TIMESTAMPTZ` | `now()` | Ledger timestamp |
| `low_stock_alerts` | `id` | `UUID` | PK | Alert ID |
| `low_stock_alerts` | `branch_id` | `UUID` | FK -> `branches.id` | Branch |
| `low_stock_alerts` | `product_id` | `UUID` | FK -> `products.id` | Product |
| `low_stock_alerts` | `current_qty` | `INT` | NOT NULL | Qty when triggered |
| `low_stock_alerts` | `reorder_point` | `INT` | NOT NULL | Configured threshold |
| `low_stock_alerts` | `status` | `ENUM AlertStatus` | `'OPEN'` | `OPEN \| ACKNOWLEDGED \| RESOLVED` |
| `low_stock_alerts` | `triggered_at` | `TIMESTAMPTZ` | `now()` | First alert timestamp |
| `low_stock_alerts` | `resolved_at` | `TIMESTAMPTZ` | NULL | Timestamp when stock exceeded threshold |

*(Note: `stock_transfers` and `stock_transfer_items` track `from_branch_id`, `to_branch_id`, `transfer_number`, `status`, `created_by_id`, `received_by_id`, and per-SKU `quantity`.)*

### 3.5 `suppliers`, `purchase_orders`, `purchase_order_items`
| Table | Column | Type | Constraints / Default | Purpose |
|---|---|---|---|---|
| `suppliers` | `id` | `UUID` | PK | Supplier ID |
| `suppliers` | `organization_id` | `UUID` | FK -> `organizations.id` | Tenant scope |
| `suppliers` | `name` | `VARCHAR(140)` | NOT NULL | Vendor name |
| `suppliers` | `contact_person` | `VARCHAR(100)` | NULL | Account rep |
| `suppliers` | `email` | `VARCHAR(160)` | NULL | PO delivery email |
| `suppliers` | `phone` | `VARCHAR(30)` | NOT NULL | Primary phone |
| `suppliers` | `tax_id` | `VARCHAR(40)` | NULL | Vendor GSTIN/VAT |
| `suppliers` | `payment_terms_days` | `INT` | `30` | Net payment days |
| `purchase_orders` | `id` | `UUID` | PK | PO ID |
| `purchase_orders` | `organization_id` | `UUID` | FK -> `organizations.id` | Tenant scope |
| `purchase_orders` | `branch_id` | `UUID` | FK -> `branches.id` | Receiving branch |
| `purchase_orders` | `supplier_id` | `UUID` | FK -> `suppliers.id` | Vendor |
| `purchase_orders` | `po_number` | `VARCHAR(32)` | UNIQUE(`organization_id`, `po_number`) | e.g. `PO-2026-0018` |
| `purchase_orders` | `status` | `ENUM PoStatus` | `'DRAFT'` | `DRAFT \| ORDERED \| PARTIALLY_RECEIVED \| RECEIVED \| CANCELLED` |
| `purchase_orders` | `expected_date` | `DATE` | NULL | Expected delivery |
| `purchase_orders` | `subtotal_cents` | `INT` | NOT NULL | Sum of line pre-tax subtotals |
| `purchase_orders` | `tax_cents` | `INT` | NOT NULL | Sum of line input tax |
| `purchase_orders` | `total_cents` | `INT` | NOT NULL | Gross PO total |
| `purchase_order_items` | `id` | `UUID` | PK | PO line ID |
| `purchase_order_items` | `purchase_order_id` | `UUID` | FK -> `purchase_orders.id` | Parent PO |
| `purchase_order_items` | `product_id` | `UUID` | FK -> `products.id` | Ordered product |
| `purchase_order_items` | `ordered_qty` | `INT` | `CHECK > 0` | Units ordered |
| `purchase_order_items` | `received_qty` | `INT` | `0`, `CHECK <= ordered_qty` | Cumulative units received via GRNs |
| `purchase_order_items` | `unit_cost_cents` | `INT` | `CHECK >= 0` | Negotiated supplier unit price |
| `purchase_order_items` | `tax_rate_bps` | `INT` | `0` | Input tax slab |

### 3.6 `customers`, `sales`, `sale_items`, `sale_payments`, `audit_logs`
| Table | Column | Type | Constraints / Default | Purpose |
|---|---|---|---|---|
| `customers` | `id` | `UUID` | PK | Customer ID |
| `customers` | `organization_id` | `UUID` | FK -> `organizations.id` | Tenant scope |
| `customers` | `name` | `VARCHAR(140)` | NOT NULL | Full name or business name |
| `customers` | `phone` | `VARCHAR(30)` | UNIQUE(`organization_id`, `phone`) | Quick lookup at POS |
| `customers` | `email` | `VARCHAR(160)` | NULL | Digital invoice delivery |
| `customers` | `tax_id` | `VARCHAR(40)` | NULL | B2B customer GSTIN |
| `customers` | `loyalty_points` | `INT` | `0` | Accumulated reward points |
| `customers` | `credit_limit_cents` | `INT` | `0` | Max allowed credit tab |
| `customers` | `current_balance_cents` | `INT` | `0` | Outstanding amount owed |
| `sales` | `id` | `UUID` | PK | Sale / Invoice ID |
| `sales` | `organization_id` | `UUID` | FK -> `organizations.id` | Tenant scope |
| `sales` | `branch_id` | `UUID` | FK -> `branches.id` | Selling branch |
| `sales` | `cashier_id` | `UUID` | FK -> `users.id` | Operator |
| `sales` | `customer_id` | `UUID` | NULL, FK -> `customers.id` | Optional walk-in or registered customer |
| `sales` | `invoice_number` | `VARCHAR(36)` | UNIQUE(`organization_id`, `invoice_number`) | e.g. `HQ01-INV-2026-00042` |
| `sales` | `status` | `ENUM SaleStatus` | `'COMPLETED'` | `COMPLETED \| HELD \| VOIDED \| REFUNDED` |
| `sales` | `payment_method` | `ENUM PaymentMethod` | `'CASH'` | `CASH \| CARD \| UPI \| CREDIT \| SPLIT` |
| `sales` | `subtotal_cents` | `INT` | NOT NULL | Pre-discount, pre-tax or base subtotal |
| `sales` | `discount_cents` | `INT` | `0` | Total invoice + line discount |
| `sales` | `tax_cents` | `INT` | NOT NULL | Total tax collected |
| `sales` | `total_cents` | `INT` | NOT NULL | Final payable (`subtotal - discount + tax`) |
| `sales` | `paid_cents` | `INT` | NOT NULL | Total tendered |
| `sales` | `change_cents` | `INT` | `0` | Cash change returned |
| `sales` | `sold_at` | `TIMESTAMPTZ` | `now()` | Sale completion timestamp |
| `sale_items` | `id` | `UUID` | PK | Line item ID |
| `sale_items` | `sale_id` | `UUID` | FK -> `sales.id` | Parent sale |
| `sale_items` | `product_id` | `UUID` | FK -> `products.id` | Product sold |
| `sale_items` | `sku_snapshot` | `VARCHAR(64)` | NOT NULL | Preserved SKU on invoice |
| `sale_items` | `name_snapshot` | `VARCHAR(180)` | NOT NULL | Preserved product name on invoice |
| `sale_items` | `quantity` | `INT` | `CHECK > 0` | Units sold |
| `sale_items` | `unit_price_cents` | `INT` | NOT NULL | Unit selling price at checkout |
| `sale_items` | `cost_price_snapshot_cents` | `INT` | NOT NULL | Cost basis for historical margin reporting |
| `sale_items` | `discount_cents` | `INT` | `0` | Line-level discount |
| `sale_items` | `tax_rate_bps` | `INT` | NOT NULL | Tax slab at checkout |
| `sale_items` | `tax_cents` | `INT` | NOT NULL | Computed line tax |
| `sale_items` | `line_total_cents` | `INT` | NOT NULL | Line net total |
| `sale_payments` | `id` | `UUID` | PK | Tender line ID |
| `sale_payments` | `sale_id` | `UUID` | FK -> `sales.id` | Parent sale |
| `sale_payments` | `method` | `ENUM PaymentMethod` | NOT NULL | `CASH \| CARD \| UPI \| CREDIT` |
| `sale_payments` | `amount_cents` | `INT` | `CHECK > 0` | Tendered amount |
| `sale_payments` | `reference_code` | `VARCHAR(64)` | NULL | Card auth / UPI UTR reference |
| `audit_logs` | `id` | `UUID` | PK | Audit record ID |
| `audit_logs` | `organization_id` | `UUID` | FK -> `organizations.id` | Tenant scope |
| `audit_logs` | `branch_id` | `UUID` | NULL, FK -> `branches.id` | Branch context if applicable |
| `audit_logs` | `actor_id` | `UUID` | FK -> `users.id` | Performing user |
| `audit_logs` | `action` | `VARCHAR(64)` | NOT NULL | e.g. `SALE_VOID`, `STOCK_ADJUSTMENT`, `PRICE_UPDATE` |
| `audit_logs` | `entity_type` | `VARCHAR(48)` | NOT NULL | `Sale`, `Product`, `PurchaseOrder`, `BranchStock`, `User` |
| `audit_logs` | `entity_id` | `UUID` | NOT NULL | Affected entity UUID |
| `audit_logs` | `before_json` | `JSONB` | NULL | Prior state |
| `audit_logs` | `after_json` | `JSONB` | NULL | New state |
| `audit_logs` | `ip_address` | `VARCHAR(45)` | NULL | Client IP |
| `audit_logs` | `created_at` | `TIMESTAMPTZ` | `now()` | Event timestamp |

---

## 4. Indexing Strategy & Prisma 7 Configuration

### Prisma 7 `prisma.config.ts` & `schema.prisma`
```prisma
datasource db {
  provider = "postgresql"
}

generator client {
  provider = "prisma-client"
  output   = "../generated"
}
```
### Critical Indexes
- `products`: `@@unique([organizationId, sku])`, `@@unique([organizationId, barcode])`, `@@index([organizationId, categoryId, isActive])`
- `branch_stocks`: `@@unique([branchId, productId])`, `@@index([branchId, quantityOnHand])`
- `stock_movements`: `@@index([branchId, productId, createdAt(sort: Desc)])`, `@@index([referenceType, referenceId])`
- `sales`: `@@unique([organizationId, invoiceNumber])`, `@@index([branchId, status, soldAt(sort: Desc)])`, `@@index([customerId, soldAt(sort: Desc)])`
- `low_stock_alerts`: `@@index([branchId, status, triggeredAt(sort: Desc)])`
- `audit_logs`: `@@index([organizationId, entityType, createdAt(sort: Desc)])`, `@@index([branchId, createdAt(sort: Desc)])`

---

## 5. Seed Dataset Blueprint

Seed script (`prisma/seed.ts`) creates a realistic wholesale-retail hybrid **MetroMart Distribution & Retail**:
- **2 Branches:** `HQ01` ("Downtown Flagship Store") and `WH02` ("North Wholesale Depot").
- **5 Users:** Owner (`owner@stockledger.demo`), Branch Manager (`manager@stockledger.demo`), Cashier (`cashier@stockledger.demo`, PIN `1234`), Inventory Clerk (`clerk@stockledger.demo`), Accountant (`accountant@stockledger.demo`).
- **4 Categories & 15 Products:** Beverages, Packaged Foods, Electronics Accessories, Office Supplies with valid EAN-13 & Code128 barcodes and varying tax slabs (`500`, `1200`, `1800` bps).
- **3 Suppliers & 2 Purchase Orders:** 1 `ORDERED` PO awaiting delivery and 1 `RECEIVED` PO.
- **4 Customers:** Including 1 B2B wholesale account with GSTIN and credit limit (`$2,500.00`) and 3 retail loyalty customers.
- **6 Historical Sales + 3 Open Low-Stock Alerts + Audit Trail:** Populates branch KPI charts immediately on first login.
