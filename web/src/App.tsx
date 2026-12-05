import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Barcode,
  Boxes,
  DollarSign,
  FileDown,
  LayoutDashboard,
  PackagePlus,
  ShoppingCart,
  Trash2,
} from 'lucide-react';
import { API_BASE, apiFetch, formatUsd } from './lib/api';
import { BarcodeSvg } from './components/BarcodeSvg';

type Tab = 'pos' | 'dashboard' | 'products' | 'inventory' | 'purchases' | 'sales';

export function App() {
  const [user, setUser] = useState<any>(() => {
    const raw = window.localStorage.getItem('stockledger_user');
    return raw ? JSON.parse(raw) : null;
  });
  const [branchId, setBranchId] = useState<string>(() => window.localStorage.getItem('stockledger_branch') || '');
  const [tab, setTab] = useState<Tab>('pos');

  const [email, setEmail] = useState('owner@stockledger.demo');
  const [password, setPassword] = useState('DemoUser123!');
  const [authError, setAuthError] = useState('');

  const [products, setProducts] = useState<any[]>([]);
  const [sales, setSales] = useState<any[]>([]);
  const [alerts, setAlerts] = useState<any[]>([]);
  const [posList, setPosList] = useState<any[]>([]);
  const [summary, setSummary] = useState<any>(null);

  const [scanCode, setScanCode] = useState('');
  const [cart, setCart] = useState<Array<{ product: any; quantity: number }>>([]);
  const [tenderMethod, setTenderMethod] = useState<'CASH' | 'CARD' | 'UPI'>('CARD');
  const [statusBanner, setStatusBanner] = useState('');
  const [lastInvoice, setLastInvoice] = useState<any>(null);

  const loadWorkspace = async (activeBr?: string) => {
    const br = activeBr || branchId;
    if (!window.localStorage.getItem('stockledger_token')) return;
    const [prods, sls, alts, pos, sum] = await Promise.all([
      apiFetch<any[]>('/products', {}, br),
      apiFetch<any[]>('/sales', {}, br),
      apiFetch<any[]>('/inventory/alerts', {}, br),
      apiFetch<any[]>('/purchase-orders', {}, br),
      apiFetch('/reports/summary', {}, br),
    ]);
    setProducts(prods);
    setSales(sls);
    setAlerts(alts);
    setPosList(pos);
    setSummary(sum);
  };

  useEffect(() => {
    if (user) loadWorkspace();
  }, [user, branchId]);

  const loginWith = async (em: string, pw: string) => {
    setAuthError('');
    try {
      const res = await apiFetch('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: em, password: pw }),
      });
      window.localStorage.setItem('stockledger_token', res.accessToken);
      window.localStorage.setItem('stockledger_user', JSON.stringify(res.user));
      const defBr = res.user.branches?.[0]?.id || '';
      window.localStorage.setItem('stockledger_branch', defBr);
      setBranchId(defBr);
      setUser(res.user);
    } catch (err: any) {
      setAuthError(err.message);
    }
  };

  const addToCart = (p: any) => {
    setStatusBanner('');
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.product.id === p.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + 1 };
        return next;
      }
      return [...prev, { product: p, quantity: 1 }];
    });
  };

  const handleScanLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scanCode.trim()) return;
    try {
      const found = await apiFetch(`/products/barcode/${encodeURIComponent(scanCode.trim())}`, {}, branchId);
      addToCart(found);
      setScanCode('');
      setStatusBanner(`Scanned SKU ${found.sku}`);
    } catch (err: any) {
      setStatusBanner(err.message);
    }
  };

  const subtotalCents = cart.reduce((s, i) => s + i.product.sellingPriceCents * i.quantity, 0);
  const taxCents = cart.reduce(
    (s, i) => s + Math.round((i.product.sellingPriceCents * i.quantity * i.product.taxRateBps) / 10000),
    0,
  );
  const grandTotalCents = subtotalCents + taxCents;

  const checkout = async () => {
    if (cart.length === 0) return;
    setStatusBanner('');
    try {
      const created = await apiFetch(
        '/sales',
        {
          method: 'POST',
          body: JSON.stringify({
            branchId,
            items: cart.map((c) => ({ productId: c.product.id, quantity: c.quantity })),
            payments: [{ method: tenderMethod, amountCents: grandTotalCents }],
          }),
        },
        branchId,
      );
      setLastInvoice(created);
      setCart([]);
      setStatusBanner(`Completed ${created.invoiceNumber}`);
      await loadWorkspace();
    } catch (err: any) {
      setStatusBanner(err.message);
    }
  };

  const downloadInvoicePdf = async (saleId: string, invoiceNumber: string) => {
    const token = window.localStorage.getItem('stockledger_token');
    const res = await fetch(`${API_BASE}/sales/${saleId}/invoice.pdf`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${invoiceNumber}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const receivePo = async (po: any) => {
    await apiFetch(
      `/purchase-orders/${po.id}/receive`,
      {
        method: 'POST',
        body: JSON.stringify({
          items: po.items.map((line: any) => ({
            purchaseOrderItemId: line.id,
            receivedNowQty: line.orderedQty - line.receivedQty,
          })),
        }),
      },
      branchId,
    );
    await loadWorkspace();
  };

  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-[#F8FAFC]">
        <div className="w-full max-w-md bg-white rounded-2xl border border-[#E2E8F0] p-8 space-y-5 shadow-sm">
          <div>
            <div className="text-xs font-mono uppercase font-bold text-[#059669]">StockLedger POS v1.0</div>
            <h1 className="text-2xl font-bold mt-1">Sign In to Register &amp; ERP</h1>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              loginWith(email, password);
            }}
            className="space-y-3"
          >
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] text-sm"
            />
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] text-sm"
            />
            {authError && <div className="p-3 rounded-lg bg-[#FEF2F2] text-[#B91C1C] text-xs">{authError}</div>}
            <button type="submit" className="w-full py-3 rounded-xl bg-[#059669] text-white font-semibold">
              Open POS Terminal
            </button>
          </form>
          <div className="grid grid-cols-2 gap-2 pt-3 border-t border-[#E2E8F0]">
            <button
              type="button"
              onClick={() => loginWith('owner@stockledger.demo', 'DemoUser123!')}
              className="py-2 rounded-lg bg-[#0F172A] text-white text-xs font-semibold"
            >
              Owner Demo
            </button>
            <button
              type="button"
              onClick={() => loginWith('cashier@stockledger.demo', 'DemoUser123!')}
              className="py-2 rounded-lg border border-[#E2E8F0] text-xs font-semibold"
            >
              Cashier Demo
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex bg-[#F8FAFC]">
      <aside className="w-60 bg-[#0F172A] text-white p-4 flex flex-col justify-between shrink-0">
        <div className="space-y-6">
          <div>
            <div className="font-bold text-lg tracking-tight">StockLedger POS</div>
            <select
              value={branchId}
              onChange={(e) => {
                setBranchId(e.target.value);
                window.localStorage.setItem('stockledger_branch', e.target.value);
              }}
              aria-label="Active Branch"
              className="mt-2 w-full px-2.5 py-1.5 rounded-lg bg-[#1E293B] border border-[#334155] text-xs font-mono"
            >
              {(user.branches || []).map((br: any) => (
                <option key={br.id} value={br.id}>
                  {br.code} — {br.name}
                </option>
              ))}
            </select>
          </div>

          <nav className="space-y-1 text-sm">
            {[
              { id: 'pos', label: 'POS Register', icon: ShoppingCart },
              { id: 'dashboard', label: 'Executive KPIs', icon: LayoutDashboard },
              { id: 'products', label: 'SKUs & Barcodes', icon: Barcode },
              { id: 'inventory', label: `Alerts (${alerts.length})`, icon: AlertTriangle },
              { id: 'purchases', label: 'Purchase Orders', icon: PackagePlus },
              { id: 'sales', label: 'Sales & Invoices', icon: DollarSign },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id as Tab)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-left ${
                    tab === item.id ? 'bg-[#059669] text-white font-semibold' : 'text-white/75 hover:bg-white/10'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <button
          type="button"
          onClick={() => {
            window.localStorage.removeItem('stockledger_token');
            window.localStorage.removeItem('stockledger_user');
            setUser(null);
          }}
          className="text-xs text-white/60 hover:text-white text-left px-3 py-2"
        >
          Sign out ({user.fullName})
        </button>
      </aside>

      <main className="flex-1 p-6 space-y-6 overflow-y-auto">
        {tab === 'pos' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 space-y-4">
              <form onSubmit={handleScanLookup} className="flex gap-2">
                <input
                  value={scanCode}
                  onChange={(e) => setScanCode(e.target.value)}
                  placeholder="Scan EAN-13 barcode or enter SKU (e.g. 8901058000123)..."
                  className="flex-1 px-4 py-2.5 rounded-xl border border-[#CBD5E1] bg-white text-sm font-mono"
                />
                <button type="submit" className="px-4 py-2.5 rounded-xl bg-[#0F172A] text-white text-sm font-semibold">
                  Scan / Add
                </button>
              </form>

              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                {products.map((p) => {
                  const qty = p.branchStock?.quantityOnHand ?? 0;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      disabled={qty <= 0}
                      onClick={() => addToCart(p)}
                      className="p-4 rounded-xl bg-white border border-[#E2E8F0] hover:border-[#059669] text-left flex flex-col justify-between gap-3 disabled:opacity-40"
                    >
                      <div>
                        <div className="text-[11px] font-mono text-[#64748B]">{p.sku}</div>
                        <div className="font-semibold text-sm mt-0.5 line-clamp-2">{p.name}</div>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-bold tabular-nums">{formatUsd(p.sellingPriceCents)}</span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                            qty <= (p.branchStock?.reorderPoint ?? 10)
                              ? 'bg-[#FFFBEB] text-[#B45309]'
                              : 'bg-[#ECFDF5] text-[#047857]'
                          }`}
                        >
                          {qty} left
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-5 bg-white rounded-2xl border border-[#E2E8F0] p-6 space-y-5 h-fit">
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-lg">Active POS Ticket</h2>
                {statusBanner && <span className="text-xs font-semibold text-[#059669]">{statusBanner}</span>}
              </div>

              {cart.length === 0 ? (
                <div className="py-10 text-center text-sm text-[#64748B]">Scan a barcode or click any SKU tile to begin.</div>
              ) : (
                <div className="space-y-3">
                  {cart.map((line) => (
                    <div key={line.product.id} className="flex items-center justify-between text-sm py-2 border-b border-[#F1F5F9]">
                      <div>
                        <div className="font-semibold">{line.product.name}</div>
                        <div className="text-xs font-mono text-[#64748B]">
                          {line.quantity} × {formatUsd(line.product.sellingPriceCents)}
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-mono font-bold tabular-nums">
                          {formatUsd(line.product.sellingPriceCents * line.quantity)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setCart((c) => c.filter((x) => x.product.id !== line.product.id))}
                          className="text-[#94A3B8] hover:text-[#DC2626]"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-2 pt-3 border-t border-[#E2E8F0] text-sm">
                <div className="flex justify-between">
                  <span className="text-[#64748B]">Subtotal</span>
                  <span className="font-mono tabular-nums">{formatUsd(subtotalCents)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#64748B]">Tax</span>
                  <span className="font-mono tabular-nums">{formatUsd(taxCents)}</span>
                </div>
                <div className="flex justify-between font-bold text-xl pt-2">
                  <span>Grand Total</span>
                  <span className="font-mono tabular-nums text-[#059669]">{formatUsd(grandTotalCents)}</span>
                </div>
              </div>

              <div className="flex gap-2">
                {(['CARD', 'CASH', 'UPI'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setTenderMethod(m)}
                    className={`flex-1 py-2 rounded-lg text-xs font-semibold border ${
                      tenderMethod === m ? 'border-[#059669] bg-[#ECFDF5] text-[#047857]' : 'border-[#E2E8F0]'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>

              <button
                type="button"
                disabled={cart.length === 0}
                onClick={checkout}
                className="w-full py-3.5 rounded-xl bg-[#059669] text-white font-bold hover:bg-[#047857] disabled:opacity-40"
              >
                Pay &amp; Issue Tax Invoice
              </button>

              {lastInvoice && (
                <div className="p-3 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] flex items-center justify-between text-xs">
                  <span className="font-mono font-semibold text-[#065F46]">{lastInvoice.invoiceNumber}</span>
                  <button
                    type="button"
                    onClick={() => downloadInvoicePdf(lastInvoice.id, lastInvoice.invoiceNumber)}
                    className="flex items-center gap-1 font-semibold text-[#047857] hover:underline"
                  >
                    <FileDown className="w-3.5 h-3.5" /> Tax PDF
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'dashboard' && summary && (
          <div className="space-y-6">
            <h1 className="text-2xl font-bold">Executive Branch KPIs</h1>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
              <div className="p-5 rounded-2xl bg-white border border-[#E2E8F0]">
                <div className="text-xs text-[#64748B]">Branch Sales Revenue</div>
                <div className="text-2xl font-mono font-bold mt-1">{formatUsd(summary.grossSalesCents)}</div>
              </div>
              <div className="p-5 rounded-2xl bg-white border border-[#E2E8F0]">
                <div className="text-xs text-[#64748B]">Gross Margin</div>
                <div className="text-2xl font-mono font-bold mt-1 text-[#059669]">{summary.grossMarginPct}%</div>
              </div>
              <div className="p-5 rounded-2xl bg-white border border-[#E2E8F0]">
                <div className="text-xs text-[#64748B]">Inventory Cost Valuation</div>
                <div className="text-2xl font-mono font-bold mt-1">{formatUsd(summary.inventoryCostValuationCents)}</div>
              </div>
              <div className="p-5 rounded-2xl bg-white border border-[#E2E8F0]">
                <div className="text-xs text-[#64748B]">Open Low-Stock Alerts</div>
                <div className="text-2xl font-mono font-bold mt-1 text-[#B45309]">{summary.openLowStockAlerts}</div>
              </div>
            </div>
          </div>
        )}

        {tab === 'products' && (
          <div className="space-y-4">
            <h1 className="text-2xl font-bold">SKU Catalog &amp; EAN-13 Barcode Stickers</h1>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {products.map((p) => (
                <div key={p.id} className="p-5 rounded-2xl bg-white border border-[#E2E8F0] space-y-3">
                  <div>
                    <div className="font-mono text-xs text-[#64748B]">{p.sku}</div>
                    <div className="font-bold">{p.name}</div>
                    <div className="text-sm font-mono font-semibold text-[#059669]">{formatUsd(p.sellingPriceCents)}</div>
                  </div>
                  <BarcodeSvg value={p.barcode} label={p.sku} />
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'inventory' && (
          <div className="space-y-4">
            <h1 className="text-2xl font-bold">Low-Stock Reorder Alerts</h1>
            {alerts.length === 0 ? (
              <div className="p-6 rounded-2xl bg-white border border-[#E2E8F0] text-sm text-[#059669]">
                Zero open reorder alerts on this branch.
              </div>
            ) : (
              alerts.map((a) => (
                <div key={a.id} className="p-5 rounded-2xl bg-white border border-[#E2E8F0] flex items-center justify-between">
                  <div>
                    <div className="font-bold">{a.product.name}</div>
                    <div className="text-xs font-mono text-[#B45309]">
                      On Hand: {a.currentQty} · Reorder Threshold: {a.reorderPoint}
                    </div>
                  </div>
                  <Boxes className="w-5 h-5 text-[#B45309]" />
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'purchases' && (
          <div className="space-y-4">
            <h1 className="text-2xl font-bold">Supplier Purchase Orders &amp; GRN</h1>
            {posList.map((po) => (
              <div key={po.id} className="p-5 rounded-2xl bg-white border border-[#E2E8F0] flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="font-mono font-bold">{po.poNumber}</div>
                  <div className="text-xs text-[#64748B]">
                    {po.supplier?.name} · Status: {po.status} · Total: {formatUsd(po.totalCents)}
                  </div>
                </div>
                {po.status !== 'RECEIVED' && (
                  <button
                    type="button"
                    onClick={() => receivePo(po)}
                    className="px-4 py-2 rounded-lg bg-[#2563EB] text-white text-xs font-semibold"
                  >
                    Receive Full GRN
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {tab === 'sales' && (
          <div className="space-y-4">
            <h1 className="text-2xl font-bold">POS Sales &amp; Tax Invoices</h1>
            <div className="bg-white rounded-2xl border border-[#E2E8F0] overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-xs uppercase text-[#64748B]">
                  <tr>
                    <th className="py-3 px-4">Invoice #</th>
                    <th className="py-3 px-4">Method</th>
                    <th className="py-3 px-4">Total</th>
                    <th className="py-3 px-4">Receipt PDF</th>
                  </tr>
                </thead>
                <tbody>
                  {sales.map((s) => (
                    <tr key={s.id} className="border-b border-[#F1F5F9]">
                      <td className="py-3 px-4 font-mono font-semibold">{s.invoiceNumber}</td>
                      <td className="py-3 px-4">{s.paymentMethod}</td>
                      <td className="py-3 px-4 font-mono tabular-nums">{formatUsd(s.totalCents)}</td>
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => downloadInvoicePdf(s.id, s.invoiceNumber)}
                          className="text-xs font-semibold text-[#2563EB] hover:underline"
                        >
                          Download PDF
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
export default App;
