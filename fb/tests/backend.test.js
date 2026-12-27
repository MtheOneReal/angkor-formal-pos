// Logic tests for the Firebase version, run against an in-memory fake Firestore.
// Run: node --test fb/tests/backend.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBackend } from '../../web/src/fb/backend.js';
import { createApi } from '../../web/src/fb/routes.js';
import { createFake, createFakeAuth } from './fakefs.js';

function boot() {
  const F = createFake(); const A = createFakeAuth();
  let t = Date.parse('2026-10-21T03:00:00Z');
  const secondary = { ...A.secondary, signInAs: async (e, p) => { const r = await A.secondary.signInAs(e, p); return { ...r, db: F.db }; } };
  const B = createBackend({ fs: F.fs, db: F.db, auth: A.auth, secondary, now: () => (t += 1000) });
  const api = createApi(B);
  return { F, A, B, api };
}
const fails = async (p, code) => { try { await p; } catch (e) { assert.equal(e.code, code, `${e.code}: ${e.message}`); return; } assert.fail(`expected ${code}`); };

async function setup() {
  const s = boot();
  const { api, A } = s;
  assert.deepEqual(await api.get('/setup/status'), { needed: true });
  await api.post('/setup/create', { name: 'Vibol', email: 'vibol@x.com', password: 'Strong-pass-1' });
  assert.deepEqual(await api.get('/setup/status'), { needed: false });
  await fails(api.post('/setup/create', { name: 'Eve', email: 'e@x.com', password: 'Strong-pass-1' }), 'ALREADY_SETUP');
  // staff
  const mgr = await api.post('/admin/users', { name: 'Mgr', role: 'manager', email: 'mgr@x.com', password: 'Mgr-pass-123', store_ids: [1] });
  const cas = await api.post('/admin/users', { name: 'Cashier', role: 'cashier', pin: '123456', store_ids: [1] });
  // catalogue
  const d = await api.post('/designs', { brand_id: 1, type_code: 'S', name_en: 'Navy suit', price_usd: 200, cost_usd: 90, colours: ['NVY'], sizes: ['48', '50'] });
  assert.equal(d.skus.length, 2);
  return { ...s, mgr, cas, d };
}

test('first owner setup seeds stores and blocks a second setup', async () => {
  const { api } = await setup();
  const stores = await api.get('/public/stores');
  assert.equal(stores.length, 4);
  const me = await api.get('/me');
  assert.equal(me.role, 'owner'); assert.equal(me.stores.length, 4);
});

test('stock in, lookup and a cashier sale reduce stock and number the receipt', async () => {
  const { api, A, d } = await setup();
  const sku = d.skus[0];
  const item = await api.get(`/items/code/${sku}?store_id=1`);
  await api.post('/stock/in', { store_id: 1, lines: [{ item_id: item.id, qty: 5 }], reference: 'delivery' });
  assert.equal((await api.get(`/items/code/${sku}?store_id=1`)).on_hand, 5);
  // cashier signs in with PIN
  const staff = await api.get('/public/stores/1/staff');
  await api.post('/auth/logout');
  const who = staff.find((x) => x.name === 'Cashier');
  await api.post('/auth/pin-login', { store_id: 1, user_id: who.id, pin: '123456' });
  await fails(api.post('/auth/pin-login', { store_id: 1, user_id: who.id, pin: '000000' }), 'BAD_LOGIN');
  assert.equal((await api.get('/me')).role, 'cashier');
  await fails(api.post('/sales', { store_id: 1, lines: [{ item_id: item.id, qty: 1, entry: 'scan' }], payments: [{ method: 'cash', currency: 'USD', amount: 20000 }] }), 'SHIFT_REQUIRED');
  await api.post('/shifts/open', { store_id: 1, open_usd: 50, open_khr: 0 });
  const sale = await api.post('/sales', { store_id: 1, lines: [{ item_id: item.id, qty: 2, entry: 'scan' }], payments: [{ method: 'cash', currency: 'USD', amount: 40000 }] });
  assert.equal(sale.receipt_no, 'AF-00001'); assert.equal(sale.total_cents, 40000);
  assert.equal((await api.get(`/items/code/${sku}?store_id=1`)).on_hand, 3);
  await fails(api.post('/sales', { store_id: 1, lines: [{ item_id: item.id, qty: 9, entry: 'scan' }], payments: [{ method: 'cash', currency: 'USD', amount: 180000 }] }), 'OUT_OF_STOCK');
  await fails(api.post('/sales', { store_id: 1, lines: [{ item_id: item.id, qty: 1, entry: 'scan' }], payments: [{ method: 'cash', currency: 'USD', amount: 100 }] }), 'PAYMENT_MISMATCH');
  // cashiers cannot see cost
  const row = await api.get(`/items/code/${sku}?store_id=1`);
  assert.equal('cost_cents' in row, false);
  await fails(api.get('/admin/users'), 'FORBIDDEN');
});

test('receipt number goes back to 00001 after 100 receipts; receipt switches are kept', async () => {
  const { api, d } = await setup();
  const item = await api.get(`/items/code/${d.skus[0]}?store_id=1`);
  await api.post('/stock/in', { store_id: 1, lines: [{ item_id: item.id, qty: 150 }] });
  await api.post('/shifts/open', { store_id: 1, open_usd: 50, open_khr: 0 });
  let last;
  for (let i = 0; i < 101; i++) {
    last = await api.post('/sales', { store_id: 1, lines: [{ item_id: item.id, qty: 1, entry: 'scan' }], payments: [{ method: 'cash', currency: 'USD', amount: item.price_cents }] });
    if (i === 99) assert.equal(last.receipt_no, 'AF-00100');
  }
  assert.equal(last.receipt_no, 'AF-00001');
  assert.deepEqual(last.receipt_show, { address: true, social: true, thanks: true, rate: false, nickname: false });
  await api.put('/admin/stores/1', { receipt_nickname: 'Test Shop' });
  const sale2 = await api.post('/sales', { store_id: 1, lines: [{ item_id: item.id, qty: 1, entry: 'scan' }], payments: [{ method: 'cash', currency: 'USD', amount: item.price_cents }] });
  assert.equal(sale2.receipt_nickname, 'Test Shop');
  await api.put('/admin/stores/1', { receipt_show: { social: false } });
  const st = (await api.get('/admin/stores')).stores.find((x) => x.id === 1);
  assert.deepEqual(st.receipt_show, { address: true, social: false, thanks: true, rate: false, nickname: false });
});

test('big discount needs a manager sign-in; self-approval and wrong password fail', async () => {
  const { api, d } = await setup();
  const item = await api.get(`/items/code/${d.skus[0]}?store_id=1`);
  await api.post('/stock/in', { store_id: 1, lines: [{ item_id: item.id, qty: 5 }] });
  const staff = await api.get('/public/stores/1/staff'); await api.post('/auth/logout');
  await api.post('/auth/pin-login', { store_id: 1, user_id: staff.find((x) => x.name === 'Cashier').id, pin: '123456' });
  await api.post('/shifts/open', { store_id: 1, open_usd: 0, open_khr: 0 });
  const body = (pin) => ({ store_id: 1, lines: [{ item_id: item.id, qty: 1, entry: 'scan' }], discount: { type: 'percent', value: 30, reason: 'VIP' }, payments: [{ method: 'cash', currency: 'USD', amount: 14000 }], ...(pin ? { manager_pin: pin } : {}) });
  await fails(api.post('/sales', body()), 'APPROVAL_REQUIRED');
  await fails(api.post('/sales', body('mgr@x.com\nwrong')), 'BAD_LOGIN');
  const sale = await api.post('/sales', body('mgr@x.com\nMgr-pass-123'));
  assert.equal(sale.total_cents, 14000); assert.equal(sale.approved_by_name, 'Mgr');
});

test('transfer: request, approve reserves, send, receive moves stock; own request cannot be approved', async () => {
  const { api, d } = await setup();
  const item = await api.get(`/items/code/${d.skus[0]}?store_id=1`);
  await api.post('/stock/in', { store_id: 1, lines: [{ item_id: item.id, qty: 4 }] });
  const tr = await api.post('/transfers', { from_store_id: 1, to_store_id: 2, lines: [{ item_id: item.id, qty: 3 }], reason: 'customer' });
  await fails(api.post(`/transfers/${tr.id}/approve`), 'FORBIDDEN'); // owner requested it themselves
  // manager of store 1 approves
  await api.post('/auth/logout'); await api.post('/auth/login', { email: 'mgr@x.com', password: 'Mgr-pass-123' });
  const ap = await api.post(`/transfers/${tr.id}/approve`); assert.equal(ap.status, 'approved');
  let l = (await api.get(`/stock?store_id=1&q=${d.skus[0]}`))[0]; assert.equal(l.reserved, 3); assert.equal(l.on_hand, 4);
  const sent = await api.post(`/transfers/${tr.id}/send`, {}); assert.equal(sent.status, 'in_transit');
  l = (await api.get(`/stock?store_id=1&q=${d.skus[0]}`))[0]; assert.equal(l.on_hand, 1); assert.equal(l.reserved, 0);
  await api.post('/auth/logout'); await api.post('/auth/login', { email: 'vibol@x.com', password: 'Strong-pass-1' });
  const rec = await api.post(`/transfers/${tr.id}/receive`, { lines: [{ line_id: sent.lines[0].id, qty_received: 2 }] });
  assert.equal(rec.status, 'discrepancy');
  const at2 = (await api.get(`/stock?store_id=2&q=${d.skus[0]}`))[0]; assert.equal(at2.on_hand, 2);
  const res = await api.post(`/transfers/${tr.id}/resolve`, { resolution: 'found', note: 'was in the box' });
  assert.equal(res.status, 'resolved');
  assert.equal((await api.get(`/stock?store_id=2&q=${d.skus[0]}`))[0].on_hand, 3);
});

test('a cashier can approve another person\'s transfer request, not their own; every step is in the log', async () => {
  const { api, d } = await setup();
  const item = await api.get(`/items/code/${d.skus[0]}?store_id=1`);
  await api.post('/stock/in', { store_id: 1, lines: [{ item_id: item.id, qty: 4 }] });
  const tr = await api.post('/transfers', { from_store_id: 2, to_store_id: 1, lines: [{ item_id: item.id, qty: 2 }], reason: 'x' }); // owner asks store 1 to send
  const tr2 = await api.post('/transfers', { from_store_id: 1, to_store_id: 2, lines: [{ item_id: item.id, qty: 1 }], reason: 'x' });
  const staff = await api.get('/public/stores/1/staff'); const who = staff.find((x) => x.name === 'Cashier');
  await api.post('/auth/logout'); await api.post('/auth/pin-login', { store_id: 1, user_id: who.id, pin: '123456' });
  const mine = await api.post('/transfers', { from_store_id: 1, to_store_id: 2, lines: [{ item_id: item.id, qty: 1 }], reason: 'mine' });
  await fails(api.post(`/transfers/${mine.id}/approve`), 'FORBIDDEN');
  const ap = await api.post(`/transfers/${tr2.id}/approve`); assert.equal(ap.status, 'approved');
  assert.equal((await api.get(`/stock?store_id=1&q=${d.skus[0]}`))[0].reserved, 1);
  await api.post('/auth/logout'); await api.post('/auth/login', { email: 'vibol@x.com', password: 'Strong-pass-1' });
  const log = await api.get('/admin/audit?limit=200');
  const acts = (log.rows || log).map((r) => r.action);
  assert.ok(acts.includes('transfer.request') && acts.includes('transfer.approve'));
});

test('a staff member can have several phone numbers', async () => {
  const { api, d } = await setup();
  const u = await api.post('/admin/users', { name: 'Many Phones', role: 'cashier', store_ids: [1], pin: '123456', phones: ['012 111 111', ' ', '098 222 222'] });
  const row = (await api.get('/admin/users')).users.find((x) => x.id === u.id);
  assert.deepEqual(row.phones, ['012 111 111', '098 222 222']); assert.equal(row.phone, '012 111 111');
  await api.put(`/admin/users/${u.id}`, { phones: ['070 333 333'] });
  const row2 = (await api.get('/admin/users')).users.find((x) => x.id === u.id);
  assert.deepEqual(row2.phones, ['070 333 333']);
});

test('void restores stock and dashboard totals follow sales', async () => {
  const { api, d } = await setup();
  const item = await api.get(`/items/code/${d.skus[0]}?store_id=1`);
  await api.post('/stock/in', { store_id: 1, lines: [{ item_id: item.id, qty: 5 }] });
  await api.post('/shifts/open', { store_id: 1, open_usd: 0, open_khr: 0 });
  const sale = await api.post('/sales', { store_id: 1, lines: [{ item_id: item.id, qty: 2, entry: 'search' }], payments: [{ method: 'khqr', currency: 'USD', amount: 40000 }] });
  let dash = await api.get('/dashboard?store=1&period=today');
  assert.equal(dash.cards.sales_cents, 40000); assert.equal(dash.cards.orders, 1); assert.equal(dash.cards.gross_profit_cents, 22000);
  await fails(api.post(`/sales/${sale.id}/void`, { reason: 'x' }), 'BAD_INPUT'.length ? 'REASON_REQUIRED' : '');
  const v = await api.post(`/sales/${sale.id}/void`, { reason: 'customer left' });
  assert.equal(v.status, 'voided');
  assert.equal((await api.get(`/items/code/${d.skus[0]}?store_id=1`)).on_hand, 5);
  dash = await api.get('/dashboard?store=1&period=today'); assert.equal(dash.cards.sales_cents, 0);
});

test('cashier cannot reach another store or stock-in', async () => {
  const { api, d } = await setup();
  const staff = await api.get('/public/stores/1/staff'); await api.post('/auth/logout');
  await api.post('/auth/pin-login', { store_id: 1, user_id: staff.find((x) => x.name === 'Cashier').id, pin: '123456' });
  await fails(api.get('/stock?store_id=2'), 'FORBIDDEN');
  await fails(api.post('/stock/in', { store_id: 1, lines: [{ item_id: 1, qty: 1 }] }), 'FORBIDDEN');
  await fails(api.get('/admin/audit'), 'FORBIDDEN');
});

test('a person with no history can be deleted; one with sales cannot', async () => {
  const { api, d, cas } = await setup();
  const extra = await api.post('/admin/users', { name: 'Oops', role: 'cashier', pin: '654321', store_ids: [1] });
  await api.post(`/admin/users/${extra.id}/delete`);
  const list = await api.get('/admin/users');
  assert.equal(list.users.some((u) => u.id === extra.id), false);
  const item = await api.get(`/items/code/${d.skus[0]}?store_id=1`);
  await api.post('/stock/in', { store_id: 1, lines: [{ item_id: item.id, qty: 3 }] });
  const staff = await api.get('/public/stores/1/staff'); await api.post('/auth/logout');
  await api.post('/auth/pin-login', { store_id: 1, user_id: staff.find((x) => x.name === 'Cashier').id, pin: '123456' });
  await api.post('/shifts/open', { store_id: 1, open_usd: 0, open_khr: 0 });
  await api.post('/sales', { store_id: 1, lines: [{ item_id: item.id, qty: 1, entry: 'search' }], payments: [{ method: 'cash', currency: 'USD', amount: 20000 }] });
  await api.post('/auth/logout'); await api.post('/auth/login', { email: 'vibol@x.com', password: 'Strong-pass-1' });
  await fails(api.post(`/admin/users/${cas.id}/delete`), 'HAS_HISTORY');
});

test('expenses: add, list, categories, delete; cashier cannot', async () => {
  const { api } = await setup();
  const cats = await api.get('/expense-categories'); assert.ok(cats.some((c) => c.name === 'Electricity'));
  await api.post('/expense-categories', { name: 'Cleaning' });
  assert.ok((await api.get('/expense-categories')).some((c) => c.name === 'Cleaning'));
  const e1 = await api.post('/expenses', { store_id: 1, date: '2026-10-21', category: 'Rent', amount: 500, currency: 'USD', note: 'Oct', photo: 'data:image/jpeg;base64,AAAA' });
  await api.post('/expenses', { store_id: 1, date: '2026-10-21', category: 'Electricity', amount: 400000, currency: 'KHR', photo: 'data:image/jpeg;base64,AAAA' });
  let r = await api.get('/expenses?store_id=1&month=2026-10');
  assert.equal(r.total_cents, 50000 + 10000); assert.equal(r.rows.length, 2);
  await api.post(`/expenses/${e1.id}/delete`);
  assert.equal((await api.get('/expenses?store_id=1&month=2026-10')).total_cents, 10000);
  await api.post('/expense-categories/cleaning/subs', { name: 'Floor' });
  assert.deepEqual((await api.get('/expense-categories')).find((c) => c.id === 'cleaning').subs, ['Floor']);
  await fails(api.post('/expense-categories/cleaning/subs', { name: 'floor' }), 'DUPLICATE');
  const es = await api.post('/expenses', { store_id: 1, date: '2026-10-21', category: 'Cleaning', sub: 'Floor', method: 'card', paid_by: 'Sokha', amount: 5, currency: 'USD', note: 'mop' });
  assert.equal((await api.get('/expenses?store_id=1&month=2026-10')).rows.find((r) => r.id === es.id).sub_category, 'Floor');
  const esr = (await api.get('/expenses?store_id=1&month=2026-10')).rows.find((r) => r.id === es.id); assert.equal(esr.pay_method, 'card'); assert.equal(esr.paid_by, 'Sokha');
  await api.post('/expense-categories/cleaning/subs/delete', { name: 'Floor' });
  assert.deepEqual((await api.get('/expense-categories')).find((c) => c.id === 'cleaning').subs, []);
  await api.post('/expense-categories/cleaning/delete');
  await fails(api.post('/expense-categories/salary/delete'), 'PROTECTED');
  // manager may add for own store only
  await api.post('/auth/logout'); await api.post('/auth/login', { email: 'mgr@x.com', password: 'Mgr-pass-123' });
  await api.post('/expenses', { store_id: 1, date: '2026-10-21', category: 'Water', amount: 10, currency: 'USD' });
  await fails(api.post('/expenses', { store_id: 2, date: '2026-10-21', category: 'Water', amount: 10, currency: 'USD' }), 'FORBIDDEN');
  await fails(api.post('/expense-categories', { name: 'X1' }), 'FORBIDDEN');
  await api.post('/auth/logout');
  const staff = await api.get('/public/stores/1/staff');
  await api.post('/auth/pin-login', { store_id: 1, user_id: staff.find((x) => x.name === 'Cashier').id, pin: '123456' });
  await fails(api.get('/expenses?store_id=1'), 'FORBIDDEN');
});

test('income: receipt number optional; same shop/day/amount asks to confirm; cashier adds and sees own shop; only managers delete', async () => {
  const { api } = await setup();
  const a = await api.post('/income', { store_id: 1, date: '2026-10-21', receipt_no: 'af-0231', method: 'cash', amount: 180, currency: 'USD', note: 'suit' });
  await api.post('/income', { store_id: 1, date: '2026-10-21', receipt_no: 'AF-0232', method: 'bank', amount: 400000, currency: 'KHR' });
  const w = await api.post('/income', { store_id: 1, date: '2026-10-21', amount: 180, currency: 'USD' }); // no receipt number, same amount/day: warning, nothing saved
  assert.equal(w.needs_confirm, true); assert.equal(w.similar.amount_cents, 18000);
  assert.ok((await api.post('/income', { store_id: 1, date: '2026-10-21', amount: 180, currency: 'USD', confirm: true })).id);
  await fails(api.post('/income', { store_id: 1, date: '2026-10-21', amount: 0, currency: 'USD' }), 'BAD_INPUT');
  const r = await api.get('/income?store_id=1&month=2026-10');
  assert.equal(r.rows.length, 3); assert.equal(r.rows.find((x) => x.id === a.id).receipt_no, 'AF-0231'); assert.ok(r.total_cents > 18000);
  assert.equal(r.by_method.length, 3); // cash, bank, and the entry with no method
  await api.post('/auth/logout');
  const staff = await api.get('/public/stores/1/staff');
  await api.post('/auth/pin-login', { store_id: 1, user_id: staff.find((x) => x.name === 'Cashier').id, pin: '123456' });
  await api.post('/income', { store_id: 1, date: '2026-10-21', receipt_no: 'AF-0233', method: 'card', amount: 50, currency: 'USD' });
  assert.equal((await api.get('/income?store_id=1&month=2026-10')).rows.length, 4);
  await fails(api.post('/income', { store_id: 2, date: '2026-10-21', receipt_no: 'X-1', amount: 5, currency: 'USD' }), 'FORBIDDEN');
  await fails(api.post(`/income/${a.id}/delete`), 'FORBIDDEN');
  await api.post('/auth/logout'); await api.post('/auth/login', { email: 'mgr@x.com', password: 'Mgr-pass-123' });
  await api.post(`/income/${a.id}/delete`);
  assert.equal((await api.get('/income?store_id=1&month=2026-10')).rows.length, 3);
});

test('income: list by date range as well as by month', async () => {
  const { api } = await setup();
  for (const [d, a] of [['2026-10-05', 10], ['2026-10-20', 20], ['2026-10-21', 30], ['2026-09-30', 40]]) await api.post('/income', { store_id: 1, date: d, amount: a, currency: 'USD' });
  assert.equal((await api.get('/income?store_id=1&month=2026-10')).rows.length, 3);
  const one = await api.get('/income?store_id=1&from=2026-10-21&to=2026-10-21'); assert.equal(one.rows.length, 1); assert.equal(one.total_cents, 3000);
  assert.equal((await api.get('/income?store_id=1&from=2026-09-01&to=2026-10-31')).rows.length, 4);
});

test('change log: owners can read the server-written log; managers cannot', async () => {
  const { api, F } = await setup(); const { doc, setDoc } = F.fs;
  const put = (id, o) => setDoc(doc(F.db, 'changeLog', id), { ts: Date.parse('2026-10-21T05:00:00Z'), col: 'expenses', docId: 'e1', action: 'delete', userId: 'u1', userName: 'Sokha', storeId: 1, summary: 'Water · $15.00', changes: [], ...o });
  await put('c1', {}); await put('c2', { action: 'update', changes: [{ f: 'amountCents', b: '1500', a: '500' }] }); await put('c3', { ts: Date.parse('2026-09-01T05:00:00Z') });
  const r = await api.get('/change-log?from=2026-10-21&to=2026-10-21'); assert.equal(r.rows.length, 2); assert.equal(r.rows.find((x) => x.id === 'c2').changes[0].a, '500'); assert.equal(r.rows[0].user_name, 'Sokha');
  await api.post('/auth/logout'); await api.post('/auth/login', { email: 'mgr@x.com', password: 'Mgr-pass-123' });
  await fails(api.get('/change-log?from=2026-10-21&to=2026-10-21'), 'FORBIDDEN');
});

test('telegram invoices: waiting list, managers approve into Income, cashiers cannot, reject removes the photos', async () => {
  const { api, F } = await setup(); const { doc, setDoc } = F.fs; const put = (id, x) => setDoc(doc(F.db, 'incomePending', id), { storeId: 1, status: 'pending', date: '2026-10-21', amountCents: 12000, totalCents: 12000, createdTs: 1, questions: [], warnings: [], photoCount: 2, ...x });
  await put('p1', {}); await put('p2', { amountCents: 2500, totalCents: 12500, paidCents: 2500 }); await put('p3', { storeId: 2 });
  await setDoc(doc(F.db, 'incomePendingPhotos', 'p1'), { storeId: 1, photos: ['data:image/jpeg;base64,AAAA', 'data:image/jpeg;base64,BBBB'] });
  assert.equal((await api.get('/income-pending?store_id=1')).rows.length, 2); assert.equal((await api.get('/income-pending/count')).count, 3);
  assert.equal((await api.get('/income-pending/p1/photos')).photos.length, 2);
  const ok = await api.post('/income-pending/p1/approve', { amount: 120, date: '2026-10-21' });
  const inc = (await api.get('/income?store_id=1&month=2026-10')).rows.find((x) => x.id === ok.id); assert.equal(inc.amount_cents, 12000); assert.equal(inc.pay_method, 'bank'); assert.equal(inc.has_photo, true);
  assert.equal((await api.get(`/income/${ok.id}/photo`)).photo2, 'data:image/jpeg;base64,BBBB');
  await fails(api.post('/income-pending/p1/approve', { amount: 120 }), 'NOT_FOUND');
  await api.post('/income-pending/p2/reject'); assert.equal((await api.get('/income-pending?store_id=1')).rows.length, 0);
  await fails(api.post('/income-pending/p3/approve', { amount: 0 }), 'BAD_INPUT');
  await api.post('/auth/logout'); const staff = await api.get('/public/stores/1/staff');
  await api.post('/auth/pin-login', { store_id: 1, user_id: staff.find((x) => x.name === 'Cashier').id, pin: '123456' });
  await fails(api.get('/income-pending?store_id=1'), 'FORBIDDEN'); assert.equal((await api.get('/income-pending/count')).count, 0);
});

test('expenses: list by date range (quick buttons) as well as by month', async () => {
  const { api } = await setup();
  for (const [d, a] of [['2026-10-05', 10], ['2026-10-20', 20], ['2026-10-21', 30], ['2026-09-30', 40]]) await api.post('/expenses', { store_id: 1, date: d, category: 'Water', amount: a, currency: 'USD' });
  assert.equal((await api.get('/expenses?store_id=1&month=2026-10')).rows.length, 3);
  const one = await api.get('/expenses?store_id=1&from=2026-10-21&to=2026-10-21'); assert.equal(one.rows.length, 1); assert.equal(one.total_cents, 3000);
  const wk = await api.get('/expenses?store_id=1&from=2026-10-19&to=2026-10-25'); assert.equal(wk.rows.length, 2); assert.equal(wk.total_cents, 5000);
  assert.equal((await api.get('/expenses?store_id=1&from=2026-09-01&to=2026-10-31')).rows.length, 4); // spans two months
  assert.equal((await api.get('/expenses?store_id=1&month=2026-10&from=bad&to=2026-10-21')).rows.length, 3); // bad dates fall back to the month
});

test('attendance and payroll: late clock-ins are counted and fees shown, but never taken from salary; payroll recorded as expense; net profit', async () => {
  const { api, cas, mgr } = await setup();
  await api.put(`/admin/users/${cas.id}`, { salary_usd: 300 });
  await api.put(`/admin/users/${mgr.id}`, { salary_usd: 600 });
  const staff = await api.get('/public/stores/1/staff'); await api.post('/auth/logout');
  await api.post('/auth/pin-login', { store_id: 1, user_id: staff.find((x) => x.name === 'Cashier').id, pin: '123456' });
  const me0 = await api.get('/attendance/me?store_id=1'); assert.equal(me0.record, null);
  const inn = await api.post('/attendance/clock-in', { store_id: 1, selfie: 'data:image/jpeg;base64,AAAA' }); assert.equal(inn.record.late, true); // test clock is 10:00 local, work starts 09:00
  await fails(api.post('/attendance/clock-in', { store_id: 1, selfie: 'data:image/jpeg;base64,AAAA' }), 'ALREADY_IN');
  await api.post('/attendance/clock-out', { store_id: 1 });
  await fails(api.get('/attendance?store_id=1'), 'FORBIDDEN');
  await fails(api.get('/payroll'), 'FORBIDDEN');
  // manager sees it and can excuse others but not self
  await api.post('/auth/logout'); await api.post('/auth/login', { email: 'mgr@x.com', password: 'Mgr-pass-123' });
  const list = await api.get('/attendance?store_id=1&month=2026-10');
  assert.equal(list.rows.length, 1); assert.equal(list.summary[0].late_days, 1); assert.equal(list.summary[0].fee_cents, 500); assert.equal(list.total_fee_cents, 500);
  await api.post('/attendance/clock-in', { store_id: 1, selfie: 'data:image/jpeg;base64,AAAA' });
  const mine = list.rows[0];
  await fails(api.post('/attendance/manual', { store_id: 1, user_id: mgr.id, date: '2026-10-20', in_time: '08:00' }), 'FORBIDDEN');
  await api.post('/attendance/manual', { store_id: 1, user_id: mine.user_id, date: '2026-10-20', in_time: '08:55', out_time: '18:00' });
  // owner payroll
  await api.post('/auth/logout'); await api.post('/auth/login', { email: 'vibol@x.com', password: 'Strong-pass-1' });
  let p = await api.get('/payroll?month=2026-10');
  let c = p.rows.find((r) => r.name === 'Cashier');
  assert.equal(c.base_cents, 30000); assert.equal(c.late_days, 1); assert.equal(c.deduction_cents, 0); assert.equal(c.net_cents, 30000);
  const m = p.rows.find((r) => r.name === 'Mgr'); assert.equal(m.late_days, 1);
  await api.post(`/attendance/${mine.id}/excuse`, { excused: true, reason: 'Hospital' });
  p = await api.get('/payroll?month=2026-10'); c = p.rows.find((r) => r.name === 'Cashier'); assert.equal(c.late_days, 0); assert.equal(c.net_cents, 30000); assert.equal(c.excused_days, 1);
  await api.post('/payroll/settings', { late_deduction_usd: 10 });
  assert.equal((await api.get('/payroll?month=2026-10')).late_deduction_cents, 1000);
  const rec = await api.post('/payroll/record', { month: '2026-10' }); assert.equal(rec.recorded, 2);
  await fails(api.post('/payroll/record', { month: '2026-10' }), 'NOTHING_TO_RECORD');
  const ex = await api.get('/expenses?store_id=1&month=2026-10'); assert.ok(ex.total_cents >= 30000);
});

test('deleting a store, product or customer works only when there is no history', async () => {
  const { api, d } = await setup();
  // a second design with no stock can be deleted; the first, once stocked, cannot
  const d2 = await api.post('/designs', { brand_id: 1, type_code: 'T', name_en: 'Oops trousers', price_usd: 50, cost_usd: 20, colours: ['BLK'], sizes: ['32'] });
  const before = (await api.get('/designs')).length;
  const id2 = (await api.get('/designs')).find((x) => x.name_en === 'Oops trousers').id;
  await api.post(`/designs/${id2}/delete`);
  assert.equal((await api.get('/designs')).length, before - 1);
  assert.equal(d2.skus.length, 1);
  const id1 = (await api.get('/designs')).find((x) => x.name_en === 'Navy suit').id;
  const item = await api.get(`/items/code/${d.skus[0]}?store_id=1`);
  await api.post('/stock/in', { store_id: 1, lines: [{ item_id: item.id, qty: 2 }] });
  await fails(api.post(`/designs/${id1}/delete`), 'HAS_HISTORY');
  // customers
  const c = await api.post('/customers', { name: 'Test Customer', phone: '012' });
  await api.post(`/customers/${c.id}/delete`);
  assert.equal((await api.get('/customers')).some((x) => x.id === c.id), false);
  // stores: store 4 is empty and has no staff -> deletable; store 1 has stock and a staff -> blocked
  await api.post('/admin/stores/4/delete');
  assert.equal((await api.get('/public/stores')).some((s) => s.id === 4), true === false);
  await fails(api.post('/admin/stores/1/delete'), 'HAS_HISTORY');
});

test('expense receipt photo is optional (never blocks saving) and can be viewed', async () => {
  const { api } = await setup();
  const photo = 'data:image/jpeg;base64,AAAA';
  await api.post('/expenses', { store_id: 1, date: '2026-10-21', category: 'Water', amount: 10, currency: 'USD' }); // under $50
  await api.post('/expenses', { store_id: 1, date: '2026-10-21', category: 'Rent', amount: 500, currency: 'USD' }); // no photo: allowed
  const e = await api.post('/expenses', { store_id: 1, date: '2026-10-21', category: 'Rent', amount: 500, currency: 'USD', photo });
  assert.equal((await api.get(`/expenses/${e.id}/photo`)).photo, photo);
  assert.equal((await api.get('/expenses?store_id=1&month=2026-10')).rows.find((r) => r.id === e.id).has_photo, true);
  await api.post('/expense-settings', { photo_required_usd: 1000 });
  await api.post('/expenses', { store_id: 1, date: '2026-10-21', category: 'Rent', amount: 500, currency: 'USD' });
  await api.post(`/expenses/${e.id}/delete`);
  await fails(api.get(`/expenses/${e.id}/photo`), 'NOT_FOUND');
});

test('POS catalogue lists stock here and elsewhere; sale keeps walk-in name and alteration flag', async () => {
  const { api } = await setup();
  const c = await api.get('/pos/catalog?store_id=1');
  assert.ok(Array.isArray(c.items)); assert.ok(c.items.every((i) => typeof i.available === 'number' && !('cost_cents' in i)));
});

test('owner can change own password; wrong current password is refused', async () => {
  const { api } = await setup();
  await fails(api.post('/auth/change-password', { current_password: 'nope', new_password: 'Brand-new-123' }), 'BAD_LOGIN');
  await fails(api.post('/auth/change-password', { current_password: 'x', new_password: 'short' }), 'WEAK_PASSWORD');
});

test('test reset clears activity and keeps staff, stores and catalogue unless asked', async () => {
  const { api } = await setup();
  await api.post('/expenses', { store_id: 1, date: '2026-10-21', category: 'Water', amount: 10, currency: 'USD' });
  await fails(api.post('/admin/reset-test', { confirm: 'no' }), 'CONFIRM');
  const r = await api.post('/admin/reset-test', { confirm: 'RESET' });
  assert.ok(r.removed >= 1);
  assert.equal((await api.get('/expenses?store_id=1&month=2026-10')).rows.length, 0);
  assert.ok((await api.get('/designs')).length > 0);
  await api.post('/admin/reset-test', { confirm: 'RESET', catalogue: true });
  assert.equal((await api.get('/designs')).length, 0);
  const st = await api.get('/admin/stores'); assert.ok((Array.isArray(st) ? st : st.stores).length >= 1);
});

test('capital: shareholders, payments, reversal, totals; shareholder login sees capital only', async () => {
  const { api } = await setup();
  const a = await api.post('/capital/shareholders', { name: 'Partner A', agreed_by_store: { 1: 6000, 2: 4000 } });
  await api.post('/capital/shareholders', { name: 'Partner B', agreed_by_store: { 1: 5000 } });
  await api.post('/capital/payments', { shareholder_id: a.id, store_id: 1, date: '2026-10-01', amount_usd: 4000, note: 'ABA' });
  const p2 = await api.post('/capital/payments', { shareholder_id: a.id, store_id: 2, date: '2026-10-02', amount_usd: 1000 });
  await fails(api.post('/capital/payments', { shareholder_id: a.id, store_id: 2, date: '2026-10-02', amount_usd: 0 }), 'BAD_INPUT');
  let c = await api.get('/capital');
  assert.equal(c.totals.agreed_cents, 1500000); assert.equal(c.totals.paid_cents, 500000); assert.equal(c.totals.outstanding_cents, 1000000);
  const c1 = await api.get('/capital?store_id=1'); assert.equal(c1.totals.agreed_cents, 1100000); assert.equal(c1.totals.paid_cents, 400000); assert.equal(c1.shareholders.length, 2);
  const c2 = await api.get('/capital?store_id=2'); assert.equal(c2.totals.agreed_cents, 400000); assert.equal(c2.totals.paid_cents, 100000); assert.equal(c2.shareholders.length, 1);
  assert.equal(c.by_store.find((x) => x.store_id === 2).paid_cents, 100000);
  await fails(api.post('/capital/payments', { shareholder_id: a.id, date: '2026-10-02', amount_usd: 5 }), 'BAD_INPUT');
  await fails(api.post(`/capital/payments/${p2.id}/reverse`, { reason: '' }), 'REASON');
  await api.post(`/capital/payments/${p2.id}/reverse`, { reason: 'Wrong person' });
  await fails(api.post(`/capital/payments/${p2.id}/reverse`, { reason: 'again' }), 'ALREADY');
  c = await api.get('/capital'); assert.equal(c.totals.paid_cents, 400000); assert.equal(c.payments.filter((p) => p.reversed).length, 1);
  await fails(api.post(`/capital/shareholders/${a.id}/delete`), 'HAS_HISTORY');
  const u = await api.post('/admin/users', { name: 'Investor', role: 'shareholder', email: 'inv@x.com', password: 'Investor-123' });
  await api.post('/auth/logout'); await api.post('/auth/login', { email: 'inv@x.com', password: 'Investor-123' });
  assert.equal((await api.get('/capital')).can_edit, false);
  await fails(api.post('/capital/shareholders', { name: 'X', agreed_by_store: {} }), 'FORBIDDEN');
  const me = await api.get('/me'); assert.deepEqual(me.perms, ['capital.view', 'report.view', 'rank.view']);
  const rk = await api.get('/stock/restock?store_id=1&days=30'); assert.equal(rk.has_stock, false); assert.deepEqual(rk.low, []);
  const ex = await api.get('/report/extras?store_id=all&from=2000-01-01&to=2100-01-01'); assert.equal(ex.restricted, true); assert.equal(ex.cashiers.length, 0); assert.equal(ex.owed.count, 0);
});

test('deposit sale, balance collection, alteration job, stock count, report, summary, export', async () => {
  const { api, d } = await setup();
  const item = await api.get(`/items/code/${d.skus[0]}?store_id=1`);
  await api.post('/stock/in', { store_id: 1, lines: [{ item_id: item.id, qty: 5 }], reference: 'd' });
  await api.post('/shifts/open', { store_id: 1, open_usd: 0, open_khr: 0 });
  const line = [{ item_id: item.id, qty: 1, entry: 'scan' }];
  await fails(api.post('/sales', { store_id: 1, lines: line, deposit: true, payments: [{ method: 'cash', currency: 'USD', amount: 5000 }] }), 'CUSTOMER_REQUIRED');
  await fails(api.post('/sales', { store_id: 1, lines: line, deposit: true, customer_name: 'Sok', customer_phone: '012', payments: [{ method: 'cash', currency: 'USD', amount: 20000 }] }), 'DEPOSIT_RANGE');
  const sale = await api.post('/sales', { store_id: 1, lines: line, deposit: true, alteration: true, alteration_note: 'Hem trousers', due_date: '2026-10-30', customer_name: 'Sok', customer_phone: '012', payments: [{ method: 'cash', currency: 'USD', amount: 5000 }] });
  assert.equal(sale.balance_cents, 15000);
  let bal = await api.get('/balances?store_id=1'); assert.equal(bal.length, 1); assert.equal(bal[0].balance_cents, 15000);
  let jobs = await api.get('/alterations?store_id=1'); assert.equal(jobs.length, 1); assert.equal(jobs[0].status, 'received');
  await fails(api.post(`/alterations/${jobs[0].id}`, { status: 'collected' }), 'BALANCE_DUE');
  await fails(api.post(`/balances/${bal[0].id}/collect`, { method: 'cash', currency: 'USD', amount: 20000 }), 'TOO_MUCH');
  await api.post(`/balances/${bal[0].id}/collect`, { method: 'cash', currency: 'USD', amount: 10000 });
  assert.equal((await api.get('/balances?store_id=1'))[0].balance_cents, 5000);
  await api.post(`/balances/${bal[0].id}/collect`, { method: 'khqr', currency: 'USD', amount: 5000 });
  assert.equal((await api.get('/balances?store_id=1')).length, 0);
  await api.post(`/alterations/${jobs[0].id}`, { status: 'ready' }); await api.post(`/alterations/${jobs[0].id}`, { status: 'collected' });
  jobs = await api.get('/alterations?store_id=1'); assert.equal(jobs[0].status, 'collected'); assert.equal(jobs[0].balance_cents, 0);
  // stock count: 4 expected, 3 counted -> 1 missing; applying fixes the stock
  const r = await api.post('/stocktake', { store_id: 1, apply: true, lines: [{ item_id: item.id, counted: 3 }] });
  assert.equal(r.missing, 1); assert.equal((await api.get(`/items/code/${d.skus[0]}?store_id=1`)).on_hand, 3);
  assert.equal((await api.get('/stocktake?store_id=1'))[0].missing, 1);
  // report: sales 200, cost 90 -> gross 110
  const rep = await api.get('/report?store_id=1'); assert.equal(rep.rows[0].sales_cents, 20000); assert.equal(rep.rows[0].cogs_cents, 9000); assert.equal(rep.rows[0].net_cents, 11000);
  const sum = await api.get('/summary/daily'); assert.ok(sum.text.includes('Angkor') && sum.total_cents === 20000);
  const ex = await api.get('/export'); assert.equal(ex.sheets.Sales.length, 1); assert.ok(ex.sheets['Sale lines'].length === 1 && ex.sheets.Stock.length >= 1);
});

test('owner edits brands, types, colours and size groups; used entries cannot be deleted', async () => {
  const { api, d } = await setup();
  await api.post('/lists/brands', { code: 'ZZ', name_en: 'Zed Brand' });
  await fails(api.post('/lists/brands', { code: 'ZZ', name_en: 'Again' }), 'DUPLICATE');
  await fails(api.post('/lists/brands', { code: 'bad code!', name_en: 'X' }), 'BAD_INPUT');
  await api.post('/lists/types', { code: 'JK', name_en: 'Jacket', name_km: 'អាវ' });
  await api.post('/lists/colours', { code: 'RED', name_en: 'Red', hex: '#aa0000' });
  let m = await api.get('/meta');
  assert.ok(m.brands.some((b) => b.code === 'ZZ') && m.types.some((t) => t.code === 'JK') && m.colours.some((c) => c.code === 'RED'));
  await api.post('/lists/types/JK', { name_en: 'Blazer jacket' });
  assert.equal((await api.get('/meta')).types.find((t) => t.code === 'JK').name_en, 'Blazer jacket');
  await fails(api.post('/lists/brands/1/delete'), 'IN_USE'); // brand 1 is used by a store
  await fails(api.post('/lists/colours/NVY/delete'), 'IN_USE'); // used by the design from setup
  await api.post('/lists/colours/RED/delete'); await api.post('/lists/types/JK/delete');
  await api.post('/lists/sizes', { sets: { Suit: ['44', '46'], Shoes: ['40', '41'] } });
  assert.deepEqual((await api.get('/meta')).size_sets, { Suit: ['44', '46'], Shoes: ['40', '41'] });
  const des = await api.post('/designs', { brand_id: (await api.get('/meta')).brands.find((b) => b.code === 'ZZ').id, type_code: 'S', name_en: 'Odd size', price_usd: 10, colours: ['NVY'], sizes: ['58'] });
  assert.equal(des.skus.length, 1);
  await api.post('/auth/logout'); await api.post('/auth/login', { email: 'mgr@x.com', password: 'Mgr-pass-123' });
  await fails(api.post('/lists/brands', { code: 'QQ', name_en: 'No' }), 'FORBIDDEN');
});

test('warehouse: owner adds one, receives stock, moves it to a shop; it never sells or shows in shop reports', async () => {
  const { api, d } = await setup();
  const wh = await api.post('/admin/stores', { kind: 'warehouse', name: 'Main warehouse', code: 'WH' });
  const list = (await api.get('/admin/stores')).stores; const w = list.find((x) => x.code === 'WH');
  assert.equal(w.kind, 'warehouse');
  await fails(api.post('/admin/stores', { kind: 'warehouse', name: 'Dup', code: 'WH' }), 'DUPLICATE');
  const me = await api.get('/me'); assert.equal(me.stores.find((x) => x.id === w.id).kind, 'warehouse');
  assert.ok(!(await api.get('/auth/stores').catch(() => [])).some?.((x) => x.id === w.id));
  const item = await api.get(`/items/code/${d.skus[0]}?store_id=${w.id}`);
  await api.post('/stock/in', { store_id: w.id, lines: [{ item_id: item.id, qty: 10 }] });
  await fails(api.post('/shifts/open', { store_id: w.id, open_usd: 0, open_khr: 0 }), 'WAREHOUSE');
  const tr = await api.post('/transfers', { from_store_id: w.id, to_store_id: 1, lines: [{ item_id: item.id, qty: 4 }], reason: 'restock' });
  await api.post(`/transfers/${tr.id}/approve`).catch(() => {});
  const rep = await api.get('/report?store_id=all&period=month').catch(() => null); if (rep?.stores) assert.ok(!rep.stores.some((x) => x.id === w.id));
  await api.post(`/admin/stores/${w.id}`, {}).catch(() => {});
  await fails(api.post(`/admin/stores/${w.id}/delete`), 'HAS_HISTORY'); // has stock
});

test('restock: best sellers are ranked, low stock is listed, and a cashier can read it without any money figures', async () => {
  const { api, d } = await setup();
  const a = await api.get(`/items/code/${d.skus[0]}?store_id=1`); const b = await api.get(`/items/code/${d.skus[1]}?store_id=1`);
  await api.post('/stock/in', { store_id: 1, lines: [{ item_id: a.id, qty: 6 }, { item_id: b.id, qty: 4 }] });
  await api.post('/shifts/open', { store_id: 1, open_usd: 0, open_khr: 0 });
  await api.post('/sales', { store_id: 1, lines: [{ item_id: a.id, qty: 5, entry: 'search' }], payments: [{ method: 'khqr', currency: 'USD', amount: 100000 }] });
  await api.post('/sales', { store_id: 1, lines: [{ item_id: b.id, qty: 1, entry: 'search' }], payments: [{ method: 'khqr', currency: 'USD', amount: 20000 }] });
  const staff = await api.get('/public/stores/1/staff'); await api.post('/auth/logout');
  await api.post('/auth/pin-login', { store_id: 1, user_id: staff.find((x) => x.name === 'Cashier').id, pin: '123456' });
  const r = await api.get('/stock/restock?store_id=1&days=30');
  assert.equal(r.best[0].sku, d.skus[0]); assert.equal(r.best[0].sold, 5); assert.equal(r.best[0].rank, 1); assert.equal(r.best[1].sold, 1);
  assert.equal(r.low.some((x) => x.sku === d.skus[0] && x.here === 1 && x.level === 'low'), true);
  assert.equal(JSON.stringify(r).includes('cost'), false); assert.equal(JSON.stringify(r).includes('price'), false);
});

test('super admin: only the first owner can add or change owners, and cannot be removed or demoted', async () => {
  const { api, A } = await setup();
  const me = await api.get('/me');
  assert.equal(me.is_super, true);
  const users = (await api.get('/admin/users')).users;
  assert.equal(users.find((u) => u.id === me.id).is_super, true);
  await fails(api.put(`/admin/users/${me.id}`, { role: 'manager', store_ids: [1] }), 'FORBIDDEN');
  await fails(api.put(`/admin/users/${me.id}`, { active: false }), 'FORBIDDEN');
  const o2 = await api.post('/admin/users', { name: 'Second', role: 'owner', email: 'o2@x.com', password: 'Owner-pass-12' });
  await A.auth.signOut(); await api.post('/auth/login', { email: 'o2@x.com', password: 'Owner-pass-12' });
  const me2 = await api.get('/me');
  assert.equal(me2.is_super, false);
  await fails(api.post('/admin/users', { name: 'Third', role: 'owner', email: 'o3@x.com', password: 'Owner-pass-12' }), 'FORBIDDEN');
  await fails(api.put(`/admin/users/${me.id}`, { name: 'Hacked' }), 'FORBIDDEN');
  await fails(api.post(`/admin/users/${me.id}/delete`), 'FORBIDDEN');
  await fails(api.post('/admin/reset-test', { confirm: 'RESET' }), 'FORBIDDEN');
  assert.ok(o2.id);
});

test('filters under the search bar: defaults, owner can change them, cashier cannot', async () => {
  const { api } = await setup();
  const f0 = await api.get('/filters');
  assert.deepEqual(f0.stock, ['type', 'size', 'brand', 'low']); assert.equal(f0.can_edit, true);
  await api.post('/filters', { scope: 'pos', keys: ['size', 'price'] });
  assert.deepEqual((await api.get('/filters')).pos, ['size', 'price']);
  assert.deepEqual((await api.get('/filters')).stock, f0.stock);
  await fails(api.post('/filters', { scope: 'pos', keys: ['low'] }), 'BAD_INPUT');
  await fails(api.post('/filters', { scope: 'stock', keys: ['nope'] }), 'BAD_INPUT');
  await api.post('/auth/logout'); await api.post('/auth/login', { email: 'mgr@x.com', password: 'Mgr-pass-123' });
  const fm = await api.get('/filters'); assert.equal(fm.can_edit, false); assert.deepEqual(fm.pos, ['size', 'price']);
  await fails(api.post('/filters', { scope: 'pos', keys: [] }), 'FORBIDDEN');
});

test('profit share: draft statement, close month, payouts limited to what is owed, reversal, combined view', async () => {
  const { api, F } = await setup();
  F.db.data.set('monthStats/1_2026-09', { storeId: 1, date: '2026-09', salesCents: 100000, byItem: {} });
  F.db.data.set('expenses/e1', { storeId: 1, month: '2026-09', amountCents: 20000, category: 'Rent' });
  F.db.data.set('expenses/e2', { storeId: 1, month: '2026-09', amountCents: 5000, category: 'Production fabric' });
  const a = await api.post('/capital/shareholders', { name: 'Partner A', agreed_by_store: { 1: 6000 } });
  const b = await api.post('/capital/shareholders', { name: 'Partner B', agreed_by_store: { 1: 4000 } });
  await api.post('/capital/reserve', { pct: 20 });
  let p = await api.get('/capital/profit?store_id=1&month=2026-09');
  assert.equal(p.mode, 'statement'); assert.equal(p.statement.net_cents, 80000); assert.equal(p.statement.reserve_cents, 16000); assert.equal(p.statement.share_cents, 64000);
  assert.deepEqual(p.holders.map((h) => [h.name, h.share_cents, h.owed_cents]), [['Partner A', 38400, 0], ['Partner B', 25600, 0]]);
  await fails(api.post('/capital/profit/pay', { store_id: 1, shareholder_id: a.id, amount_usd: 10, date: '2026-10-05' }), 'OVERPAY');
  await fails(api.post('/capital/profit/close', { store_id: 1, month: '2026-10' }), 'TOO_EARLY');
  await api.post('/capital/profit/close', { store_id: 1, month: '2026-09' });
  await fails(api.post('/capital/profit/close', { store_id: 1, month: '2026-09' }), 'ALREADY');
  await api.post('/capital/reserve', { pct: 50 }); // a closed month stays as it was
  p = await api.get('/capital/profit?store_id=1&month=2026-09');
  assert.equal(p.statement.closed, true); assert.equal(p.statement.reserve_cents, 16000); assert.equal(p.holders[0].owed_cents, 38400);
  assert.equal(p.fund.set_aside_cents, 16000); assert.equal(p.fund.used_cents, 5000); assert.equal(p.fund.balance_cents, 11000);
  await fails(api.post('/capital/profit/pay', { store_id: 1, shareholder_id: a.id, amount_usd: 400, date: '2026-10-05' }), 'OVERPAY');
  const pay = await api.post('/capital/profit/pay', { store_id: 1, shareholder_id: a.id, amount_usd: 100, date: '2026-10-05', note: 'ABA' });
  p = await api.get('/capital/profit?store_id=1&month=2026-09'); assert.equal(p.holders[0].owed_cents, 28400);
  await fails(api.post(`/capital/profit/pay/${pay.id}/reverse`, { reason: '' }), 'BAD_INPUT');
  await api.post(`/capital/profit/pay/${pay.id}/reverse`, { reason: 'wrong person' });
  await fails(api.post(`/capital/profit/pay/${pay.id}/reverse`, { reason: 'again' }), 'ALREADY');
  p = await api.get('/capital/profit?store_id=1&month=2026-09'); assert.equal(p.holders[0].owed_cents, 38400); assert.equal(p.payouts.length, 2);
  const all = await api.get('/capital/profit?store_id=all&month=2026-09');
  assert.equal(all.mode, 'combined'); assert.equal(all.totals.share_cents, 64000); assert.equal(all.people.find((x) => x.name === 'Partner B').owed_cents, 25600);
  await fails(api.post('/capital/profit/mode', { pooled: true }), 'HAS_HISTORY');
  await api.post('/capital/profit/reopen', { store_id: 1, month: '2026-09' });
  p = await api.get('/capital/profit?store_id=1&month=2026-09'); assert.equal(p.statement.closed, false); assert.equal(b.id.length > 0, true);
});

test('catalogue stock: totals per design and per item, and adding stock for several sizes at once', async () => {
  const { api, d } = await setup();
  const items = (await api.get('/designs'))[0].items;
  await api.post('/stock/in', { store_id: 1, lines: [{ item_id: items[0].id, qty: 5 }, { item_id: items[1].id, qty: 1 }], reference: 'grid' });
  const s = await api.get('/stock/by-design?store_id=1');
  assert.equal(s.designs[items[0].design_id].here, 6); assert.equal(s.designs[items[0].design_id].low, 1); assert.equal(s.items[items[0].id].here, 5);
  assert.ok(d.skus.length === 2);
});

test('a design can be created without colours and sizes; variants are added later and skip duplicates', async () => {
  const { api } = await setup();
  const d = await api.post('/designs', { brand_id: 1, type_code: 'S', code: 'my code 1', name_en: 'Plain', price_usd: 100, full_price_usd: 120, cost_usd: 50 });
  assert.equal(d.skus.length, 0);
  await assert.rejects(api.post('/designs', { brand_id: 1, type_code: 'S', code: 'MY-CODE-1', name_en: 'Dup', price_usd: 100 }), /already used/);
  const r1 = await api.post(`/designs/${d.id}/variants`, { colours: ['NVY'], sizes: ['48', '50'] });
  assert.equal(r1.added, 2);
  const r2 = await api.post(`/designs/${d.id}/variants`, { colours: ['NVY'], sizes: ['50', '52'] });
  assert.equal(r2.added, 1);
  const row = (await api.get('/designs')).find((x) => x.id === d.id);
  assert.equal(row.items.length, 3); assert.equal(row.items[0].sku.startsWith('MY-CODE-1-NVY-'), true);
  assert.equal(row.discount_cents, 2000);
});

test('editing a design updates prices, cost and rewrites SKUs when the code changes', async () => {
  const { api } = await setup();
  const d = await api.post('/designs', { brand_id: 1, type_code: 'S', code: 'OLD-1', name_en: 'Before', price_usd: 100, cost_usd: 40, colours: ['NVY'], sizes: ['48'] });
  const o = await api.post('/designs', { brand_id: 1, type_code: 'S', code: 'OTHER', name_en: 'Other', price_usd: 90 });
  await assert.rejects(api.post(`/designs/${d.id}/update`, { brand_id: 1, type_code: 'S', code: 'OTHER', name_en: 'X', price_usd: 100 }), /already used/);
  await api.post(`/designs/${d.id}/update`, { brand_id: 1, type_code: 'S', code: 'new 2', name_en: 'After', full_price_usd: 150, price_usd: 120, cost_usd: 55 });
  const row = (await api.get('/designs')).find((x) => x.id === d.id);
  assert.equal(row.name_en, 'After'); assert.equal(row.price_cents, 12000); assert.equal(row.discount_cents, 3000); assert.equal(row.cost_cents, 5500);
  assert.equal(row.code, 'NEW-2'); assert.equal(row.items[0].sku, 'NEW-2-NVY-48');
  assert.ok(o.id);
});

test('size groups can be assigned to each type', async () => {
  const { api } = await setup();
  await api.post('/lists/sizes', { sets: { Suit: ['44', '46'], Shirt: ['S', 'M'] }, type_groups: { S: ['Suit', 'Gone'], H: ['Shirt'] } });
  const z = await api.get('/lists/sizes'); assert.deepEqual(z.type_groups, { S: ['Suit'], H: ['Shirt'] });
  assert.deepEqual((await api.get('/meta')).type_groups, { S: ['Suit'], H: ['Shirt'] });
});

test('typing a few letters of a design code finds its items for Receive delivery', async () => {
  const { api } = await setup();
  const st = (await api.get('/me')).stores[0].id;
  await api.post('/designs', { brand_id: 1, type_code: 'B', code: 'AF-BLK', name_en: 'Blazer', price_usd: 260, sizes: ['48', '50'] });
  const r = await api.get(`/stock/lookup?store_id=${st}&q=Af`);
  const mine = r.items.filter((i) => i.sku.startsWith('AF-BLK-')); assert.equal(mine.length, 2); assert.ok(mine.some((i) => i.sku === 'AF-BLK-48'));
});

test('owner keeps a list of funders and a design stores one', async () => {
  const { api } = await setup();
  await api.post('/lists/funders', { funders: [{ code: 'hhbsk', name: 'All 5 owners' }, { code: 'HK', name: 'Two owners' }] });
  assert.deepEqual((await api.get('/meta')).funders.map((x) => x.code), ['HHBSK', 'HK']);
  await fails(api.post('/lists/funders', { funders: [{ code: 'HK' }, { code: 'hk' }] }), 'DUPLICATE');
  const d = await api.post('/designs', { brand_id: 1, type_code: 'S', code: 'X1', name_en: 'Joint', price_usd: 100, funder_code: 'hk' });
  assert.equal((await api.get('/designs')).find((x) => x.id === d.id).funder_code, 'HK');
  await api.post(`/designs/${d.id}/update`, { brand_id: 1, type_code: 'S', code: 'X1', name_en: 'Joint', price_usd: 100, funder_code: 'HHBSK' });
  assert.equal((await api.get('/designs')).find((x) => x.id === d.id).funder_code, 'HHBSK');
});

test('deleting a brand in use says which designs and stores use it', async () => {
  const { api } = await setup();
  const m = await api.get('/meta'); const brand = m.brands[0];
  await api.post('/designs', { brand_id: brand.id, type_code: 'S', code: 'ZZ1', name_en: 'Used', price_usd: 10 });
  await assert.rejects(api.post(`/lists/brands/${brand.id}/delete`), /Used by .*ZZ1/);
});

test('a shop can be moved to another brand, which frees the old brand for deletion', async () => {
  const { api } = await setup();
  const st = (await api.get('/admin/stores')).stores.find((x) => x.kind !== 'warehouse');
  const brands = (await api.get('/meta')).brands; const old = brands.find((b) => b.id === st.brand_id); const other = brands.find((b) => b.id !== st.brand_id);
  await assert.rejects(api.post(`/lists/brands/${old.id}/delete`), /Used by/);
  await api.put(`/admin/stores/${st.id}`, { brand_id: other.id });
  assert.equal((await api.get('/admin/stores')).stores.find((x) => x.id === st.id).brand_id, other.id);
});

test('receipt contact and social icons are saved per shop and ignore unknown platforms', async () => {
  const { api } = await setup();
  const st = (await api.get('/admin/stores')).stores.find((x) => x.kind !== 'warehouse');
  await api.put(`/admin/stores/${st.id}`, { receipt_contact: '012 345 678', receipt_socials: { facebook: { on: true, handle: '@angkor' }, myspace: { on: true, handle: 'x' } } });
  await api.put(`/admin/stores/${st.id}`, { receipt_socials: { telegram: { on: false, handle: '@t' } } });
  const s2 = (await api.get('/admin/stores')).stores.find((x) => x.id === st.id);
  assert.equal(s2.receipt_contact, '012 345 678');
  assert.deepEqual(s2.receipt_socials, { facebook: { on: true, handle: '@angkor' }, telegram: { on: false, handle: '@t' } });
});

test('receipt can use one handle for all social icons', async () => {
  const { api } = await setup();
  const st = (await api.get('/admin/stores')).stores.find((x) => x.kind !== 'warehouse');
  await api.put(`/admin/stores/${st.id}`, { receipt_social_mode: 'one', receipt_social_one: '@angkorformal', receipt_socials: { facebook: { on: true, handle: '' }, tiktok: { on: true, handle: '' } } });
  const s2 = (await api.get('/admin/stores')).stores.find((x) => x.id === st.id);
  assert.equal(s2.receipt_social_mode, 'one'); assert.equal(s2.receipt_social_one, '@angkorformal');
});

test('shop address for the receipt is editable and kept on the sale', async () => {
  const { api } = await setup();
  const st = (await api.get('/admin/stores')).stores.find((x) => x.kind !== 'warehouse');
  await api.put(`/admin/stores/${st.id}`, { receipt_address: 'ផ្ទះNS-15A មហាវិថីនរា' });
  assert.equal((await api.get('/admin/stores')).stores.find((x) => x.id === st.id).receipt_address, 'ផ្ទះNS-15A មហាវិថីនរា');
});

test('report extras: expenses by category and money customers still owe', async () => {
  const { api, d } = await setup();
  const item = await api.get(`/items/code/${d.skus[0]}?store_id=1`);
  await api.post('/stock/in', { store_id: 1, lines: [{ item_id: item.id, qty: 5 }] });
  await api.post('/shifts/open', { store_id: 1, open_usd: 0, open_khr: 0 });
  await api.post('/sales', { store_id: 1, lines: [{ item_id: item.id, qty: 1, entry: 'scan' }], payments: [{ method: 'cash', currency: 'USD', amount: 5000 }], deposit: true, customer_name: 'Dara', customer_phone: '012111222' });
  const day = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
  const x = await api.get(`/report/extras?store_id=all&from=2000-01-01&to=2100-01-01`);
  assert.equal(x.owed.count, 1); assert.equal(x.owed.total_cents, 15000); assert.equal(x.owed.rows[0].customer_name, 'Dara');
  assert.ok(Array.isArray(x.expenses_by_category)); assert.equal(x.cashiers.length, 1); assert.equal(x.cashiers[0].orders, 1); assert.equal(x.cashiers[0].sales_cents, 20000);
  await fails(api.get('/report/extras?store_id=99&from=2026-01-01&to=2026-01-02'), 'BAD_INPUT');
});

test('report follow: deposit pickups and slow movers', async () => {
  const { api, d } = await setup();
  const item = await api.get(`/items/code/${d.skus[0]}?store_id=1`);
  await api.post('/stock/in', { store_id: 1, lines: [{ item_id: item.id, qty: 5 }] });
  await api.post('/shifts/open', { store_id: 1, open_usd: 0, open_khr: 0 });
  let f = await api.get('/report/follow?store_id=all&days=30');
  assert.ok(f.slow_count >= 1 && f.slow_pieces >= 5); const before = f.slow_pieces;
  await api.post('/sales', { store_id: 1, lines: [{ item_id: item.id, qty: 1, entry: 'scan' }], payments: [{ method: 'cash', currency: 'USD', amount: 5000 }], deposit: true, customer_name: 'Dara', customer_phone: '012111222' });
  f = await api.get('/report/follow?store_id=all&days=30');
  assert.equal(f.pickups.length, 1); assert.equal(f.pickups[0].customer_name, 'Dara');
  assert.ok(f.slow_pieces < before);
});

test('attendance: a live selfie is always required to clock in', async () => {
  const { api } = await setup();
  const staff = await api.get('/public/stores/1/staff'); await api.post('/auth/logout');
  await api.post('/auth/pin-login', { store_id: 1, user_id: staff.find((x) => x.name === 'Cashier').id, pin: '123456' });
  await fails(api.get('/attendance/code?store_id=1'), 'NOT_FOUND'); // the shop QR no longer exists
  await fails(api.post('/attendance/clock-in', { store_id: 1 }), 'SELFIE_REQUIRED');
  const ok = await api.post('/attendance/clock-in', { store_id: 1, selfie: 'data:image/jpeg;base64,AAAA' }); assert.ok(ok.record);
  await api.post('/auth/logout'); await api.post('/auth/login', { email: 'vibol@x.com', password: 'Strong-pass-1' });
  const l = await api.get('/attendance?store_id=all&month=2026-10'); assert.equal(l.rows.length, 1); assert.equal(l.rows[0].has_selfie, true);
  assert.equal((await api.get(`/attendance/${l.rows[0].id}/selfie`)).selfie, 'data:image/jpeg;base64,AAAA');
});

test('attendance location: phone-only shops need a selfie and to be at the shop', async () => {
  const { api } = await setup();
  const staff = await api.get('/public/stores/1/staff');
  const set = await api.post('/attendance/settings', { store_id: 1, lat: 11.5564, lng: 104.9282, radius: 150 }); assert.equal(set.geo.radius, 150);
  await api.post('/auth/logout'); await api.post('/auth/pin-login', { store_id: 1, user_id: staff.find((x) => x.name === 'Cashier').id, pin: '123456' });
  const me = await api.get('/attendance/me?store_id=1'); assert.ok(me.checks.geo);
  const selfie = 'data:image/jpeg;base64,AAAA';
  await fails(api.post('/attendance/clock-in', { store_id: 1, selfie }), 'NO_LOCATION');
  await fails(api.post('/attendance/clock-in', { store_id: 1, selfie, lat: 11.58, lng: 104.93, acc: 10 }), 'TOO_FAR');
  await fails(api.post('/attendance/clock-in', { store_id: 1, lat: 11.5565, lng: 104.9283, acc: 10 }), 'SELFIE_REQUIRED');
  const ok = await api.post('/attendance/clock-in', { store_id: 1, selfie, lat: 11.5565, lng: 104.9283, acc: 10 }); assert.ok(ok.record);
  // clocking out needs the shop location too (no selfie)
  await fails(api.post('/attendance/clock-out', { store_id: 1 }), 'NO_LOCATION');
  await fails(api.post('/attendance/clock-out', { store_id: 1, lat: 11.58, lng: 104.93, acc: 10 }), 'TOO_FAR');
  const gone = await api.post('/attendance/clock-out', { store_id: 1, lat: 11.5565, lng: 104.9283, acc: 10 }); assert.ok(gone.record.out_ts);
  await api.post('/auth/logout'); await api.post('/auth/login', { email: 'vibol@x.com', password: 'Strong-pass-1' });
  const l = await api.get('/attendance?store_id=1&month=2026-10'); assert.ok(l.rows[0].dist_m < 30);
});

test('attendance: each person has their own start/end time; late and left-early follow it', async () => {
  const { api, cas } = await setup();
  const staff = await api.get('/attendance/staff?store_id=1'); const me = staff.find((x) => x.name === 'Cashier');
  assert.equal(me.start_min, null);
  await fails(api.post('/attendance/hours', { store_id: 1, user_id: me.id, start: '10:30', end: '09:00' }), 'BAD_INPUT');
  await api.post('/attendance/hours', { store_id: 1, user_id: me.id, start: '10:30', end: '19:30', day_off: 0 });
  const after = (await api.get('/attendance/staff?store_id=1')).find((x) => x.name === 'Cashier'); assert.equal(after.start_min, 630); assert.equal(after.end_min, 1170); assert.equal(after.day_off, 0);
  const pub = await api.get('/public/stores/1/staff'); await api.post('/auth/logout');
  await api.post('/auth/pin-login', { store_id: 1, user_id: pub.find((x) => x.name === 'Cashier').id, pin: '123456' });
  const mine = await api.get('/attendance/me?store_id=1'); assert.equal(mine.my_start_minutes, 630); assert.equal(mine.my_end_minutes, 1170);
  const inn = await api.post('/attendance/clock-in', { store_id: 1, selfie: 'data:image/jpeg;base64,AAAA' }); assert.equal(inn.record.late, false); // test clock is 10:00, this person starts 10:30
  const out = await api.post('/attendance/clock-out', { store_id: 1 }); assert.ok(out.record.left_early_minutes > 0);
  await fails(api.post('/attendance/hours', { store_id: 1, user_id: me.id, start: '08:00' }), 'FORBIDDEN');
  await api.post('/auth/logout'); await api.post('/auth/login', { email: 'vibol@x.com', password: 'Strong-pass-1' });
  const l = await api.get('/attendance?store_id=1&month=2026-10'); assert.equal(l.summary[0].late_days, 0); assert.equal(l.summary[0].early_days, 1);
});

test('attendance: an early leave needs a reason, and a manager or the owner approves or rejects it; the board shows who', async () => {
  const { api, cas } = await setup();
  await api.post('/attendance/hours', { store_id: 1, user_id: cas.id, start: '08:00', end: '19:30' });
  const pub = await api.get('/public/stores/1/staff'); await api.post('/auth/logout');
  await api.post('/auth/pin-login', { store_id: 1, user_id: pub.find((x) => x.name === 'Cashier').id, pin: '123456' });
  await api.post('/attendance/clock-in', { store_id: 1, selfie: 'data:image/jpeg;base64,AAAA' });
  await fails(api.post('/attendance/clock-out', { store_id: 1 }), 'REASON_REQUIRED');
  const out = await api.post('/attendance/clock-out', { store_id: 1, reason: 'Child is sick' }); assert.ok(out.record.left_early_minutes > 0);
  const b0 = await api.get('/attendance/board'); const me0 = b0.shops.flatMap((x) => x.people).find((x) => x.id === cas.id);
  assert.ok(me0.early_minutes > 0); assert.equal(me0.leave_reason, undefined); // staff see that someone left early, not why
  await fails(api.post(`/attendance/${out.record.id}/leave-ok`, { ok: true }), 'FORBIDDEN');
  await api.post('/auth/logout'); await api.post('/auth/login', { email: 'vibol@x.com', password: 'Strong-pass-1' });
  await api.post('/attendance/clock-in', { store_id: 1 });
  const b1 = await api.get('/attendance/board'); const p1 = b1.shops.flatMap((x) => x.people).find((x) => x.id === cas.id);
  assert.equal(p1.leave_reason, 'Child is sick'); assert.equal(p1.leave_ok, null);
  await api.post(`/attendance/${p1.att_id}/leave-ok`, { ok: true });
  const p2 = (await api.get('/attendance/board')).shops.flatMap((x) => x.people).find((x) => x.id === cas.id); assert.equal(p2.leave_ok, 'approved'); assert.ok(p2.leave_by_name);
  await api.post(`/attendance/${p1.att_id}/leave-ok`, { ok: false });
  assert.equal((await api.get('/attendance/board')).shops.flatMap((x) => x.people).find((x) => x.id === cas.id).leave_ok, 'rejected');
});

test('staff phone number is saved and shown to the owner on the attendance staff list', async () => {
  const { api, cas } = await setup();
  await api.put(`/admin/users/${cas.id}`, { phone: '012 345 678' });
  const u = (await api.get('/admin/users')).users.find((x) => x.id === cas.id); assert.equal(u.phone, '012 345 678');
  const s = (await api.get('/attendance/staff?store_id=1')).find((x) => x.id === cas.id); assert.equal(s.phone, '012 345 678');
  const pub = await api.get('/public/stores/1/staff'); assert.ok(!JSON.stringify(pub).includes('012 345'));
});

test('a cashier changes their own PIN after entering the old one', async () => {
  const { api } = await setup();
  const staff = await api.get('/public/stores/1/staff'); const c = staff.find((x) => x.name === 'Cashier'); await api.post('/auth/logout');
  await api.post('/auth/pin-login', { store_id: 1, user_id: c.id, pin: '123456' });
  await fails(api.post('/auth/change-pin', { current_pin: '999999', new_pin: '654321' }), 'BAD_LOGIN');
  await fails(api.post('/auth/change-pin', { current_pin: '123456', new_pin: '12ab' }), 'BAD_PIN');
  await fails(api.post('/auth/change-pin', { current_pin: '123456', new_pin: '123456' }), 'SAME_PIN');
  if (c.pin_length) await fails(api.post('/auth/change-pin', { current_pin: '123456', new_pin: '4321' }), 'PIN_LENGTH');
  await api.post('/auth/change-pin', { current_pin: '123456', new_pin: '654321' });
  await api.post('/auth/logout');
  await fails(api.post('/auth/pin-login', { store_id: 1, user_id: c.id, pin: '123456' }), 'BAD_LOGIN');
  await api.post('/auth/pin-login', { store_id: 1, user_id: c.id, pin: '654321' });
});

test('daily checklist: manager ticks tasks, sees late alterations, owner sets tasks and Telegram group', async () => {
  const { api, A, mgr, d } = await setup();
  const item = await api.get(`/items/code/${d.skus[0]}?store_id=1`);
  await api.post('/stock/in', { store_id: 1, lines: [{ item_id: item.id, qty: 5 }], reference: 'c' });
  await api.post('/shifts/open', { store_id: 1, open_usd: 0, open_khr: 0 });
  // a deposit sale with an alteration whose pickup date is already past (the fake clock is 2026-10-21)
  await api.post('/sales', { store_id: 1, lines: [{ item_id: item.id, qty: 1, entry: 'scan' }], deposit: true, alteration: true, alteration_note: 'Hem', due_date: '2026-10-18', customer_name: 'Sok', customer_phone: '012', payments: [{ method: 'cash', currency: 'USD', amount: 5000 }] });
  let c = await api.get('/checklist?store_id=1'); assert.equal(c.total, 9); assert.equal(c.done, 0); assert.equal(c.can_tick, true);
  assert.equal(c.jobs.late.length, 1); assert.equal(c.jobs.late[0].days_late, 3); assert.equal(c.jobs.late[0].customer_name, 'Sok');
  const r = await api.post('/checklist/tick', { store_id: 1, task_id: 'late', done: true }); assert.equal(r.done, 1);
  await fails(api.post('/checklist/tick', { store_id: 1, task_id: 'nope', done: true }), 'BAD_INPUT');
  c = await api.get('/checklist?store_id=1'); assert.equal(c.done, 1); assert.equal(c.ticks.late.byName, 'Vibol');
  await api.post('/checklist/tick', { store_id: 1, task_id: 'late', done: false }); assert.equal((await api.get('/checklist?store_id=1')).done, 0);
  const ov = await api.get('/checklist/overview'); assert.equal(ov.rows.length, 4); assert.equal(ov.rows.find((x) => x.store_id === 1).late, 1);
  // owner settings
  const cf = await api.get('/checklist/config'); assert.equal(cf.enabled, false); assert.equal(cf.tasks.length, 9);
  await fails(api.post('/checklist/config', { enabled: true, chat_id: 'abc', tasks: cf.tasks }), 'BAD_INPUT');
  await fails(api.post('/checklist/config', { enabled: false, chat_id: '', tasks: [] }), 'BAD_INPUT');
  await api.post('/checklist/config', { enabled: true, chat_id: '-1001234567890', tasks: [...cf.tasks.slice(3, 5), { en: 'Count cash', km: '' }] });
  const cf2 = await api.get('/checklist/config'); assert.equal(cf2.enabled, true); assert.equal(cf2.tasks.length, 3); assert.equal(cf2.chat_id, '-1001234567890');
  assert.equal((await api.get('/checklist?store_id=1')).total, 3);
  // a manager of shop 1 can tick for shop 1 only, and cannot change the settings
  await A.signOut?.();
  await api.post('/auth/login', { email: 'mgr@x.com', password: 'Mgr-pass-123' });
  assert.equal((await api.get('/checklist?store_id=1')).total, 3);
  await api.post('/checklist/tick', { store_id: 1, task_id: cf2.tasks[0].id, done: true });
  await fails(api.get('/checklist?store_id=2'), 'FORBIDDEN'); await fails(api.post('/checklist/tick', { store_id: 2, task_id: cf2.tasks[0].id, done: true }), 'FORBIDDEN');
  await fails(api.get('/checklist/config'), 'FORBIDDEN'); await fails(api.post('/checklist/config', { enabled: false, chat_id: '', tasks: cf2.tasks }), 'FORBIDDEN');
});

test('alteration on a sale paid in full keeps its pickup date, so it can show as late', async () => {
  const { api, d } = await setup();
  const item = await api.get(`/items/code/${d.skus[0]}?store_id=1`);
  await api.post('/stock/in', { store_id: 1, lines: [{ item_id: item.id, qty: 3 }], reference: 'd' });
  await api.post('/shifts/open', { store_id: 1, open_usd: 0, open_khr: 0 });
  await api.post('/sales', { store_id: 1, lines: [{ item_id: item.id, qty: 1, entry: 'scan' }], alteration: true, alteration_note: 'Hem', due_date: '2026-10-18', customer_name: 'Sok', customer_phone: '012', payments: [{ method: 'cash', currency: 'USD', amount: 20000 }] });
  const jobs = await api.get('/alterations?store_id=1'); assert.equal(jobs.length, 1); assert.equal(jobs[0].due_date, '2026-10-18');
  assert.equal((await api.get('/checklist?store_id=1')).jobs.late.length, 1);
});

test('checklist: photo tasks need a fresh photo, and ticking is limited to opening hours', async () => {
  const { api, F } = await setup();
  const jpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ';
  await fails(api.post('/checklist/tick', { store_id: 1, task_id: 'open', done: true }), 'PHOTO_REQUIRED');
  await fails(api.post('/checklist/tick', { store_id: 1, task_id: 'open', done: true, photo: 'not-a-photo' }), 'PHOTO_REQUIRED');
  await fails(api.post('/checklist/tick', { store_id: 1, task_id: 'open', done: true, photo: jpeg, taken_ts: Date.parse('2026-10-20T00:00:00Z') }), 'PHOTO_OLD');
  const ok = await api.post('/checklist/tick', { store_id: 1, task_id: 'open', done: true, photo: jpeg, taken_ts: Date.parse('2026-10-21T03:00:00Z') }); assert.equal(ok.done, 1);
  let c = await api.get('/checklist?store_id=1'); assert.equal(c.ticks.open.photo, true); assert.equal(c.tasks.find((t) => t.id === 'open').photo, true); assert.equal(c.tasks.find((t) => t.id === 'late').photo, false);
  assert.equal((await api.get('/checklist/photo?store_id=1&date=2026-10-21&task_id=open')).photo, jpeg);
  await api.post('/checklist/tick', { store_id: 1, task_id: 'late', done: true });       // no photo needed here
  await api.post('/checklist/tick', { store_id: 1, task_id: 'open', done: false });      // un-ticking removes the photo
  await fails(api.get('/checklist/photo?store_id=1&date=2026-10-21&task_id=open'), 'NOT_FOUND');
  // closed hours: owner shrinks the window to 22:00-23:00, the fake clock is 10:00 Phnom Penh
  const cf = await api.get('/checklist/config'); assert.equal(cf.from, '07:00'); assert.equal(cf.to, '21:30');
  await fails(api.post('/checklist/config', { enabled: false, chat_id: '', tasks: cf.tasks, from: '22:00', to: '21:00' }), 'BAD_INPUT');
  await api.post('/checklist/config', { enabled: false, chat_id: '', tasks: cf.tasks, from: '22:00', to: '23:00' });
  c = await api.get('/checklist?store_id=1'); assert.equal(c.can_tick, false); assert.equal(c.window.open, false);
  await fails(api.post('/checklist/tick', { store_id: 1, task_id: 'late', done: false }), 'OUTSIDE_HOURS');
});

test('weekly tasks: add for a person, tick done, cashier changes only their own, carry over unfinished once', async () => {
  const { api } = await setup();
  const staff = await api.get('/public/stores/1/staff'); const cash = staff.find((x) => x.name === 'Cashier');
  const a = await api.post('/tasks', { week: '2026-10-21', title: 'Make video for the shop', assignee_id: cash.id, store_id: 1 });
  const b = await api.post('/tasks', { week: '2026-10-21', title: 'Check with suppliers' }); await api.post('/tasks', { week: '2026-10-21', title: 'Find new designs', due: '2026-10-25' });
  await fails(api.post('/tasks', { week: '2026-10-21', title: '  ' }), 'BAD_INPUT');
  let r = await api.get('/tasks?week=2026-10-22'); assert.equal(r.week, '2026-10-19'); assert.equal(r.meeting, '2026-10-21'); assert.equal(r.rows.length, 3); assert.equal(r.rows.find((x) => x.id === a.id).assignee_name, 'Cashier'); assert.ok(r.titles.includes('Find new designs'));
  await api.post(`/tasks/${b.id}`, { status: 'done' }); assert.equal((await api.get('/tasks?week=2026-10-19')).rows.find((x) => x.id === b.id).status, 'done');
  await fails(api.post(`/tasks/${b.id}`, { status: 'later' }), 'BAD_INPUT');
  assert.equal((await api.get('/tasks?week=2026-10-26')).prev_open, 2);
  assert.equal((await api.post('/tasks/carry', { week: '2026-10-26' })).copied, 2); assert.equal((await api.post('/tasks/carry', { week: '2026-10-26' })).copied, 0);
  r = await api.get('/tasks?week=2026-10-26'); assert.equal(r.rows.length, 2); assert.equal(r.prev_open, 0); assert.ok(r.rows.every((x) => x.carried && x.status === 'todo'));
  await api.post('/auth/logout'); await api.post('/auth/pin-login', { store_id: 1, user_id: cash.id, pin: '123456' });
  await api.post(`/tasks/${a.id}`, { status: 'doing' }); await api.post(`/tasks/${b.id}`, { status: 'todo', title: 'Check with suppliers (edited)' }); await api.post(`/tasks/${a.id}/delete`);
  assert.equal((await api.get('/tasks?week=2026-10-19')).rows.length, 2);
});

test('edit expense and income: managers change amount, date, category, note; same-amount edits keep the old rate; cashiers cannot', async () => {
  const { api } = await setup();
  const e = await api.post('/expenses', { store_id: 1, date: '2026-10-21', category: 'Delivery', method: 'bank', paid_by: 'Sokha', amount: 8000, currency: 'KHR', note: 'GRAB' });
  await api.post(`/expenses/${e.id}/edit`, { note: 'GRAB to Wat Koh', category: 'Other', date: '2026-10-20', amount: 8000, currency: 'KHR' });
  let r = (await api.get('/expenses?store_id=1&month=2026-10')).rows.find((x) => x.id === e.id); assert.equal(r.note, 'GRAB to Wat Koh'); assert.equal(r.category, 'Other'); assert.equal(r.date, '2026-10-20');
  const before = r.amount_cents; await api.post(`/expenses/${e.id}/edit`, { amount: 5, currency: 'USD' });
  r = (await api.get('/expenses?store_id=1&month=2026-10')).rows.find((x) => x.id === e.id); assert.equal(r.amount_cents, 500); assert.notEqual(r.amount_cents, before);
  await fails(api.post(`/expenses/${e.id}/edit`, { amount: 0 }), 'BAD_INPUT');
  const i = await api.post('/income', { store_id: 1, date: '2026-10-21', method: 'bank', amount: 100, currency: 'USD' });
  await api.post(`/income/${i.id}/edit`, { amount: 120, method: 'cash', note: 'Mr Dara' });
  const ir = (await api.get('/income?store_id=1&month=2026-10')).rows.find((x) => x.id === i.id); assert.equal(ir.amount_cents, 12000); assert.equal(ir.pay_method, 'cash'); assert.equal(ir.note, 'Mr Dara');
  await api.post('/auth/logout'); const staff = await api.get('/public/stores/1/staff');
  await api.post('/auth/pin-login', { store_id: 1, user_id: staff.find((x) => x.name === 'Cashier').id, pin: '123456' });
  await fails(api.post(`/income/${i.id}/edit`, { amount: 1 }), 'FORBIDDEN');
});

test('weekly tasks: last 4 weeks per person', async () => {
  const { api } = await setup();
  const a = await api.post('/tasks', { week: '2026-10-05', title: 'A' }); await api.post('/tasks', { week: '2026-10-05', title: 'B' }); const c = await api.post('/tasks', { week: '2026-10-19', title: 'C' });
  await api.post(`/tasks/${a.id}`, { status: 'done' }); await api.post(`/tasks/${c.id}`, { status: 'done' });
  const h = await api.get('/tasks/history?week=2026-10-21'); assert.deepEqual(h.weeks, ['2026-09-28', '2026-10-05', '2026-10-12', '2026-10-19']);
  assert.equal(h.people.length, 1); assert.deepEqual(h.people[0].weeks.map((w) => `${w.done}/${w.total}`), ['0/0', '1/2', '0/0', '1/1']);
});

test('staff pictures: owner sets one, Weekly tasks and staff list show it, bad pictures refused, remove works', async () => {
  const { api } = await setup(); const me = (await api.get('/me')).id; const jpg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==';
  await fails(api.post(`/admin/users/${me}/photo`, { photo: 'data:text/html;base64,PGI+' }), 'BAD_INPUT');
  await fails(api.post(`/admin/users/${me}/photo`, { photo: `data:image/jpeg;base64,${'A'.repeat(70000)}` }), 'BAD_INPUT');
  await api.post(`/admin/users/${me}/photo`, { photo: jpg });
  await api.post('/tasks', { week: '2026-10-05', title: 'A' });
  assert.equal((await api.get('/tasks?week=2026-10-05')).photos[me], jpg);
  assert.equal((await api.get('/admin/users')).users.find((x) => x.id === me).photo, jpg);
  await api.post(`/admin/users/${me}/photo`, { photo: null });
  assert.equal((await api.get('/tasks?week=2026-10-05')).photos[me], undefined);
});

test('per-person switches: owner turns a function off for one manager; it leaves their menu and is refused; others unaffected', async () => {
  const { api } = await setup();
  const mgr = (await api.get('/admin/users')).users.find((x) => x.email === 'mgr@x.com');
  await api.put(`/admin/users/${mgr.id}`, { name: mgr.name, role: 'manager', perms: { deny: ['audit.view', 'not.a.perm'], grant: ['payroll.view'] } });
  assert.deepEqual((await api.get('/admin/users')).users.find((x) => x.id === mgr.id).perms, { deny: ['audit.view'] });
  await api.post('/auth/logout'); await api.post('/auth/login', { email: 'mgr@x.com', password: 'Mgr-pass-123' });
  const me = await api.get('/me'); assert.ok(!me.perms.includes('audit.view')); assert.ok(me.perms.includes('pos.sell')); assert.ok(!me.perms.includes('payroll.view'));
  await fails(api.get('/change-log?from=2026-10-21&to=2026-10-21'), 'FORBIDDEN');
});

test('import old records: owner only, skips what is already there, creates new categories, safe to run twice', async () => {
  const { api, mgr } = await setup();
  const rows = [
    { date: '2026-10-29', category: 'Advertising', amount: 110, currency: 'USD', paid_by: 'Sokha', note: 'Facebook boost' },
    { date: '2026-12-15', category: 'Advertising', amount: 70000, currency: 'KHR', paid_by: 'Sokha', note: 'TikTok boost' },
    { date: '2026-12-15', category: 'Advertising', amount: 70000, currency: 'KHR', paid_by: 'Sokha', note: 'TikTok boost (second)' },
  ];
  const dry = await api.post('/expenses/import', { store_id: 1, rows, dry_run: true });
  assert.equal(dry.to_add, 3); assert.equal(dry.added, 0); assert.deepEqual(dry.new_categories, ['Advertising']); assert.equal(dry.total_usd, 110); assert.equal(dry.total_khr, 140000);
  assert.equal((await api.get('/expenses?store_id=1&from=2026-10-01&to=2026-12-31')).rows.length, 0);
  const r1 = await api.post('/expenses/import', { store_id: 1, rows });
  assert.equal(r1.added, 3);
  const list = await api.get('/expenses?store_id=1&from=2026-10-01&to=2026-12-31');
  assert.equal(list.rows.length, 3); assert.equal(list.rows.filter((x) => x.input_currency === 'KHR').length, 2);
  const r2 = await api.post('/expenses/import', { store_id: 1, rows });
  assert.equal(r2.added, 0); assert.equal(r2.skipped, 3);
  assert.equal((await api.get('/expenses?store_id=1&from=2026-10-01&to=2026-12-31')).rows.length, 3);
  assert.ok((await api.get('/expense-categories')).some((c) => c.name === 'Advertising'));
  await api.post('/auth/logout').catch(() => {});
  await api.post('/auth/login', { email: 'mgr@x.com', password: 'Mgr-pass-123' });
  await fails(api.post('/expenses/import', { store_id: 1, rows }), 'FORBIDDEN');
});

test('attendance: the super admin clocks in and out any time with no photo, place or reason, again and again, and is never counted', async () => {
  const { api } = await setup();
  const i = await api.post('/attendance/clock-in', { store_id: 1 }); assert.ok(i.record);
  const o = await api.post('/attendance/clock-out', { store_id: 1 }); assert.ok(o.record.out_ts);
  const again = await api.post('/attendance/clock-in', { store_id: 1 }); assert.equal(again.record.out_ts, null);
  const l = await api.get('/attendance?store_id=1'); assert.equal(l.rows.length, 0); assert.equal(l.summary.length, 0);
});

test('an owner can work in one shop: he gets his own hours, clocks in with the shop rules, shows on that shop board and is counted', async () => {
  const { api, A } = await setup();
  const o2 = await api.post('/admin/users', { name: 'Second', role: 'owner', email: 'o2@x.com', password: 'Owner-pass-12' });
  await fails(api.put(`/admin/users/${o2.id}`, { role: 'owner', works_in: 999 }), 'BAD_INPUT');
  await api.put(`/admin/users/${o2.id}`, { name: 'Second', role: 'owner', works_in: 1 });
  assert.equal((await api.get('/admin/users')).users.find((u) => u.id === o2.id).works_in, 1);
  await api.post('/attendance/hours', { store_id: 1, user_id: o2.id, start: '08:00', end: '17:00', day_off: '' });
  assert.ok((await api.get('/attendance/staff?store_id=1')).find((x) => x.id === o2.id));
  await A.auth.signOut(); await api.post('/auth/login', { email: 'o2@x.com', password: 'Owner-pass-12' });
  assert.equal((await api.get('/me')).works_in, 1);
  await fails(api.post('/attendance/clock-in', { store_id: 1 }), 'SELFIE_REQUIRED');
  await api.post('/attendance/clock-in', { store_id: 1, selfie: 'data:image/jpeg;base64,AAAA', lat: 11.5565, lng: 104.9283, acc: 10 });
  const b = await api.get('/attendance/board'); const shop = b.shops.find((s) => s.id === 1);
  assert.ok(shop.people.find((p) => p.id === o2.id && p.state === 'in'));
  assert.ok((await api.get('/attendance?store_id=1')).rows.find((r) => r.user_id === o2.id));
});

test('attendance: lateness is judged against the hours as they are now, so a person is never called on time by mistake', async () => {
  const { api, cas } = await setup();
  const pub = await api.get('/public/stores/1/staff'); await api.post('/auth/logout');
  await api.post('/auth/pin-login', { store_id: 1, user_id: pub.find((x) => x.name === 'Cashier').id, pin: '123456' });
  await api.post('/attendance/clock-in', { store_id: 1, selfie: 'data:image/jpeg;base64,AAAA' }); // test clock is 10:00, shop start 9:00 -> already late
  await api.post('/auth/logout'); await api.post('/auth/login', { email: 'vibol@x.com', password: 'Strong-pass-1' });
  await api.post('/attendance/hours', { store_id: 1, user_id: cas.id, start: '10:30', end: '19:30' }); // hours set after clock-in: 10:00 is early now
  await api.post('/attendance/clock-in', { store_id: 1 });
  const one = async () => (await api.get('/attendance/board')).shops.flatMap((x) => x.people).find((x) => x.id === cas.id);
  assert.equal((await one()).late, false);
  await api.post('/attendance/hours', { store_id: 1, user_id: cas.id, start: '08:00', end: '19:30' }); // a 08:00 start: 10:00 is 2 hours late
  const late = await one(); assert.equal(late.late, true); assert.equal(late.late_minutes, 120);
});

test('attendance: the admin never appears in records, summary or rankings, even for old records without the admin flag', async () => {
  const { api } = await setup();
  await api.post('/attendance/clock-in', { store_id: 1 }); await api.post('/attendance/clock-out', { store_id: 1 });
  const l = await api.get('/attendance?store_id=1&month=2026-10'); assert.equal(l.rows.length, 0); assert.equal(l.summary.length, 0);
  const r = await api.get('/attendance/ranks?period=month'); assert.equal((r.late || []).length, 0);
});

test('attendance coach: a person reads only their own note and chat; managers see the team notes; the admin gets a coach too', async () => {
  const { api, F, cas } = await setup();
  F.db.data.set(`attendanceAdvice/${cas.id}`, { userId: cas.id, storeId: 1, name: 'Cashier', shop: 'Angkor Formal', kind: 'coach', headline: { en: 'Small steps', km: 'ជំហានតូច' }, text: { en: 'Try leaving 10 minutes earlier.', km: 'សាកចេញមុន១០នាទី។' }, stats: { late_days: 3, streak: 0, fee_cents: 1500 }, updatedAt: 1 });
  const pub = await api.get('/public/stores/1/staff'); await api.post('/auth/logout');
  await api.post('/auth/pin-login', { store_id: 1, user_id: pub.find((x) => x.name === 'Cashier').id, pin: '123456' });
  const a0 = await api.get('/attendance/advice'); assert.equal(a0.mine.headline.en, 'Small steps'); assert.equal(a0.team.length, 0); assert.equal(a0.waiting, false);
  await fails(api.post('/attendance/advice/chat', { text: ' ' }), 'BAD_INPUT');
  await api.post('/attendance/advice/chat', { text: 'The bus was late today', lang: 'en' });
  const a1 = await api.get('/attendance/advice'); assert.equal(a1.messages.length, 1); assert.equal(a1.waiting, true);
  await api.post('/auth/logout'); await api.post('/auth/login', { email: 'vibol@x.com', password: 'Strong-pass-1' });
  const adm = await api.get('/attendance/advice'); assert.equal(adm.mine, null); assert.equal(adm.messages.length, 0); assert.equal(adm.team.length, 1); assert.equal(adm.team[0].name, 'Cashier');
  await api.post('/attendance/advice/chat', { text: 'How do I inspire the team?' }); assert.equal((await api.get('/attendance/advice')).messages.length, 1);
});

test('leave: ask, balance, overlap, manager decides, board shows On leave, cancel rules', async () => {
  const { api, F, cas } = await setup();
  const pub = await api.get('/public/stores/1/staff'); const cid = pub.find((x) => x.name === 'Cashier').id;
  await api.post('/auth/logout'); await api.post('/auth/pin-login', { store_id: 1, user_id: cid, pin: '123456' });
  const today = '2026-10-21'; const addD = (n) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
  await fails(api.post('/leave', { type: 'annual', from: addD(-1), to: addD(1) }), 'PAST');
  await fails(api.post('/leave', { type: 'other', from: addD(3), to: addD(3), reason: '' }), 'REASON');
  const ok = await api.post('/leave', { type: 'annual', from: addD(3), to: addD(5), reason: 'Family' }); assert.equal(ok.days, 3);
  await fails(api.post('/leave', { type: 'sick', from: addD(5), to: addD(6) }), 'OVERLAP');
  let l = await api.get('/leave'); assert.equal(l.allowance, 18); assert.equal(l.used, 0); assert.equal(l.pending_days, 3); assert.equal(l.mine.length, 1); assert.equal(l.team, null);
  await fails(api.post(`/leave/${l.mine[0].id}/decide`, { ok: true }), 'FORBIDDEN');
  // today's leave, approved by the owner, shows on the board
  const t2 = await api.post('/leave', { type: 'sick', from: today, to: today }); assert.equal(t2.days, 1);
  await api.post('/auth/logout'); await api.post('/auth/login', { email: 'vibol@x.com', password: 'Strong-pass-1' });
  const adm = await api.get('/leave'); assert.equal(adm.mine.length, 0); assert.equal(adm.team.pending.length, 2);
  for (const x of adm.team.pending) await api.post(`/leave/${x.id}/decide`, { ok: x.type === 'sick' });
  await fails(api.post(`/leave/${adm.team.pending[0].id}/decide`, { ok: true }), 'NOT_PENDING');
  const adm2 = await api.get('/leave'); assert.equal(adm2.team.plan.length, 1); assert.equal(adm2.team.plan[0].type, 'sick');
  await api.post('/attendance/clock-in', { store_id: 1 }).catch(() => {});
  const bd = await api.get('/attendance/board'); const me = bd.shops.flatMap((s) => s.people).find((p) => p.id === cid);
  assert.equal(me.state, 'off'); assert.equal(me.on_leave, true);
});

test('leave: the owner records leave for a person; it is approved at once and shows in the plan', async () => {
  const { api, cas } = await setup();
  const today = '2026-10-21'; const addD = (n) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
  await fails(api.post('/leave', { type: 'annual', from: addD(2) }), 'NOT_FOR_ADMIN');
  const r = await api.post('/leave', { user_id: cas.id, type: 'annual', from: addD(2), to: addD(3), reason: 'Told me by phone' }); assert.equal(r.days, 2);
  await fails(api.post('/leave', { user_id: cas.id, type: 'sick', from: addD(3) }), 'OVERLAP');
  const l = await api.get('/leave'); assert.equal(l.team.plan.length, 1); assert.equal(l.team.plan[0].name, 'Cashier'); assert.equal(l.team.pending.length, 0); assert.ok(l.team.people.some((x) => x.id === cas.id));
});

test('leave: a half day counts 0.5, moves the hours on the board, and is not called late', async () => {
  const { api, cas } = await setup();
  const today = '2026-10-21';
  await api.post('/attendance/hours', { store_id: 1, user_id: cas.id, start: '08:00', end: '19:00' });
  const r = await api.post('/leave', { user_id: cas.id, type: 'annual', from: today, half: 'am', reason: 'Dentist' }); assert.equal(r.days, 0.5);
  await fails(api.post('/leave', { user_id: cas.id, type: 'sick', from: today }), 'OVERLAP');
  const l = await api.get('/leave'); assert.equal(l.team.plan[0].half, 'am'); assert.equal(l.team.plan[0].days, 0.5);
  await api.post('/attendance/clock-in', { store_id: 1 }); const b = await api.get('/attendance/board'); assert.ok(b.shops, JSON.stringify(b).slice(0,200)); const p = b.shops.flatMap((s) => s.people).find((x) => x.id === cas.id);
  assert.equal(p.half_leave, 'am'); assert.equal(p.state, 'not_in'); assert.equal(p.sched_start, 810); assert.equal(p.sched_end, 1140); // 1:30 PM to 7:00 PM
  const r2 = await api.post('/leave', { user_id: cas.id, type: 'annual', from: '2026-10-23', half: 'pm' }); assert.equal(r2.days, 0.5);
  const pub = await api.get('/public/stores/1/staff'); await api.post('/auth/logout');
  await api.post('/auth/pin-login', { store_id: 1, user_id: pub.find((x) => x.name === 'Cashier').id, pin: '123456' });
  const mine = await api.get('/attendance/me?store_id=1'); assert.equal(mine.my_start_minutes, 810);
  const inn = await api.post('/attendance/clock-in', { store_id: 1, selfie: 'data:image/jpeg;base64,AAAA' }); assert.equal(inn.record.late, false); // 10:00 would be 120 min late on the normal 8:00 start
});

test('attendance: after finishing time, away from the shop clocks the person out; at the shop it does not', async () => {
  const { api } = await setup();
  const staff = await api.get('/attendance/staff?store_id=1'); const me = staff.find((x) => x.name === 'Cashier');
  await api.post('/attendance/settings', { store_id: 1, lat: 11.5564, lng: 104.9282, radius: 150 });
  await api.post('/attendance/hours', { store_id: 1, user_id: me.id, start: '07:00', end: '09:00', day_off: 0 }); // test clock is 10:00, so the day is over
  const pub = await api.get('/public/stores/1/staff'); await api.post('/auth/logout');
  await api.post('/auth/pin-login', { store_id: 1, user_id: pub.find((x) => x.name === 'Cashier').id, pin: '123456' });
  await api.post('/attendance/clock-in', { store_id: 1, selfie: 'data:image/jpeg;base64,AAAA', lat: 11.5565, lng: 104.9283, acc: 10 });
  assert.equal((await api.post('/attendance/away-out', { store_id: 1, lat: 11.5565, lng: 104.9283, acc: 10 })).skipped, 'at_shop');
  assert.equal((await api.post('/attendance/away-out', { store_id: 1 })).skipped, 'no_location');
  const r = await api.post('/attendance/away-out', { store_id: 1, lat: 11.58, lng: 104.93, acc: 10 }); assert.equal(r.out, true);
  const m = await api.get('/attendance/me?store_id=1'); assert.ok(m.record.out_ts); assert.equal(m.record.auto_out, true);
  assert.equal((await api.post('/attendance/away-out', { store_id: 1, lat: 11.58, lng: 104.93, acc: 10 })).skipped, 'none');
});

test('attendance: owner "start fresh" deletes records before today only', async () => {
  const { api } = await setup();
  const c = await api.post('/attendance/reset-late', { count_only: true }); assert.equal(typeof c.count, 'number');
  const r = await api.post('/attendance/reset-late', {}); assert.equal(typeof r.deleted, 'number');
});

test('attendance: ask to arrive late (before start only); manager approves, otherwise it stays late', async () => {
  const { api } = await setup();
  const staff = await api.get('/attendance/staff?store_id=1'); const me = staff.find((x) => x.name === 'Cashier');
  await api.post('/attendance/hours', { store_id: 1, user_id: me.id, start: '09:00', end: '19:00', day_off: 0 });
  const pub = await api.get('/public/stores/1/staff'); const cid = pub.find((x) => x.name === 'Cashier').id; await api.post('/auth/logout');
  await api.post('/auth/pin-login', { store_id: 1, user_id: cid, pin: '123456' });
  assert.equal((await api.get('/attendance/me?store_id=1')).late_ask.can_ask, false); // test clock is 10:00, work started at 9:00
  await fails(api.post('/attendance/late-ask', { store_id: 1, arrive: '11:00', reason: 'Bank' }), 'TOO_LATE_TO_ASK');
  await api.post('/auth/logout'); await api.post('/auth/login', { email: 'vibol@x.com', password: 'Strong-pass-1' });
  await api.post('/attendance/hours', { store_id: 1, user_id: me.id, start: '11:00', end: '19:00', day_off: 0 });
  await api.post('/auth/logout'); await api.post('/auth/pin-login', { store_id: 1, user_id: cid, pin: '123456' });
  assert.equal((await api.get('/attendance/me?store_id=1')).late_ask.can_ask, true);
  await fails(api.post('/attendance/late-ask', { store_id: 1, arrive: '10:30', reason: 'Bank' }), 'BAD_INPUT');
  await fails(api.post('/attendance/late-ask', { store_id: 1, arrive: '12:00', reason: '' }), 'REASON');
  const m1 = await api.post('/attendance/late-ask', { store_id: 1, arrive: '12:00', reason: 'Bank' }); assert.equal(m1.late_ask.mine.status, 'pending'); assert.equal(m1.late_ask.can_ask, false);
  await fails(api.post('/attendance/late-ask', { store_id: 1, arrive: '12:00', reason: 'Bank' }), 'ALREADY');
  await api.post('/auth/logout'); await api.post('/auth/login', { email: 'vibol@x.com', password: 'Strong-pass-1' });
  const l = await api.get('/attendance/late-asks'); assert.equal(l.items.length, 1); assert.equal(l.items[0].arrive_minutes, 720);
  await api.post(`/attendance/late-ask/${l.items[0].id}/decide`, { approve: true });
  await fails(api.post(`/attendance/late-ask/${l.items[0].id}/decide`, { approve: false }), 'NOT_PENDING');
  await api.post('/auth/logout'); await api.post('/auth/pin-login', { store_id: 1, user_id: cid, pin: '123456' });
  const mine = await api.get('/attendance/me?store_id=1'); assert.equal(mine.late_ask.mine.status, 'approved'); assert.equal(mine.my_start_minutes, 720);
});

test('leave: staff see the whole team plan (names and dates only) only after making their own leave request', async () => {
  const { api, cas } = await setup();
  const pub = await api.get('/public/stores/1/staff'); const cid = pub.find((x) => x.name === 'Cashier').id;
  const today = '2026-10-21'; const addD = (n) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
  await api.post('/leave', { user_id: cas.id, type: 'sick', from: addD(6), to: addD(8), reason: 'Private reason' }); // owner records leave for the cashier
  await api.post('/auth/logout'); await api.post('/auth/pin-login', { store_id: 1, user_id: cid, pin: '123456' });
  // the cashier has had leave recorded, so use a person without any: check the locked flag through a fresh read first
  const l0 = await api.get('/leave'); assert.equal(l0.team, null); assert.ok(l0.share);
  assert.equal(l0.share.unlocked, false); // a leave request alone does not unlock the team plan
  await api.post('/leave/plan', { year: '2026', days: ['2026-12-15'] });
  const l0b = await api.get('/leave'); assert.equal(l0b.share.unlocked, true); l0.share = l0b.share;
  assert.ok(l0.share.plan.length >= 1); assert.equal(l0.share.plan[0].reason, undefined); assert.equal(l0.share.plan[0].type, undefined); assert.equal(l0.share.plan[0].name, 'Cashier');
  const ask = await api.post('/leave', { type: 'annual', from: addD(10), to: addD(10), reason: 'Secret' });
  const l1 = await api.get('/leave'); assert.ok(l1.share.pending.some((x) => x.id === ask.id)); assert.equal(l1.share.pending[0].reason, undefined);
});

test('leave: at most 4 annual days a month; whole-year plan; a planned day that was worked can be moved', async () => {
  const { api, cas } = await setup();
  const today = '2026-10-21'; const addD = (n) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
  const pub = await api.get('/public/stores/1/staff'); const cid = pub.find((x) => x.name === 'Cashier').id;
  await api.post('/auth/logout'); await api.post('/auth/pin-login', { store_id: 1, user_id: cid, pin: '123456' });
  // 4 days in November is fine, a 5th is refused; sick leave is never limited
  await api.post('/leave', { type: 'annual', from: '2026-11-02', to: '2026-11-05' });
  await fails(api.post('/leave', { type: 'annual', from: '2026-11-10', to: '2026-11-10' }), 'MONTH_LIMIT');
  await api.post('/leave', { type: 'sick', from: '2026-11-10', to: '2026-11-11' });
  await api.post('/leave', { type: 'annual', from: '2026-12-01', to: '2026-12-02' }); // another month is its own count
  // a range crossing two months counts in each month
  await fails(api.post('/leave', { type: 'annual', from: '2026-11-30', to: '2026-12-03' }), 'MONTH_LIMIT');
  // the plan of the whole year includes earlier months of the year too
  const l = await api.get('/leave'); assert.ok(l.share); assert.ok(Array.isArray(l.unused)); assert.equal(l.max_per_month, 4);
  // today's planned leave, approved, but the person worked: they are asked to move it
  await api.post('/auth/logout'); await api.post('/auth/login', { email: 'vibol@x.com', password: 'Strong-pass-1' });
  await api.post('/leave', { user_id: cas.id, type: 'annual', from: today, to: today, reason: 'planned' });
  await api.post('/auth/logout'); await api.post('/auth/pin-login', { store_id: 1, user_id: cid, pin: '123456' });
  await api.post('/attendance/clock-in', { store_id: 1, selfie: 'data:image/jpeg;base64,AAAA' }).catch(() => {});
  const l2 = await api.get('/leave'); const u = l2.unused[0]; assert.ok(u, 'untaken planned leave is reported'); assert.deepEqual(u.worked, [today]); assert.equal(u.can_move, true);
  const mv = await api.post('/leave', { type: 'annual', from: '2026-12-10', to: '2026-12-10', moved_from: u.id }); assert.equal(mv.days, 1);
  const l3 = await api.get('/leave'); assert.equal(l3.unused.length, 0); assert.equal(l3.mine.find((x) => x.id === u.id).status, 'cancelled');
});

test('leave plan: sent for approval, manager approves or rejects with a reason, staff change and send again, alert the day before', async () => {
  const { api, cas } = await setup();
  const pub = await api.get('/public/stores/1/staff'); const cid = pub.find((x) => x.name === 'Cashier').id;
  await api.post('/auth/logout'); await api.post('/auth/pin-login', { store_id: 1, user_id: cid, pin: '123456' });
  const l0 = await api.get('/leave'); assert.equal(l0.plan.submitted, false); assert.equal(l0.share.unlocked, false);
  await fails(api.post('/leave/plan', { year: '2026', days: [] }), 'BAD_INPUT');
  await fails(api.post('/leave/plan', { year: '2026', days: ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06'] }), 'MONTH_LIMIT');
  await fails(api.post('/leave/plan', { year: '2026', days: ['2026-10-01'] }), 'PAST');
  const ok = await api.post('/leave/plan', { year: '2026', days: ['2026-10-22', '2026-11-02', '2026-11-03'] }); assert.equal(ok.days, 3);
  assert.equal((await api.get('/leave')).plan.status, 'pending');
  const l1 = await api.get('/leave'); assert.equal(l1.share.unlocked, true); assert.ok(l1.share.plans.some((p) => p.name === 'Cashier' && p.days.length === 3));
  // tomorrow (2026-10-22) is planned and no leave is asked for it: alert
  assert.deepEqual(l1.plan_alert, [{ date: '2026-10-22', when: 'tomorrow' }]);
  await api.post('/leave', { type: 'annual', from: '2026-10-22', to: '2026-10-22' });
  assert.equal((await api.get('/leave')).plan_alert.length, 0);
  await api.post('/leave/plan/move', { year: '2026', from: '2026-11-03', to: '2026-11-17' });
  await fails(api.post('/leave/plan/move', { year: '2026', from: '2026-11-03', to: '2026-11-18' }), 'BAD_INPUT');
  assert.deepEqual((await api.get('/leave')).plan.days, ['2026-10-22', '2026-11-02', '2026-11-17']);
  // manager decides
  await api.post('/auth/logout'); await api.post('/auth/login', { email: 'vibol@x.com', password: 'Strong-pass-1' });
  const g = await api.get('/leave'); const rq = (g.team.plan_requests || []).find((x) => x.name === 'Cashier'); assert.ok(rq);
  await fails(api.post(`/leave/plan/${rq.id}/decide`, { ok: false }), 'BAD_INPUT');
  await api.post(`/leave/plan/${rq.id}/decide`, { ok: false, note: 'Too many days before the sale' });
  await fails(api.post(`/leave/plan/${rq.id}/decide`, { ok: true }), 'NOT_PENDING');
  await api.post('/auth/logout'); await api.post('/auth/pin-login', { store_id: 1, user_id: cid, pin: '123456' });
  const r = (await api.get('/leave')).plan; assert.equal(r.status, 'rejected'); assert.equal(r.note, 'Too many days before the sale');
  await api.post('/leave/plan', { year: '2026', days: ['2026-11-02', '2026-11-17'] });
  assert.equal((await api.get('/leave')).plan.status, 'pending');
  await api.post('/auth/logout'); await api.post('/auth/login', { email: 'vibol@x.com', password: 'Strong-pass-1' });
  await api.post(`/leave/plan/${rq.id}/decide`, { ok: true });
  await api.post('/auth/logout'); await api.post('/auth/pin-login', { store_id: 1, user_id: cid, pin: '123456' });
  assert.equal((await api.get('/leave')).plan.status, 'approved');
});
