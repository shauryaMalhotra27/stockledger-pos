# StockLedger POS — API Specification

**Base URL:** `/api/v1`  
**Swagger / OpenAPI:** `GET /api/docs`  
**Content-Type:** `application/json` (except `GET /*/pdf` returning `application/pdf` and `GET /reports/export` returning `text/csv`)

---

## 1. Authentication, Headers & Standard Errors

### Required Headers
- `Authorization: Bearer <access_token>` — Required on all endpoints except `/auth/login`, `/auth/refresh`, and `/health`.
- `X-Branch-Id: <branch_uuid>` — Required on branch-scoped endpoints (POS checkout, inventory movements, low-stock alerts, purchase order receipts, branch sales reports). Validated against user's `UserBranchAccess` unless role is `OWNER` or `ACCOUNTANT`.

### Standard Error Envelope
```json
{
  "statusCode": 409,
  "error": "INSUFFICIENT_STOCK",
  "message": "Insufficient stock for SKU COF-ESP-500 at branch HQ01 (available: 2, requested: 5)",
  "details": {
    "productId": "7a8b9c10-...",
    "sku": "COF-ESP-500",
    "availableQty": 2,
    "requestedQty": 5
  },
  "timestamp": "2026-11-27T10:55:12.400Z",
  "path": "/api/v1/sales"
}
```

| HTTP Status | Code | Meaning |
|---|---|---|
| `400` | `VALIDATION_ERROR` | DTO / Zod validation failed (`forbidNonWhitelisted`) |
| `401` | `UNAUTHORIZED` | Missing, expired, or invalid JWT / refresh token |
| `403` | `FORBIDDEN_BRANCH` / `FORBIDDEN_ROLE` | User role or branch assignment denies operation |
| `404` | `NOT_FOUND` | Resource ID or barcode does not exist in tenant |
| `409` | `CONFLICT` / `INSUFFICIENT_STOCK` / `DUPLICATE_SKU` | Stock race condition, invalid PO transition, or unique key violation |
| `429` | `RATE_LIMITED` | Exceeded `@nestjs/throttler` window |

---

## 2. Endpoints Overview

### 2.1 Health & Auth (`/auth`)
| Method | Path | Auth / Role | Description |
|---|---|---|---|
| `GET` | `/health` | Public | Returns DB (`pglite`/`postgres`) and Cache (`redis`/`memory`) status |
| `POST` | `/auth/login` | Public (10 req/min) | Authenticate email + password -> access token, refresh token, user + branches |
| `POST` | `/auth/refresh` | Public | Rotate refresh token -> new access + refresh token pair |
| `POST` | `/auth/logout` | Authenticated | Revoke current refresh token |
| `POST` | `/auth/verify-pin` | Authenticated | Verify 4-6 digit POS lock PIN / Manager override PIN |
| `GET` | `/auth/me` | Authenticated | Get active profile, permissions, and assigned branches |

#### Example: `POST /api/v1/auth/login`
**Request:**
```json
{
  "email": "cashier@stockledger.demo",
  "password": "Password123!"
}
```
**Response (`200 OK`):**
```json
{
  "accessToken": "eyJhbGciOiJIUzI1NiIs...",
  "refreshToken": "sl_rt_9f83a10e2d...",
  "expiresInSeconds": 900,
  "user": {
    "id": "u-cashier-01",
    "organizationId": "org-metromart",
    "email": "cashier@stockledger.demo",
    "fullName": "Maya Lin",
    "role": "CASHIER",
    "branches": [
      { "id": "br-hq01", "code": "HQ01", "name": "Downtown Flagship Store", "isDefault": true }
    ]
  }
}
```

### 2.2 Branches & Staff (`/branches`, `/users`)
| Method | Path | Role | Description |
|---|---|---|---|
| `GET` | `/branches` | Any Authenticated | List branches accessible to current user |
| `POST` | `/branches` | `OWNER` | Create new store/warehouse branch |
| `PATCH` | `/branches/:id` | `OWNER` | Update branch info or deactivate |
| `GET` | `/users` | `OWNER`, `MANAGER` | List staff & their branch assignments |
| `POST` | `/users` | `OWNER`, `MANAGER` | Create staff account & assign branches |
| `PATCH` | `/users/:id` | `OWNER`, `MANAGER` | Update role, active status, or branch access |

### 2.3 Catalog, Categories & Barcodes (`/categories`, `/products`)
| Method | Path | Role | Description |
|---|---|---|---|
| `GET` | `/categories` | Any Authenticated | Tree/flat list of product categories |
| `POST` | `/categories` | `OWNER`, `MANAGER`, `INVENTORY_CLERK` | Create category |
| `GET` | `/products` | Any Authenticated | Paginated product search (`q`, `categoryId`, `lowStockOnly`, `branchId`) |
| `GET` | `/products/barcode/:code` | Any Authenticated + Branch | Instant barcode/SKU lookup returning product + active branch stock |
| `POST` | `/products` | `OWNER`, `MANAGER`, `INVENTORY_CLERK` | Create product (auto-generates EAN-13 if `barcode` omitted) + init branch stocks |
| `PATCH` | `/products/:id` | `OWNER`, `MANAGER`, `INVENTORY_CLERK` | Update product pricing/tax/metadata (writes `AuditLog`) |
| `POST` | `/products/import` | `OWNER`, `MANAGER` | Bulk CSV product & opening stock import |

#### Example: `GET /api/v1/products/barcode/8901058000123` (with `X-Branch-Id: br-hq01`)
**Response (`200 OK`):**
```json
{
  "id": "prod-cof-500",
  "sku": "COF-ESP-500",
  "barcode": "8901058000123",
  "barcodeFormat": "EAN13",
  "name": "Artisan Espresso Beans 500g",
  "unit": "PACK",
  "costPriceCents": 850,
  "sellingPriceCents": 1499,
  "taxRateBps": 500,
  "category": { "id": "cat-bev", "name": "Beverages" },
  "branchStock": {
    "branchId": "br-hq01",
    "quantityOnHand": 24,
    "reorderPoint": 15,
    "binLocation": "A2-S1"
  }
}
```

### 2.4 Inventory, Stock Movements, Transfers & Alerts (`/inventory`)
| Method | Path | Role | Description |
|---|---|---|---|
| `GET` | `/inventory/stock` | Any Authenticated + Branch | Branch stock matrix with valuation and reorder status |
| `GET` | `/inventory/products/:productId/branches` | Any Authenticated | Cross-branch stock availability (used by Flutter companion & store transfers) |
| `GET` | `/inventory/movements` | `OWNER`, `MANAGER`, `INVENTORY_CLERK`, `ACCOUNTANT` | Filterable movement ledger (`productId`, `type`, `from`, `to`) |
| `POST` | `/inventory/movements` | `OWNER`, `MANAGER`, `INVENTORY_CLERK` | Record `STOCK_IN`, `STOCK_OUT`, or cycle `ADJUSTMENT` with mandatory reason |
| `GET` | `/inventory/transfers` | `OWNER`, `MANAGER`, `INVENTORY_CLERK` | List inter-branch transfers |
| `POST` | `/inventory/transfers` | `OWNER`, `MANAGER`, `INVENTORY_CLERK` | Initiate transfer (`IN_TRANSIT`, deducts source branch) |
| `POST` | `/inventory/transfers/:id/receive` | `OWNER`, `MANAGER`, `INVENTORY_CLERK` | Confirm receipt at destination branch (`RECEIVED`, credits destination branch) |
| `GET` | `/inventory/alerts` | `OWNER`, `MANAGER`, `INVENTORY_CLERK` | List `OPEN` / `ACKNOWLEDGED` low-stock alerts |
| `PATCH` | `/inventory/alerts/:id` | `OWNER`, `MANAGER`, `INVENTORY_CLERK` | Acknowledge alert |

#### Example: `POST /api/v1/inventory/movements`
**Request:**
```json
{
  "productId": "prod-cof-500",
  "type": "ADJUSTMENT",
  "qtyDelta": -2,
  "reason": "Damaged packaging discovered during shelf count"
}
```
**Response (`201 Created`):**
```json
{
  "movementId": "mov-9182...",
  "productId": "prod-cof-500",
  "branchId": "br-hq01",
  "type": "ADJUSTMENT",
  "qtyDelta": -2,
  "balanceAfter": 22,
  "reason": "Damaged packaging discovered during shelf count",
  "createdAt": "2026-11-27T11:02:00.000Z"
}
```

### 2.5 Point of Sale & PDF Invoices (`/sales`)
| Method | Path | Role | Description |
|---|---|---|---|
| `GET` | `/sales` | Authenticated + Branch | List sales/invoices (`status`, `from`, `to`, `cashierId`, `q`) |
| `GET` | `/sales/:id` | Authenticated + Branch | Full sale detail with items, payments, and customer snapshot |
| `POST` | `/sales` | `OWNER`, `MANAGER`, `CASHIER` + Branch | Complete POS sale or park `HELD` cart |
| `POST` | `/sales/:id/complete` | `OWNER`, `MANAGER`, `CASHIER` + Branch | Resume and complete a `HELD` sale |
| `POST` | `/sales/:id/void` | `OWNER`, `MANAGER` + Branch | Void/refund sale and reverse branch stock |
| `GET` | `/sales/:id/invoice.pdf` | `OWNER`, `MANAGER`, `CASHIER`, `ACCOUNTANT` | Stream generated A4 Tax Invoice PDF |

#### Example: `POST /api/v1/sales` (Split Payment POS Checkout)
**Request:**
```json
{
  "status": "COMPLETED",
  "customerId": "cust-acme-01",
  "discountCents": 100,
  "notes": "Counter #1 walk-in",
  "items": [
    {
      "productId": "prod-cof-500",
      "quantity": 2,
      "discountCents": 0
    }
  ],
  "payments": [
    { "method": "CASH", "amountCents": 2000 },
    { "method": "UPI", "amountCents": 1048, "referenceCode": "UPI4928172" }
  ]
}
```
**Response (`201 Created`):**
```json
{
  "id": "sale-8812...",
  "invoiceNumber": "HQ01-INV-2026-00042",
  "status": "COMPLETED",
  "paymentMethod": "SPLIT",
  "subtotalCents": 2998,
  "discountCents": 100,
  "taxCents": 150,
  "totalCents": 3048,
  "paidCents": 3048,
  "changeCents": 0,
  "soldAt": "2026-11-27T11:05:31.120Z",
  "invoicePdfUrl": "/api/v1/sales/sale-8812.../invoice.pdf",
  "items": [
    {
      "productId": "prod-cof-500",
      "skuSnapshot": "COF-ESP-500",
      "nameSnapshot": "Artisan Espresso Beans 500g",
      "quantity": 2,
      "unitPriceCents": 1499,
      "taxRateBps": 500,
      "taxCents": 150,
      "lineTotalCents": 3148
    }
  ]
}
```

### 2.6 Suppliers & Purchase Orders (`/suppliers`, `/purchase-orders`)
| Method | Path | Role | Description |
|---|---|---|---|
| `GET` | `/suppliers` | `OWNER`, `MANAGER`, `INVENTORY_CLERK`, `ACCOUNTANT` | List active/all suppliers |
| `POST` | `/suppliers` | `OWNER`, `MANAGER` | Create supplier |
| `PATCH` | `/suppliers/:id` | `OWNER`, `MANAGER` | Update supplier payment terms / tax ID |
| `GET` | `/purchase-orders` | `OWNER`, `MANAGER`, `INVENTORY_CLERK`, `ACCOUNTANT` | List POs by branch & status |
| `POST` | `/purchase-orders` | `OWNER`, `MANAGER`, `INVENTORY_CLERK` | Create Draft/Ordered PO |
| `POST` | `/purchase-orders/:id/order` | `OWNER`, `MANAGER` | Transition `DRAFT` -> `ORDERED` |
| `POST` | `/purchase-orders/:id/receive` | `OWNER`, `MANAGER`, `INVENTORY_CLERK` | Record GRN partial/full receipt & increment `BranchStock` |
| `POST` | `/purchase-orders/:id/cancel` | `OWNER`, `MANAGER` | Cancel `DRAFT` or `ORDERED` PO |
| `GET` | `/purchase-orders/:id/pdf` | `OWNER`, `MANAGER`, `INVENTORY_CLERK`, `ACCOUNTANT` | Download supplier PO PDF |

#### Example: `POST /api/v1/purchase-orders/:id/receive`
**Request:**
```json
{
  "items": [
    { "purchaseOrderItemId": "poi-01", "receivedNowQty": 40 }
  ],
  "updateWeightedAvgCost": true,
  "notes": "Delivered via BlueDart AWB #BD9912"
}
```
**Response (`200 OK`):**
```json
{
  "id": "po-2026-0018",
  "poNumber": "PO-2026-0018",
  "status": "PARTIALLY_RECEIVED",
  "receivedItemsCount": 1,
  "stockMovementsCreated": 1,
  "resolvedAlertsCount": 1
}
```

### 2.7 Customers, Reports & Audit Logs (`/customers`, `/reports`, `/audit-logs`)
| Method | Path | Role | Description |
|---|---|---|---|
| `GET` | `/customers` | `OWNER`, `MANAGER`, `CASHIER`, `ACCOUNTANT` | Search customers by name/phone |
| `POST` | `/customers` | `OWNER`, `MANAGER`, `CASHIER` | Register retail/B2B customer |
| `PATCH` | `/customers/:id` | `OWNER`, `MANAGER` | Edit credit limit or GSTIN |
| `POST` | `/customers/:id/payments` | `OWNER`, `MANAGER`, `CASHIER` | Record credit tab repayment |
| `GET` | `/reports/summary` | `OWNER`, `MANAGER`, `ACCOUNTANT` | KPIs: gross sales, net sales, COGS, gross margin, tax collected, alert counts |
| `GET` | `/reports/sales-series` | `OWNER`, `MANAGER`, `ACCOUNTANT` | Daily/weekly revenue & transaction count series |
| `GET` | `/reports/top-products` | `OWNER`, `MANAGER`, `ACCOUNTANT` | Top SKUs by units and revenue |
| `GET` | `/reports/valuation` | `OWNER`, `MANAGER`, `INVENTORY_CLERK`, `ACCOUNTANT` | Inventory cost value vs retail value by category/branch |
| `GET` | `/reports/export` | `OWNER`, `MANAGER`, `ACCOUNTANT` | Download CSV (`type=sales|movements|tax`) |
| `GET` | `/audit-logs` | `OWNER`, `MANAGER`, `ACCOUNTANT` | Paginated audit trail (`entityType`, `action`, `actorId`, `from`, `to`) |
