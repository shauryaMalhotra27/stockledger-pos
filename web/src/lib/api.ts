export const API_BASE = import.meta.env.VITE_API_URL || 'http://127.0.0.1:4009/api/v1';

export function formatUsd(cents: number) {
  return `$${(cents / 100).toFixed(2)}`;
}

export async function apiFetch<T = any>(path: string, init: RequestInit = {}, branchId?: string): Promise<T> {
  const headers = new Headers(init.headers || {});
  if (!headers.has('Content-Type') && init.body) headers.set('Content-Type', 'application/json');
  const token = window.localStorage.getItem('stockledger_token');
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const activeBranch = branchId || window.localStorage.getItem('stockledger_branch');
  if (activeBranch) headers.set('X-Branch-Id', activeBranch);

  const res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  if (!res.ok) {
    let msg = `API Error (${res.status})`;
    try {
      const data = await res.json();
      msg = data.message || data.error || msg;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  return res.json();
}
