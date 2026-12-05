# StockLedger POS — UI/UX & Design Specification

**Product:** StockLedger POS (`09-inventory-pos-system`)  
**Inspiration:** InRetail SaaS Dashboard, BissBill GST Billing, SBX WMS

---

## 1. Design Direction & Aesthetic Tokens

StockLedger POS balances **high-contrast financial clarity** for warehouse/back-office operators with **ultra-fast ergonomics** for POS cashiers under store lighting.

- **Theme Mode:** Crisp Light Surface (`#F8FAFC` app canvas, `#FFFFFF` elevated cards) paired with an authoritative **Deep Slate Rail (`#0F172A`)** for navigation and **Emerald/Teal Action Accents** (`#059669` primary POS Pay CTA, `#2563EB` secondary back-office actions).
- **Typography:**
  - **UI Sans:** `Inter` (`font-sans`) for crisp dense tables and labels.
  - **Tabular Numerals (`font-variant-numeric: tabular-nums`):** Mandatory on every price, SKU stock count, tax amount, and invoice column so numbers align vertically.
  - **Monospace (`JetBrains Mono`):** For SKUs, barcodes, invoice numbers, and bin locations.
- **Semantic Status Colors (WCAG AA >= 4.5:1 text contrast):**
  - `IN_STOCK / COMPLETED / RECEIVED`: `#047857` text on `#ECFDF5` pill
  - `LOW_STOCK / PARTIALLY_RECEIVED / HELD`: `#B45309` text on `#FFFBEB` pill
  - `OUT_OF_STOCK / VOIDED / CANCELLED`: `#B91C1C` text on `#FEF2F2` pill
  - `IN_TRANSIT / ORDERED`: `#1D4ED8` text on `#EFF6FF` pill

---

## 2. Responsive Layout & Navigation Shell

### Desktop & Tablet Landscape (`>= 1024px`)
- **Left Navigation Sidebar (`240px`, collapsible to `72px` icon rail on POS Register view):**
  - Brand Header (`StockLedger POS`) + **Active Branch Switcher Dropdown** (displays branch code badge e.g. `HQ01` + live status dot).
  - Primary Groups:
    - *Operations:* `POS Register`, `Sales & Invoices`
    - *Inventory:* `Products & Barcodes`, `Stock & Movements`, `Transfers`, `Low-Stock Alerts` (live count badge)
    - *Supply & CRM:* `Purchase Orders`, `Suppliers`, `Customers`
    - *Governance:* `Reports`, `Staff & Branches`, `Audit Logs`
- **Top Utility Bar (`56px`):** Quick global SKU/Invoice search (`Ctrl+K`), active branch indicator, low-stock notification bell, cashier lock PIN button, and user profile menu.

### Tablet Portrait (`768px - 1023px`) & Mobile (`< 768px`)
- Sidebar converts to a slide-over drawer; POS Register switches from 60/40 split pane to full-width catalog grid with a sticky bottom Cart Summary bar (`View Cart (4 items) - $48.20`) opening a full-height checkout sheet.
- **Flutter Mobile Companion (`mobile/`):** Bottom navigation bar with 3 tabs: `Scan` (live camera scanner), `Catalog & Stock` (searchable SKU list), and `Alerts` (low-stock action feed).

---

## 3. Screen-by-Screen Blueprint

### Screen 1: Login & Branch Selection (`/login`)
- Split layout: clean sign-in card with email, password, and one-click **Demo Role Quick-Fill Pills** (`Owner`, `Branch Manager`, `Cashier`, `Inventory Clerk`, `Accountant`) for portfolio evaluation without friction, plus clear inline error banner on failed auth.

### Screen 2: Executive & Branch Dashboard (`/dashboard`)
- **Row 1 (4 KPI Cards):** Today's Revenue (`+12.4% vs yesterday`), Gross Margin %, Invoices Count, Open Low-Stock Alerts (clickable to `/alerts`).
- **Row 2 (8/4 Split):** Recharts Area/Bar chart of 14-day Sales vs COGS; Right panel showing **Payment Method Split** (Cash / Card / UPI / Credit) and **Branch Stock Valuation**.
- **Row 3 (6/6 Split):** Recent Invoices table (with 1-click PDF download icon) and Critical Low-Stock Alerts list (with 1-click **Draft PO** CTA).

### Screen 3: POS Register (`/pos`) — Keyboard-First Split Workspace
- **Left Pane (~60%):**
  - Sticky **Barcode / Search Bar** (`F2` focus) + **Camera Scan Trigger Button** (opens ZXing webcam modal) + **USB Wedge Ready Indicator**.
  - Category filter chips (`All`, `Beverages`, `Packaged Foods`, `Electronics`, `Office`).
  - Dense 3–4 column Product Tile Grid showing product name, SKU, selling price, and live color-coded branch stock badge (`24 in stock`). Zero-stock tiles are visually muted and disabled when `allow_negative_stock = false`.
- **Right Pane (~40%):**
  - Customer selector pill (`Walk-in Customer` or search/add customer) + **Held Carts Badge (`F9`)**.
  - Scrollable Cart Line-Item list: `- / qty / +` stepper, inline discount override (`%` or `$`), line tax indicator, delete trash button.
  - Totals Footer (`aria-live="polite"`): Subtotal, Discount, Tax Breakdown, **Grand Total** (`28px` bold tabular).
  - Action Bar: `Hold Cart (F8)` | `Clear` | **`Pay & Invoice (F12)`** (Emerald CTA).
- **Checkout Modal:** Tender tabs (`Cash`, `Card`, `UPI`, `Credit`, `Split`), quick cash denomination pills (`$10`, `$20`, `$50`, `$100`, `Exact`), real-time Change Due calculation, and Post-Sale Success Sheet with **Download Tax Invoice PDF** and **Start Next Sale (`Enter`)**.

### Screen 4: Products & Barcode Studio (`/products`)
- Filterable Data Table (SKU, Barcode, Name, Category, Cost, Selling Price, Tax Slab, Branch Stock, Status) + **Bulk CSV Import** modal + **Create/Edit Product** slide-over drawer.
- **Barcode Sticker Generator Modal:** Renders crisp Code128 or EAN-13 SVG preview via `jsbarcode`, lets operator choose sticker count (`1` to `30`) and label fields (Name + Price + SKU), and triggers clean `@media print` A4/thermal print layout.

### Screen 5: Inventory Movements & Inter-Branch Transfers (`/inventory`)
- **Tabs:**
  1. `Branch Stock Matrix`: View quantities, bin locations (`A2-S1`), edit `reorder_point` / `reorder_qty`, and trigger `Stock In` / `Stock Out` / `Cycle Adjustment` modal (requiring reason).
  2. `Stock Ledger`: Chronological audit of every `SALE`, `PURCHASE_RECEIPT`, `ADJUSTMENT`, `TRANSFER_OUT`, `TRANSFER_IN` with `qty_delta` and `balance_after`.
  3. `Branch Transfers`: Create transfer from Source Branch -> Destination Branch; destination clerk clicks **Confirm Receipt** to close `IN_TRANSIT`.

### Screen 6: Purchase Orders & Receiving (`/purchases`)
- Status Tabs (`All`, `Draft`, `Ordered`, `Partially Received`, `Received`).
- PO Detail View with line items, supplier contact card, **Download PO PDF**, **Mark Ordered**, and **Receive Goods (GRN)** drawer allowing per-line received quantity input and optional cost update.

### Screen 7: Sales Invoices, Customers, Reports & Audit Logs
- `/sales`: Invoice history table with payment method filter, **View Receipt**, **Download Invoice PDF**, and **Void/Refund** modal (Manager/Owner PIN confirmation).
- `/customers`: Customer directory with credit limit meter, outstanding balance badge, loyalty points, and **Record Repayment** modal.
- `/reports`: Date-range picker + branch selector + Sales Trend chart + Top SKUs table + Stock Valuation summary + **Export CSV** buttons.
- `/audit-logs`: Filterable immutable change inspector showing expandable JSON diff (`Before` vs `After`) for price, stock, void, and role events.

---

## 4. Loading, Empty, Error & Accessibility Standards

- **Loading States:** Skeleton loaders matching exact card/table row geometry; inline button spinners during POS checkout & PDF streaming (`disabled` to prevent double-submit).
- **Empty States:** Contextual illustrations + single primary action (e.g., *"No open low-stock alerts in HQ01 — all SKUs are above reorder thresholds."*).
- **Error States:** Inline form field validation messages, toast notifications on API errors (`409 INSUFFICIENT_STOCK` names the offending SKU & available quantity), and React ErrorBoundary fallback with retry.
- **Accessibility (WCAG 2.1 AA):**
  - POS keyboard map documented via `Shift+?` shortcut overlay (`F2` Search, `F8` Hold Cart, `F9` Recall Cart, `F12` Checkout, `Esc` Close Modal).
  - Visible focus rings (`focus-visible:ring-2 focus-visible:ring-emerald-600`), `44x44px` minimum touch targets on POS grid tiles and quantity steppers, and semantic `<main>`, `<nav>`, `<table>` markup.
