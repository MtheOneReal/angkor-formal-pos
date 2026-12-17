// Tamper-proof record of every add / edit / delete in the important collections. Pure helpers (tested on their own).
// The Cloud Function trigger knows the signed-in person from Firebase itself, so nobody can fake who did it.

// Collections to watch. Left out on purpose: stock counts and daily totals (change on every sale), photos, and the logs themselves.
export const WATCHED = ['sales', 'returns', 'expenses', 'income', 'incomePending', 'attendance', 'shifts', 'transfers', 'approvals', 'customers', 'alterations', 'balances', 'balancePayments',
  'designs', 'items', 'costs', 'users', 'staffDirectory', 'stores', 'settings', 'expenseCategories', 'shareholders', 'capitalPayments', 'profitPayouts', 'profitCloses', 'brands', 'types', 'colours', 'stocktakes'];

const HIDE = /secret|token|password|pin|hash|photo|selfie|image|signature/i;
const clip = (v) => { if (v === undefined) return null; const s = typeof v === 'string' ? v : JSON.stringify(v); return s && s.length > 160 ? `${s.slice(0, 157)}...` : s; };

export function diffFields(before, after) {
  const keys = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]); const out = [];
  for (const k of keys) {
    const b = before ? before[k] : undefined; const a = after ? after[k] : undefined;
    if (JSON.stringify(b) === JSON.stringify(a)) continue;
    out.push(HIDE.test(k) ? { f: k, b: b === undefined ? null : '[hidden]', a: a === undefined ? null : '[hidden]' } : { f: k, b: clip(b), a: clip(a) });
  }
  return out.slice(0, 25);
}

const money = (c) => `$${(Number(c) / 100).toFixed(2)}`;
export function summarize(col, d) {
  if (!d) return col;
  const parts = [d.name || d.title || d.category || d.code || d.customerName || d.receiptNo || ''];
  for (const k of ['amountCents', 'totalCents', 'salesCents', 'paidCents']) if (d[k] !== undefined && d[k] !== null) { parts.push(money(d[k])); break; }
  if (d.date) parts.push(d.date); if (d.status) parts.push(String(d.status));
  return parts.filter(Boolean).join(' · ').slice(0, 140);
}

// Turns one Firestore change into a log entry, or null when it is not worth logging.
export function describeChange({ col, id, before, after, authType, authId, ts }) {
  const action = !before && after ? 'create' : before && !after ? 'delete' : 'update';
  if (col === 'incomePending' && action === 'create') return null;                 // the bot creates these; only people's decisions are logged
  const changes = action === 'update' ? diffFields(before, after) : [];
  if (action === 'update' && !changes.length) return null;
  const d = after || before || {};
  return { ts, col, docId: String(id), action, userId: authId || '', authType: authType || '', storeId: d.storeId ?? d.store_id ?? null, summary: summarize(col, d), changes };
}
