// Expenses, attendance and payroll. Same pattern as routes.js: talks to Firestore, rules are the real gatekeeper.
import { ApiErr, khrToUsdCents, dateOf } from './backend.js';

export const DEFAULT_CATEGORIES = ['Delivery', 'Plastic Bag', 'Electricity', 'Water', 'Rental', 'Salary', 'Internet', 'Other'];
const PP = 7 * 3600 * 1000;
export const localMinutes = (ts) => Math.floor((((ts + PP) % 86400000) + 86400000) % 86400000 / 60000);
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'x';
const monthsBetween = (from, to) => { const out = []; let y = Number(from.slice(0, 4)); let m = Number(from.slice(5, 7)); const ey = Number(to.slice(0, 4)); const em = Number(to.slice(5, 7)); while (y < ey || (y === ey && m <= em)) { out.push(`${y}-${String(m).padStart(2, '0')}`); m += 1; if (m > 12) { m = 1; y += 1; } } return out; };

export function createExtras(B) {
  const { fs, db } = B.deps;
  const { doc, collection, getDoc, setDoc, updateDoc, writeBatch, where } = fs;
  const { bad, forbidden, notFound, need, can, assertStore, read, list, audit, auditIn, wrap, now } = B;
  const S = () => B.S();
  const ref = (n, id) => doc(db, n, String(id));
  const txt = (v, n) => String(v ?? '').slice(0, n);
  const monthOk = (m) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(m || '')) ? m : dateOf(now()).slice(0, 7);
  const dateOk = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) ? d : null);

  // ---------- expense categories ----------
  const catSort = (x, y) => (x.name === 'Other') - (y.name === 'Other') || (x.ord ?? 999) - (y.ord ?? 999) || x.name.localeCompare(y.name);
  // One-time: add the "Startup cost" category (with its sub-categories) the first time an owner opens the app after this release.
  async function ensureStartupCost() {
    try {
      if (!can('settings.manage') || localStorage.getItem('af_startup_cost') === '1') return;
      await seedIfEmpty();
      const rows = await list('expenseCategories');
      if (!rows.some((r) => String(r.name).toLowerCase() === 'startup cost')) {
        const ord = Math.max(-1, ...rows.filter((x) => x.name !== 'Other').map((x) => x.ord ?? 0)) + 1;
        await setDoc(ref('expenseCategories', slug('Startup cost')), { name: 'Startup cost', ord, subs: ['Decor', 'Renovation', 'Equipment', 'Deposit'] });
        await audit(null, 'expense_category.add', 'expense_category', slug('Startup cost'), { name: 'Startup cost' });
      }
      localStorage.setItem('af_startup_cost', '1');
    } catch { /* not allowed or offline: try again next time */ }
  }
  async function categories() {
    await ensureStartupCost();
    const rows = await list('expenseCategories');
    if (!rows.length) return DEFAULT_CATEGORIES.map((name, ord) => ({ id: slug(name), name, ord, subs: [], builtin: true }));
    return rows.sort(catSort).map((r) => ({ id: r.id, name: r.name, subs: Array.isArray(r.subs) ? r.subs : [] }));
  }
  async function seedIfEmpty() {
    if ((await list('expenseCategories')).length) return;
    const wb = writeBatch(db); DEFAULT_CATEGORIES.forEach((name, ord) => wb.set(ref('expenseCategories', slug(name)), { name, ord, subs: [] })); await wb.commit();
  }
  async function addSub(id, b) {
    need('settings.manage'); await seedIfEmpty(); const c = await read('expenseCategories', id); if (!c) throw notFound('Category not found.');
    const name = txt(b.name, 40).trim(); if (name.length < 1) throw bad('BAD_INPUT', 'Enter a sub-category name.');
    const subs = Array.isArray(c.subs) ? c.subs : []; if (subs.some((x) => x.toLowerCase() === name.toLowerCase())) throw bad('DUPLICATE', 'This sub-category already exists.');
    await fs.updateDoc(ref('expenseCategories', id), { subs: [...subs, name] }); await audit(null, 'expense_sub.add', 'expense_category', id, { category: c.name, name }); return { ok: true };
  }
  async function deleteSub(id, b) {
    need('settings.manage'); await seedIfEmpty(); const c = await read('expenseCategories', id); if (!c) throw notFound('Category not found.');
    const name = txt(b.name, 40).trim(); await fs.updateDoc(ref('expenseCategories', id), { subs: (Array.isArray(c.subs) ? c.subs : []).filter((x) => x !== name) });
    await audit(null, 'expense_sub.delete', 'expense_category', id, { category: c.name, name }); return { ok: true };
  }
  async function addCategory(b) {
    need('settings.manage'); const name = txt(b.name, 40).trim(); if (name.length < 2) throw bad('BAD_INPUT', 'Enter a category name.');
    await seedIfEmpty(); const id = slug(name);
    if ((await read('expenseCategories', id))) throw bad('DUPLICATE', 'This category already exists.');
    const ord = Math.max(-1, ...(await list('expenseCategories')).filter((x) => x.name !== 'Other').map((x) => x.ord ?? 0)) + 1;
    await setDoc(ref('expenseCategories', id), { name, ord, subs: [] }); await audit(null, 'expense_category.add', 'expense_category', id, { name }); return { id };
  }
  async function deleteCategory(id) {
    need('settings.manage'); await seedIfEmpty();
    const c = await read('expenseCategories', id); if (!c) throw notFound('Category not found.');
    if (c.name === 'Salary') throw bad('PROTECTED', 'The Salary category is used by payroll and cannot be deleted.');
    await fs.deleteDoc(ref('expenseCategories', id)); await audit(null, 'expense_category.delete', 'expense_category', id, { name: c.name }); return { ok: true };
  }

  // ---------- expenses ----------
  const expView = (e) => ({ id: e.id, store_id: e.storeId, date: e.date, category: e.category, sub_category: e.subCategory || '', pay_method: e.payMethod || '', paid_by: e.paidBy || '', amount_cents: e.amountCents, input_currency: e.inputCurrency, input_amount: e.inputAmount, note: e.note || '', has_photo: !!e.hasPhoto, created_by_name: e.createdByName, created_ts: e.createdTs });
  async function storesInScope(sel) {
    if (String(sel) === 'all') { if (!can('dashboard.all_stores')) return S().stores; return (await B.loadStores()).filter((s) => s.active !== false).map((s) => s.id); }
    return [assertStore(sel)];
  }
  async function expensesFor(ids, from, to) {
    const out = [];
    for (const id of ids) for (const m of monthsBetween(from.slice(0, 7), to.slice(0, 7))) {
      const rows = await list('expenses', where('storeId', '==', id), where('month', '==', m));
      for (const r of rows) if (r.date >= from && r.date <= to) out.push(r);
    }
    return out;
  }
  // Photo is optional for now: the app never blocks saving an expense without one. Set true to enforce the Settings amount again.
  const ENFORCE_EXPENSE_PHOTO = false;
  const photoThreshold = async () => (await read('settings', 'expenses'))?.photoRequiredCents ?? 5000;
  async function expenseSettings(b) {
    need('settings.manage'); const c = Math.round(Number(b.photo_required_usd) * 100); if (!(c >= 0 && c <= 10000000)) throw bad('BAD_INPUT', 'Enter an amount in dollars (0 means never required).');
    await setDoc(ref('settings', 'expenses'), { photoRequiredCents: c, ts: now(), setBy: S().uid }); await audit(null, 'expense.settings', 'settings', 'expenses', { cents: c }); return { ok: true };
  }
  async function expensePhoto(id) {
    need('expenses.manage'); const e = await read('expenses', id); if (!e) throw notFound('Expense not found.'); assertStore(e.storeId);
    const p = await read('expensePhotos', id); if (!p) throw notFound('No photo for this expense.'); return { photo: p.photo, photo2: p.photo2 || null, photo3: p.photo3 || null };
  }
  async function expensesList(q) {
    need('expenses.manage'); const ids = await storesInScope(q.store_id || S().storeId); const month = monthOk(q.month);
    // A date range (quick buttons or custom From-To) wins over the month. Capped at 13 months so one call stays light.
    let from = `${month}-01`; let to = `${month}-31`; const f = dateOk(q.from); const t = dateOk(q.to);
    if (f && t && f <= t && Date.parse(t) - Date.parse(f) <= 400 * 86400000) { from = f; to = t; }
    const rows = (await expensesFor(ids, from, to)).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.createdTs - a.createdTs));
    const byCat = {}; let total = 0; for (const r of rows) { byCat[r.category] = (byCat[r.category] || 0) + r.amountCents; total += r.amountCents; }
    return { month, from, to, photo_required_cents: await photoThreshold(), total_cents: total, by_category: Object.entries(byCat).map(([category, cents]) => ({ category, cents })).sort((a, b) => b.cents - a.cents), rows: rows.map(expView) };
  }
  const readPhotos = (b) => { const arr = (Array.isArray(b.photos) ? b.photos : b.photo ? [b.photo] : []).filter((p) => typeof p === 'string' && p.startsWith('data:image/')).slice(0, 3); for (const p of arr) if (p.length > 230000) throw bad('PHOTO_TOO_BIG', 'A photo is too large. Try a smaller picture.'); return arr; };
  const photoDoc = (storeId, arr) => ({ storeId, photo: arr[0], ...(arr[1] ? { photo2: arr[1] } : {}), ...(arr[2] ? { photo3: arr[2] } : {}) });
  const photoList = (p) => [p.photo, p.photo2, p.photo3].filter(Boolean);
  async function expenseAdd(b) {
    need('expenses.manage'); const storeId = assertStore(b.store_id); const date = dateOk(b.date); if (!date) throw bad('BAD_INPUT', 'Choose a date.');
    const category = txt(b.category, 40).trim(); if (!category) throw bad('BAD_INPUT', 'Choose a category.');
    const currency = b.currency === 'KHR' ? 'KHR' : 'USD'; const amount = Number(b.amount);
    if (!(amount > 0)) throw bad('BAD_INPUT', 'Enter an amount more than zero.');
    const rate = await B.currentRate(); const cents = currency === 'USD' ? Math.round(amount * 100) : khrToUsdCents(Math.round(amount), rate);
    if (!(cents > 0)) throw bad('BAD_INPUT', 'That amount is too small.');
    const photos = readPhotos(b); const photo = photos[0] || null;
    const need$ = await photoThreshold(); if (ENFORCE_EXPENSE_PHOTO && need$ > 0 && cents >= need$ && !photo) throw bad('PHOTO_REQUIRED', `Expenses of $${(need$ / 100).toFixed(2)} or more need a photo of the receipt or invoice.`);
    const wb = writeBatch(db); const r = doc(collection(db, 'expenses'));
    if (photo) wb.set(ref('expensePhotos', r.id), photoDoc(storeId, photos));
    wb.set(r, { hasPhoto: !!photo, storeId, date, month: date.slice(0, 7), category, subCategory: txt(b.sub, 40).trim(), payMethod: ['bank', 'cash', 'card'].includes(b.method) ? b.method : '', paidBy: txt(b.paid_by, 60).trim(), amountCents: cents, inputCurrency: currency, inputAmount: currency === 'USD' ? Math.round(amount * 100) / 100 : Math.round(amount), rate, note: txt(b.note, 200), createdBy: S().uid, createdByName: S().user.name, createdTs: now() });
    auditIn(wb, storeId, 'expense.add', 'expense', r.id, { category, cents, date }); await wb.commit().catch(wrap('Could not save the expense'));
    return { id: r.id };
  }
  // Owner only: bring in old expenses from a reviewed sheet. Skips any row that already exists (same shop, day, category and amount),
  // so running it twice never doubles anything. dry_run only counts. New categories are created on the way.
  async function expensesImport(b) {
    if (S().user.role !== 'owner') throw forbidden('Only the owner can import old records.');
    const storeId = assertStore(b.store_id); const src = Array.isArray(b.rows) ? b.rows : [];
    if (!src.length) throw bad('BAD_INPUT', 'There are no rows to import.'); if (src.length > 400) throw bad('BAD_INPUT', 'Import at most 400 rows at a time.');
    const rate = await B.currentRate(); const rows = [];
    for (const [i, r] of src.entries()) {
      const date = dateOk(r.date); const category = txt(r.category, 40).trim(); const currency = r.currency === 'KHR' ? 'KHR' : 'USD'; const amount = Number(r.amount);
      if (!date || !category || !(amount > 0)) throw bad('BAD_INPUT', `Row ${i + 1} is not complete (date, category and amount are needed).`);
      const cents = currency === 'USD' ? Math.round(amount * 100) : khrToUsdCents(Math.round(amount), rate);
      if (!(cents > 0)) throw bad('BAD_INPUT', `Row ${i + 1}: that amount is too small.`);
      rows.push({ date, category, currency, amount, cents, paidBy: txt(r.paid_by, 60).trim(), note: txt(r.note, 200) });
    }
    const months = [...new Set(rows.map((r) => r.date.slice(0, 7)))]; const have = new Map();
    for (const m of months) for (const e of await list('expenses', where('storeId', '==', storeId), where('month', '==', m))) { const k = `${e.date}|${String(e.category).toLowerCase()}|${e.amountCents}`; have.set(k, (have.get(k) || 0) + 1); }
    const fresh = []; let skipped = 0;
    for (const r of rows) { const k = `${r.date}|${r.category.toLowerCase()}|${r.cents}`; if ((have.get(k) || 0) > 0) { have.set(k, have.get(k) - 1); skipped += 1; } else fresh.push(r); }
    const known = new Set((await list('expenseCategories')).map((c) => String(c.name).toLowerCase())); const newCats = [...new Set(fresh.map((r) => r.category))].filter((c) => !known.has(c.toLowerCase()));
    const sum = (cur) => fresh.filter((r) => r.currency === cur).reduce((a, r) => a + r.amount, 0);
    const out = { dry_run: !!b.dry_run, to_add: fresh.length, skipped, new_categories: newCats, total_usd: sum('USD'), total_khr: sum('KHR') };
    if (b.dry_run || !fresh.length) return { ...out, added: 0 };
    if (newCats.length) {
      await seedIfEmpty(); let ord = Math.max(-1, ...(await list('expenseCategories')).filter((x) => x.name !== 'Other').map((x) => x.ord ?? 0)) + 1;
      for (const name of newCats) { await setDoc(ref('expenseCategories', slug(name)), { name, ord: ord++, subs: [] }); await audit(null, 'expense_category.add', 'expense_category', slug(name), { name }); }
    }
    for (let i = 0; i < fresh.length; i += 150) {
      const wb = writeBatch(db);
      for (const r of fresh.slice(i, i + 150)) {
        const d = doc(collection(db, 'expenses'));
        wb.set(d, { hasPhoto: false, storeId, date: r.date, month: r.date.slice(0, 7), category: r.category, subCategory: '', payMethod: '', paidBy: r.paidBy, amountCents: r.cents, inputCurrency: r.currency, inputAmount: r.currency === 'USD' ? Math.round(r.amount * 100) / 100 : Math.round(r.amount), rate, note: r.note, imported: true, createdBy: S().uid, createdByName: S().user.name, createdTs: now() });
        auditIn(wb, storeId, 'expense.add', 'expense', d.id, { category: r.category, cents: r.cents, date: r.date, imported: true });
      }
      await wb.commit().catch(wrap('Could not import'));
    }
    return { ...out, added: fresh.length };
  }
  // Owner only: bring in old income rows. Skips a row only when the same shop, day and amount already exist (counted, so two real sales of the same size both go in). dry_run only counts.
  async function incomeImport(b) {
    if (S().user.role !== 'owner') throw forbidden('Only the owner can import old records.');
    const storeId = assertStore(b.store_id); const src = Array.isArray(b.rows) ? b.rows : [];
    if (!src.length) throw bad('BAD_INPUT', 'There are no rows to import.'); if (src.length > 400) throw bad('BAD_INPUT', 'Import at most 400 rows at a time.');
    const rate = await B.currentRate(); const rows = [];
    for (const [i, r] of src.entries()) {
      const date = dateOk(r.date); const amount = Number(r.amount);
      if (!date || !(amount > 0)) throw bad('BAD_INPUT', `Row ${i + 1} is not complete (date and amount are needed).`);
      const cents = Math.round(amount * 100); rows.push({ date, amount, cents, note: txt(r.note, 200), ref: txt(r.ref, 40).trim() });
    }
    const months = [...new Set(rows.map((r) => r.date.slice(0, 7)))]; const have = new Map();
    for (const m of months) for (const e of await list('income', where('storeId', '==', storeId), where('month', '==', m))) { const k = `${e.date}|${e.amountCents}`; have.set(k, (have.get(k) || 0) + 1); }
    const fresh = []; let skipped = 0;
    for (const r of rows) { const k = `${r.date}|${r.cents}`; if ((have.get(k) || 0) > 0) { have.set(k, have.get(k) - 1); skipped += 1; } else fresh.push(r); }
    const out = { dry_run: !!b.dry_run, to_add: fresh.length, skipped, total_usd: fresh.reduce((a, r) => a + r.amount, 0), total_khr: 0, new_categories: [] };
    if (b.dry_run || !fresh.length) return { ...out, added: 0 };
    for (let i = 0; i < fresh.length; i += 150) {
      const wb = writeBatch(db);
      for (const r of fresh.slice(i, i + 150)) {
        const d = doc(collection(db, 'income'));
        wb.set(d, { hasPhoto: false, storeId, date: r.date, month: r.date.slice(0, 7), receiptNo: r.ref, payMethod: 'bank', amountCents: r.cents, inputCurrency: 'USD', inputAmount: Math.round(r.amount * 100) / 100, rate, note: r.note, imported: true, createdBy: S().uid, createdByName: S().user.name, createdTs: now() });
        auditIn(wb, storeId, 'income.add', 'income', d.id, { receiptNo: r.ref, cents: r.cents, date: r.date, imported: true });
      }
      await wb.commit().catch(wrap('Could not import'));
    }
    return { ...out, added: fresh.length };
  }
  // Owner only: attach receipt photos to ONE existing income row (matched by shop, day and amount, first one that has no photo yet).
  async function incomeAttach(b) {
    if (S().user.role !== 'owner') throw forbidden('Only the owner can attach photos.');
    const storeId = assertStore(b.store_id); const date = dateOk(b.date); const cents = Math.round(Number(b.amount) * 100); const photos = readPhotos(b);
    if (!date || !(cents > 0) || !photos.length) throw bad('BAD_INPUT', 'Date, amount and photos are needed.');
    const rows = (await list('income', where('storeId', '==', storeId), where('month', '==', date.slice(0, 7)))).filter((e) => e.date === date && e.amountCents === cents && !e.hasPhoto);
    if (!rows.length) return { attached: 0 };
    rows.sort((a, c) => (a.createdTs || 0) - (c.createdTs || 0)); const e = rows[0];
    const wb = writeBatch(db); wb.set(ref('incomePhotos', e.id), photoDoc(storeId, photos)); wb.update(ref('income', e.id), { hasPhoto: true });
    await wb.commit().catch(wrap('Could not attach')); return { attached: 1, id: e.id };
  }
  async function expenseDelete(id) {
    need('expenses.manage'); const e = await read('expenses', id); if (!e) throw notFound('Expense not found.'); assertStore(e.storeId);
    const wb = writeBatch(db); wb.delete(ref('expenses', id)); if (e.hasPhoto) wb.delete(ref('expensePhotos', id)); auditIn(wb, e.storeId, 'expense.delete', 'expense', id, { category: e.category, cents: e.amountCents, date: e.date, note: e.note });
    await wb.commit().catch(wrap('Could not delete')); return { ok: true };
  }

  // ---------- income: one entry per paper receipt ----------
  const incView = (e) => ({ id: e.id, store_id: e.storeId, date: e.date, time: e.time || '', receipt_no: e.receiptNo, pay_method: e.payMethod || '', amount_cents: e.amountCents, input_currency: e.inputCurrency, input_amount: e.inputAmount, note: e.note || '', has_photo: !!e.hasPhoto, created_by_name: e.createdByName, created_ts: e.createdTs });
  // ---------- weekly tasks: the Wednesday meeting tracker ----------
  const dayAdd = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
  const weekOf = (d) => { const dow = (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7; return dayAdd(d, -dow); }; // Monday of that week
  const taskView = (t) => ({ id: t.id, week: t.weekStart, title: t.title, assignee_id: t.assigneeId || '', assignee_name: t.assigneeName || '', store_id: t.storeId ?? null, status: t.status || 'todo', due: t.due || '', note: t.note || '', created_by: t.createdBy || '', created_by_name: t.createdByName || '', carried: !!t.carriedFrom, done_ts: t.doneTs || 0 });
  const TSTATUS = ['todo', 'doing', 'done'];
  async function tasksList(q) {
    need('tasks.use'); const week = weekOf(dateOk(q.week) || dateOf(now()));
    const rows = await list('weeklyTasks', where('weekStart', '==', week));
    const prevRows = await list('weeklyTasks', where('weekStart', '==', dayAdd(week, -7)));
    const carried = new Set(rows.map((r) => r.carriedFrom).filter(Boolean));
    const people = (await list('staffDirectory')).filter((r) => r.active !== false && r.name).map((r) => ({ id: r.id, name: r.name, store_ids: (r.storeIds || []).map(Number) })).sort((a, b) => a.name.localeCompare(b.name));
    rows.sort((a, b) => (a.createdTs || 0) - (b.createdTs || 0));
    // Earlier task titles (last 12 weeks) so typing the first letters can suggest the full text.
    const seen = new Map(); for (const r of await list('weeklyTasks', where('weekStart', '>=', dayAdd(week, -84)))) { const k = String(r.title || '').trim(); if (k) seen.set(k.toLowerCase(), { t: k, n: (seen.get(k.toLowerCase()) || { n: 0 }).n + 1 }); }
    const titles = [...seen.values()].sort((a, b) => b.n - a.n || a.t.localeCompare(b.t)).slice(0, 150).map((x) => x.t);
    return { week, titles, week_end: dayAdd(week, 6), meeting: dayAdd(week, 2), prev_open: prevRows.filter((r) => r.status !== 'done' && !carried.has(r.id)).length, people, photos: await staffPhotos(), rows: rows.map(taskView) };
  }
  // Small staff pictures live in their own collection (not in the public staff list, not in the change log).
  async function staffPhotos() { const m = {}; for (const r of await list('staffPhotos').catch(() => [])) if (r.photo) m[r.id] = r.photo; return m; }
  async function staffPhotoSet(id, b) {
    need('users.manage'); if (!(await read('users', id))) throw bad('NOT_FOUND', 'Person not found.');
    if (b.photo === null || b.photo === '') { await fs.deleteDoc(ref('staffPhotos', id)).catch(() => {}); return { ok: true }; }
    const ph = String(b.photo || ''); if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(ph) || ph.length > 60000) throw bad('BAD_INPUT', 'Choose a smaller picture.');
    await setDoc(ref('staffPhotos', id), { photo: ph, ts: now(), setBy: S().uid }); return { ok: true };
  }
  // Last 4 weeks, per person: how many tasks were finished (for the little bars at the bottom of Weekly tasks).
  async function tasksHistory(q) {
    need('tasks.use'); const week = weekOf(dateOk(q.week) || dateOf(now())); const weeks = [-3, -2, -1, 0].map((n) => dayAdd(week, n * 7));
    const rows = await list('weeklyTasks', where('weekStart', '>=', weeks[0])); const by = new Map();
    for (const r of rows) { if (r.weekStart > week) continue; const k = r.assigneeId || r.assigneeName; if (!by.has(k)) by.set(k, { id: k, name: r.assigneeName || '?', weeks: weeks.map(() => ({ done: 0, total: 0 })) }); const i = weeks.indexOf(r.weekStart); if (i >= 0) { by.get(k).weeks[i].total += 1; if (r.status === 'done') by.get(k).weeks[i].done += 1; } }
    return { weeks, people: [...by.values()].sort((a, b) => a.name.localeCompare(b.name)) };
  }
  async function tasksAdd(b) {
    need('tasks.use'); const title = txt(b.title, 200).trim(); if (!title) throw bad('BAD_INPUT', 'Write the task.');
    const week = weekOf(dateOk(b.week) || dateOf(now())); const people = await list('staffDirectory');
    const who = people.find((p) => p.id === b.assignee_id) || null; const assigneeId = who ? who.id : S().uid; const assigneeName = who ? who.name : S().user.name;
    const sid = b.store_id == null || b.store_id === '' ? null : Number(b.store_id);
    const r = doc(collection(db, 'weeklyTasks'));
    await setDoc(r, { weekStart: week, title, assigneeId, assigneeName, storeId: Number.isFinite(sid) ? sid : null, status: 'todo', due: dateOk(b.due) || '', note: txt(b.note, 300), createdBy: S().uid, createdByName: S().user.name, createdTs: now() }).catch(wrap('Could not save the task'));
    return { id: r.id };
  }
  async function tasksUpdate(id, b) {
    need('tasks.use'); const t = await read('weeklyTasks', id); if (!t) throw notFound('Task not found.');
    const up = {}; // everyone on the team can edit any task; the team can delete too
    if (b.status !== undefined) { if (!TSTATUS.includes(b.status)) throw bad('BAD_INPUT', 'Unknown status.'); up.status = b.status; up.doneTs = b.status === 'done' ? now() : 0; }
    if (b.title !== undefined) { const v = txt(b.title, 200).trim(); if (!v) throw bad('BAD_INPUT', 'Write the task.'); up.title = v; }
    if (b.note !== undefined) up.note = txt(b.note, 300);
    if (b.due !== undefined) up.due = dateOk(b.due) || '';
    if (b.store_id !== undefined) { const sid = b.store_id === null || b.store_id === '' ? null : Number(b.store_id); up.storeId = Number.isFinite(sid) ? sid : null; }
    if (b.assignee_id !== undefined) { const who = (await list('staffDirectory')).find((p) => p.id === b.assignee_id); if (!who) throw bad('BAD_INPUT', 'Choose a person.'); up.assigneeId = who.id; up.assigneeName = who.name; }
    if (!Object.keys(up).length) return { ok: true };
    await updateDoc(ref('weeklyTasks', id), up).catch(wrap('Could not save the task')); return { ok: true };
  }
  async function tasksDelete(id) {
    need('tasks.use'); const t = await read('weeklyTasks', id); if (!t) throw notFound('Task not found.');
    await B.deps.fs.deleteDoc(ref('weeklyTasks', id)).catch(wrap('Could not delete the task')); return { ok: true };
  }
  // Copies every unfinished task of the week before into this week (once; the old ones stay as history).
  async function tasksCarry(b) {
    need('tasks.use'); const to = weekOf(dateOk(b.week) || dateOf(now())); const from = dayAdd(to, -7);
    const [old, cur] = [await list('weeklyTasks', where('weekStart', '==', from)), await list('weeklyTasks', where('weekStart', '==', to))];
    const done = new Set(cur.map((r) => r.carriedFrom).filter(Boolean)); const open = old.filter((r) => r.status !== 'done' && !done.has(r.id));
    if (!open.length) return { copied: 0 };
    const wb = writeBatch(db);
    for (const t of open) wb.set(doc(collection(db, 'weeklyTasks')), { weekStart: to, title: t.title, assigneeId: t.assigneeId || '', assigneeName: t.assigneeName || '', storeId: t.storeId ?? null, status: 'todo', due: '', note: t.note || '', carriedFrom: t.id, createdBy: S().uid, createdByName: S().user.name, createdTs: now() });
    await wb.commit().catch(wrap('Could not carry the tasks over')); return { copied: open.length };
  }

  async function incomeList(q) {
    need('income.add'); const ids = await storesInScope(q.store_id || S().storeId); const month = monthOk(q.month); const rows = [];
    // A date range (quick buttons or custom From-To) wins over the month, same as Expenses.
    let from = `${month}-01`; let to = `${month}-31`; const f = dateOk(q.from); const t = dateOk(q.to);
    if (f && t && f <= t && Date.parse(t) - Date.parse(f) <= 400 * 86400000) { from = f; to = t; }
    for (const id of ids) for (const m of monthsBetween(from.slice(0, 7), to.slice(0, 7))) for (const r of await list('income', where('storeId', '==', id), where('month', '==', m))) if (r.date >= from && r.date <= to) rows.push(r);
    rows.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.createdTs - a.createdTs));
    const byMethod = {}; let total = 0; for (const r of rows) { const k = r.payMethod || 'other'; byMethod[k] = (byMethod[k] || 0) + r.amountCents; total += r.amountCents; }
    // Net income = income minus the expenses recorded in the same dates, for each shop (needs expense access).
    let shops = null;
    if (can('expenses.manage')) {
      const exp = await expensesFor(ids, from, to); const names = Object.fromEntries((await B.loadStores()).map((s) => [s.id, s.name]));
      shops = ids.map((id) => { const inc = rows.filter((r) => r.storeId === id).reduce((a, r) => a + r.amountCents, 0); const ex = exp.filter((r) => r.storeId === id).reduce((a, r) => a + r.amountCents, 0); return { store_id: id, name: names[id] || '', income_cents: inc, expense_cents: ex, net_cents: inc - ex }; });
    }
    return { month, from, to, total_cents: total, shops, expense_cents: shops ? shops.reduce((a, s) => a + s.expense_cents, 0) : null, net_cents: shops ? total - shops.reduce((a, s) => a + s.expense_cents, 0) : null, by_method: Object.entries(byMethod).map(([method, cents]) => ({ method, cents })).sort((a, b) => b.cents - a.cents), rows: rows.map(incView) };
  }
  async function incomeAdd(b) {
    need('income.add'); const storeId = assertStore(b.store_id); const date = dateOk(b.date); if (!date) throw bad('BAD_INPUT', 'Choose a date.');
    const receiptNo = txt(b.receipt_no, 40).trim().toUpperCase(); // optional: paper receipt numbers are not reliable, so nothing depends on it
    const currency = b.currency === 'KHR' ? 'KHR' : 'USD'; const amount = Number(b.amount);
    if (!(amount > 0)) throw bad('BAD_INPUT', 'Enter an amount more than zero.');
    const rate = await B.currentRate(); const cents = currency === 'USD' ? Math.round(amount * 100) : khrToUsdCents(Math.round(amount), rate);
    if (!(cents > 0)) throw bad('BAD_INPUT', 'That amount is too small.');
    // Soft warning only: same shop, same day, same amount. The person can still add it.
    if (!b.confirm) { const same = await list('income', where('storeId', '==', storeId), where('date', '==', date)); const hit = same.find((x) => x.amountCents === cents); if (hit) return { needs_confirm: true, similar: { date: hit.date, amount_cents: hit.amountCents, by: hit.createdByName || '' } }; }
    const photos = readPhotos(b); const photo = photos[0] || null;
    const wb = writeBatch(db); const r = doc(collection(db, 'income'));
    if (photo) wb.set(ref('incomePhotos', r.id), photoDoc(storeId, photos));
    wb.set(r, { hasPhoto: !!photo, storeId, date, month: date.slice(0, 7), receiptNo, payMethod: ['bank', 'cash', 'card'].includes(b.method) ? b.method : '', amountCents: cents, inputCurrency: currency, inputAmount: currency === 'USD' ? Math.round(amount * 100) / 100 : Math.round(amount), rate, note: txt(b.note, 200), createdBy: S().uid, createdByName: S().user.name, createdTs: now() });
    auditIn(wb, storeId, 'income.add', 'income', r.id, { receiptNo, cents, date }); await wb.commit().catch(wrap('Could not save the income'));
    return { id: r.id };
  }
  async function incomePhoto(id) {
    need('income.add'); const e = await read('income', id); if (!e) throw notFound('Entry not found.'); assertStore(e.storeId);
    const p = await read('incomePhotos', id); if (!p) throw notFound('No photo for this entry.'); return { photo: p.photo, photo2: p.photo2 || null, photo3: p.photo3 || null };
  }
  // Edit an existing expense or income entry. Managers/owners only (same as delete). The server-written change log records who changed what, with the old and new values.
  async function moneyPatch(e, b) {
    const up = {};
    if (b.date !== undefined) { const d = dateOk(b.date); if (!d) throw bad('BAD_INPUT', 'Choose a date.'); up.date = d; up.month = d.slice(0, 7); }
    if (b.method !== undefined) up.payMethod = ['bank', 'cash', 'card'].includes(b.method) ? b.method : '';
    if (b.note !== undefined) up.note = txt(b.note, 200);
    if (b.amount !== undefined) {
      const currency = b.currency === 'KHR' ? 'KHR' : (b.currency === 'USD' ? 'USD' : e.inputCurrency || 'USD'); const amount = Number(b.amount);
      if (!(amount > 0)) throw bad('BAD_INPUT', 'Enter an amount more than zero.');
      const same = currency === e.inputCurrency && Math.abs(amount - Number(e.inputAmount)) < 0.005;
      if (!same) { const rate = await B.currentRate(); const cents = currency === 'USD' ? Math.round(amount * 100) : khrToUsdCents(Math.round(amount), rate); if (!(cents > 0)) throw bad('BAD_INPUT', 'That amount is too small.'); Object.assign(up, { amountCents: cents, inputCurrency: currency, inputAmount: currency === 'USD' ? Math.round(amount * 100) / 100 : Math.round(amount), rate }); }
    }
    return up;
  }
  async function expenseUpdate(id, b) {
    need('expenses.manage'); const e = await read('expenses', id); if (!e) throw notFound('Expense not found.'); assertStore(e.storeId);
    const up = await moneyPatch(e, b);
    if (b.category !== undefined) { const c = txt(b.category, 40).trim(); if (!c) throw bad('BAD_INPUT', 'Choose a category.'); up.category = c; }
    if (b.sub !== undefined) up.subCategory = txt(b.sub, 40).trim();
    if (b.paid_by !== undefined) up.paidBy = txt(b.paid_by, 60).trim();
    const add = readPhotos({ photos: b.add_photos }); let merged = null;
    if (add.length) { const old = await read('expensePhotos', id); merged = [...(old ? photoList(old) : []), ...add].slice(0, 3); up.hasPhoto = true; }
    if (!Object.keys(up).length) return { ok: true };
    const wb = writeBatch(db); wb.update(ref('expenses', id), up); if (merged) wb.set(ref('expensePhotos', id), photoDoc(e.storeId, merged)); auditIn(wb, e.storeId, 'expense.edit', 'expense', id, { category: up.category || e.category, cents: up.amountCents ?? e.amountCents, date: up.date || e.date });
    await wb.commit().catch(wrap('Could not save the change')); return { ok: true };
  }
  async function incomeUpdate(id, b) {
    need('expenses.manage'); const e = await read('income', id); if (!e) throw notFound('Entry not found.'); assertStore(e.storeId);
    const up = await moneyPatch(e, b);
    if (b.receipt_no !== undefined) up.receiptNo = txt(b.receipt_no, 40).trim().toUpperCase();
    if (b.by_name !== undefined) { const n = txt(b.by_name, 60).trim(); if (n) up.createdByName = n; }
    const add = readPhotos({ photos: b.add_photos }); let merged = null;
    if (add.length) { const old = await read('incomePhotos', id); merged = [...(old ? photoList(old) : []), ...add].slice(0, 3); up.hasPhoto = true; }
    if (!Object.keys(up).length) return { ok: true };
    const wb = writeBatch(db); wb.update(ref('income', id), up); if (merged) wb.set(ref('incomePhotos', id), photoDoc(e.storeId, merged)); auditIn(wb, e.storeId, 'income.edit', 'income', id, { receiptNo: e.receiptNo, cents: up.amountCents ?? e.amountCents, date: up.date || e.date });
    await wb.commit().catch(wrap('Could not save the change')); return { ok: true };
  }

  async function incomeDelete(id) {
    need('expenses.manage'); const e = await read('income', id); if (!e) throw notFound('Entry not found.'); assertStore(e.storeId);
    const wb = writeBatch(db); wb.delete(ref('income', id)); if (e.hasPhoto) wb.delete(ref('incomePhotos', id)); auditIn(wb, e.storeId, 'income.delete', 'income', id, { receiptNo: e.receiptNo, cents: e.amountCents, date: e.date });
    await wb.commit().catch(wrap('Could not delete')); return { ok: true };
  }

  // ---------- invoices that came in from the shop Telegram groups: wait here until a manager or owner approves ----------
  const pendView = (e) => ({ id: e.id, store_id: e.storeId, date: e.date, amount_cents: e.amountCents || 0, total_cents: e.totalCents || 0, paid_cents: e.paidCents || 0, transfer_cents: e.transferCents || 0, note: e.note || '', receipt_no_read: e.receiptNoRead || '', questions: e.questions || [], warnings: e.warnings || [], photo_count: e.photoCount || 0, msg_date: e.msgDate || '', msg_time: e.msgTime || '', created_ts: e.createdTs });
  async function pendingScope(sel) { if (String(sel) === 'all') return (can('dashboard.all_stores') ? (await B.loadStores()).filter((s) => s.active !== false).map((s) => s.id) : S().stores); return [assertStore(sel)]; }
  async function pendingList(q) {
    need('income.approve'); const ids = await pendingScope(q.store_id || S().storeId); const rows = [];
    for (const id of ids) rows.push(...(await list('incomePending', where('storeId', '==', id), where('status', '==', 'pending'))));
    rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.createdTs - b.createdTs));
    return { rows: rows.map(pendView) };
  }
  async function pendingCount() {
    if (!can('income.approve')) return { count: 0 };
    let n = 0; for (const id of await pendingScope('all')) n += (await list('incomePending', where('storeId', '==', id), where('status', '==', 'pending'))).length;
    return { count: n };
  }
  async function pendingPhotos(id) {
    need('income.approve'); const e = await read('incomePending', id); if (!e) throw notFound('Not found.'); assertStore(e.storeId);
    const p = await read('incomePendingPhotos', id); return { photos: (p && p.photos) || [] };
  }
  async function pendingApprove(id, b) {
    need('income.approve'); const e = await read('incomePending', id); if (!e || e.status !== 'pending') throw notFound('This invoice was already handled.'); const storeId = assertStore(e.storeId);
    const date = dateOk(b.date) || e.date; if (!date) throw bad('BAD_INPUT', 'Choose a date.');
    const amount = Number(b.amount); if (!(amount > 0)) throw bad('BAD_INPUT', 'Enter an amount more than zero.');
    const cents = Math.round(amount * 100); const rate = await B.currentRate(); const p = await read('incomePendingPhotos', id); const photos = (p && p.photos) || [];
    const wb = writeBatch(db); const r = doc(collection(db, 'income'));
    if (photos.length) wb.set(ref('incomePhotos', r.id), { storeId, photo: photos[0], ...(photos[1] ? { photo2: photos[1] } : {}) });
    wb.set(r, { hasPhoto: photos.length > 0, storeId, date, ...(e.msgTime ? { time: e.msgTime } : {}), month: date.slice(0, 7), receiptNo: '', payMethod: 'bank', amountCents: cents, inputCurrency: 'USD', inputAmount: Math.round(amount * 100) / 100, rate, note: txt(b.note ?? e.note, 200), createdBy: S().uid, createdByName: S().user.name, createdTs: now(), source: 'telegram', pendingId: id });
    wb.update(ref('incomePending', id), { status: 'approved', approvedBy: S().uid, approvedTs: now(), incomeId: r.id });
    if (p) wb.delete(ref('incomePendingPhotos', id));
    auditIn(wb, storeId, 'income.approve', 'income', r.id, { cents, date, pendingId: id }); await wb.commit().catch(wrap('Could not approve'));
    return { id: r.id };
  }
  async function pendingReject(id) {
    need('income.approve'); const e = await read('incomePending', id); if (!e || e.status !== 'pending') throw notFound('This invoice was already handled.'); const storeId = assertStore(e.storeId);
    const wb = writeBatch(db); wb.update(ref('incomePending', id), { status: 'rejected', rejectedBy: S().uid, rejectedTs: now() }); wb.delete(ref('incomePendingPhotos', id));
    auditIn(wb, storeId, 'income.reject', 'income_pending', id, {}); await wb.commit().catch(wrap('Could not reject')); return { ok: true };
  }
  // The server-written change log (who added, edited or deleted what). Owners only.
  async function changeLogList(q) {
    need('settings.manage'); const t = dateOf(now()); const from = dateOk(q.from) || t; const to = dateOk(q.to) || t;
    const a = Date.parse(`${from}T00:00:00+07:00`); const z = Date.parse(`${to}T23:59:59.999+07:00`);
    const rows = (await list('changeLog', where('ts', '>=', a), where('ts', '<=', z))).sort((x, y) => y.ts - x.ts).slice(0, 500);
    const users = new Map((await list('users')).map((u) => [u.id, u.name]));
    return { rows: rows.map((r) => ({ id: r.id, ts: r.ts, col: r.col, doc_id: r.docId, action: r.action, user_id: r.userId, user_name: r.userName || users.get(r.userId) || (r.userId ? String(r.userId).slice(0, 6) : 'system'), store_id: r.storeId, summary: r.summary, changes: r.changes || [] })) };
  }
  // Owner settings for the Telegram invoice reader: which group belongs to which shop, and which AI reads the photos.
  async function invoiceSettingsGet() {
    need('settings.manage'); const x = (await read('settings', 'invoice')) || {}; const seen = await list('telegramGroups');
    return { enabled: !!x.enabled, totals: x.totals !== false, provider: x.provider === 'claude' ? 'claude' : 'gemini', groups: x.groups || {}, ownerGroup: x.ownerGroup || '', seen: seen.sort((a, b) => b.ts - a.ts).map((g) => ({ chat_id: g.id, title: g.title || '', ts: g.ts })) };
  }
  async function invoiceSettingsSave(b) {
    need('settings.manage'); const groups = {}; for (const [k, v] of Object.entries(b.groups || {})) if (/^-?\d{5,20}$/.test(k) && Number.isInteger(Number(v)) && Number(v) > 0) groups[k] = Number(v);
    const prev = (await read('settings', 'invoice')) || {}; // keep the AI model name if one was set
    await setDoc(ref('settings', 'invoice'), { ...(prev.model ? { model: prev.model } : {}), enabled: !!b.enabled, totals: b.totals !== false, provider: b.provider === 'claude' ? 'claude' : 'gemini', groups, ownerGroup: /^-?\d{5,20}$/.test(String(b.ownerGroup || '')) && !groups[b.ownerGroup] ? String(b.ownerGroup) : '', ts: now(), setBy: S().uid }); await audit(null, 'invoice.settings', 'settings', 'invoice', { groups: Object.keys(groups).length }); return { ok: true };
  }

  // ---------- attendance ----------
  const swOf = async (storeId) => (await B.loadStores()).find((s) => s.id === Number(storeId))?.switches;
  const lateInfo = (a, sw) => { const start = a.schedStart ?? sw?.work_start_minutes ?? 540; const grace = sw?.late_grace_minutes ?? 0; const mins = localMinutes(a.inTs) - start; return { late_minutes: mins > grace ? mins : 0, late: mins > grace && !a.excused }; };
  const earlyInfo = (a) => { if (a.outTs == null || a.schedEnd == null) return 0; const m = a.schedEnd - localMinutes(a.outTs); return m > 0 && m < 720 ? m : 0; };
  // A half day of approved leave moves the working hours: a morning off starts the day at the middle of the shift, an afternoon off ends it there.
  const halfMid = (start, end) => (end != null ? Math.round((start + end) / 2 / 30) * 30 : 780);
  const schedOf = async (uid, storeId) => {
    const d = await read('staffDirectory', uid).catch(() => null);
    const out = { schedStart: Number.isInteger(d?.workStartMin) ? d.workStartMin : null, schedEnd: Number.isInteger(d?.workEndMin) ? d.workEndMin : null, dayOff: Number.isInteger(d?.dayOff) ? d.dayOff : null };
    if (storeId != null) {
      const today = dateOf(now()); const h = (await list('leaveRequests', where('userId', '==', uid)).catch(() => [])).find((x) => x.status === 'approved' && x.half && x.from === today);
      if (h) { const sw = await swOf(storeId); const mid = halfMid(out.schedStart ?? sw?.work_start_minutes ?? 540, out.schedEnd); if (h.half === 'am') out.schedStart = mid; else if (out.schedEnd != null) out.schedEnd = mid; }
      out.baseStart = out.schedStart;
      const ask = await read('lateAsks', `${today}_${uid}`).catch(() => null);
      if (ask && ask.status === 'approved' && Number.isInteger(ask.arriveMin) && ask.arriveMin > (out.schedStart ?? (await swOf(storeId))?.work_start_minutes ?? 540)) out.schedStart = ask.arriveMin;
    }
    return out;
  };
  const attView = (a, sw) => ({ id: a.id, store_id: a.storeId, user_id: a.userId, user_name: a.userName, date: a.date, in_ts: a.inTs, out_ts: a.outTs ?? null, manual: !!a.manual, excused: !!a.excused, excuse_reason: a.excuseReason || '', has_selfie: !!a.selfie, dist_m: a.distM ?? null, sched_start: a.schedStart ?? null, sched_end: a.schedEnd ?? null, left_early_minutes: earlyInfo(a), auto_out: !!a.autoOut, leave_reason: a.leaveReason || '', leave_ok: a.leaveOk ?? null, leave_by_name: a.leaveByName || '', ...lateInfo(a, sw) });
  // The admin's own clock-ins are never counted anywhere, including ones saved before the admin flag existed.
  const isAdminRec = (x) => !!x.admin || (!!S().superUid && x.userId === S().superUid);
  const attId = (storeId, uid, date) => `${storeId}_${uid}_${date}`;
  // Per-shop clock-in check the owner can switch on: shop location. A live selfie is always required.
  const checksOf = async (storeId) => { const c = (await read('settings', 'attendanceChecks'))?.stores?.[String(storeId)] || {}; return { geo: c.lat != null && c.lng != null ? { lat: c.lat, lng: c.lng, radius: c.radius || 150 } : null }; };
  const meters = (a, b, c, d) => { const R = 6371000; const r = (x) => (x * Math.PI) / 180; const h = Math.sin(r(c - a) / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(r(d - b) / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
  async function attSettings(q) { need('attendance.manage'); const storeId = assertStore(q.store_id || S().storeId); return { store_id: storeId, ...(await checksOf(storeId)) }; }
  async function attSettingsSave(b) {
    if (S().user.role !== 'owner') throw forbidden('Only the owner can change the clock-in checks.');
    const storeId = assertStore(b.store_id); const all = (await read('settings', 'attendanceChecks'))?.stores || {}; const cur = all[String(storeId)] || {};
    const next = { ...cur };
    if (b.clear_location) { delete next.lat; delete next.lng; }
    if (b.lat != null && b.lng != null) { const la = Number(b.lat); const lo = Number(b.lng); if (!(Math.abs(la) <= 90 && Math.abs(lo) <= 180)) throw bad('BAD_INPUT', 'That location is not valid.'); next.lat = la; next.lng = lo; }
    if (b.radius != null) { const r = Math.round(Number(b.radius)); if (!(r >= 30 && r <= 2000)) throw bad('BAD_INPUT', 'Choose a distance between 30 and 2000 metres.'); next.radius = r; }
    all[String(storeId)] = next; await setDoc(ref('settings', 'attendanceChecks'), { stores: all, ts: now(), setBy: S().uid }).catch(wrap('Could not save'));
    await audit(storeId, 'attendance.checks', 'settings', 'attendanceChecks', { geo: next.lat != null, radius: next.radius || null }); return attSettings({ store_id: storeId });
  }
  async function attSelfie(id) {
    need('attendance.manage'); const a = await read('attendance', id); if (!a) throw notFound(); assertStore(a.storeId); if (!a.selfie) throw notFound('No photo for this record.'); return { selfie: a.selfie };
  }
  async function attMine(q) {
    need('attendance.use'); const storeId = assertStore(q.store_id || S().storeId); const date = dateOf(now());
    const a = await read('attendance', attId(storeId, S().uid, date)); const sw = await swOf(storeId);
    const mySched = await schedOf(S().uid, storeId);
    const lAsk = await read('lateAsks', `${date}_${S().uid}`).catch(() => null); const baseStart = mySched.baseStart ?? mySched.schedStart ?? sw.work_start_minutes;
    const late_ask = { can_ask: !a && !S().isSuper && !lAsk && localMinutes(now()) < baseStart, start_minutes: baseStart, end_minutes: mySched.schedEnd ?? null, mine: lAsk ? { status: lAsk.status, arrive_minutes: lAsk.arriveMin, reason: lAsk.reason, by: lAsk.decidedByName || null } : null };
    const yday = dateOf(now() - 864e5); const ya = S().isSuper ? null : await read('attendance', attId(storeId, S().uid, yday)).catch(() => null);
    if (a && !(await read('attendancePresence', `${date}_${S().uid}`).catch(() => null))) { const li = lateInfo(a, sw); await setDoc(ref('attendancePresence', `${date}_${S().uid}`), { date, userId: S().uid, userName: a.userName || S().user.name, storeId, inTs: a.inTs, outTs: a.outTs ?? null, late: li.late, lateMin: li.late_minutes, earlyMin: Math.max(0, (a.schedStart ?? sw?.work_start_minutes ?? 540) - localMinutes(a.inTs)), feeCents: li.late ? await deductionCents().catch(() => 0) : 0, leftEarlyMin: earlyInfo(a) }).catch(() => {}); }
    return { date, my_start_minutes: mySched.schedStart ?? sw.work_start_minutes, my_end_minutes: mySched.schedEnd, checks: await checksOf(storeId), record: a ? attView(a, sw) : null, late_ask, forgot: ya && ya.autoOut ? { date: yday, out_ts: ya.outTs ?? null } : null, work_start_minutes: sw.work_start_minutes, late_grace_minutes: sw.late_grace_minutes, late_fee_cents: await deductionCents().catch(() => 500) };
  }
  async function clockIn(b) {
    need('attendance.use'); const storeId = assertStore(b.store_id); const t = now(); const date = dateOf(t); const id = attId(storeId, S().uid, date);
    // The super admin can clock in any time, anywhere, as often as wanted; those records are marked admin and never counted anywhere.
    const adm = !!S().isSuper;
    if (await read('attendance', id)) { if (!adm) throw bad('ALREADY_IN', 'You have already clocked in today.'); const wb = writeBatch(db); wb.delete(ref('attendance', id)); wb.delete(ref('attendancePresence', `${date}_${S().uid}`)); await wb.commit().catch(wrap('Could not clock in again')); }
    const chk = await checksOf(storeId); let selfie = null; let distM = null; const sch = await schedOf(S().uid, storeId);
    if (chk.geo && !adm) {
      const la = Number(b.lat); const lo = Number(b.lng); const acc = Math.min(Math.max(Number(b.acc) || 0, 0), 50);
      if (!Number.isFinite(la) || !Number.isFinite(lo) || b.lat == null) throw bad('NO_LOCATION', 'Allow your phone to share its location, then try again.');
      distM = Math.round(meters(chk.geo.lat, chk.geo.lng, la, lo));
      if (distM > chk.geo.radius + acc) throw bad('TOO_FAR', `You are about ${distM} m from the shop. Clock in when you are at the shop.`);
    }
    if (!adm) {
      if (typeof b.selfie !== 'string' || !b.selfie.startsWith('data:image/jpeg') || b.selfie.length > 150000) throw bad('SELFIE_REQUIRED', 'Take a selfie to clock in.');
      selfie = b.selfie;
    }
    await setDoc(ref('attendance', id), { storeId, userId: S().uid, userName: S().user.name, date, month: date.slice(0, 7), inTs: t, outTs: null, manual: false, excused: false, ...(adm ? { admin: true } : {}), ...(selfie ? { selfie } : {}), ...(distM != null ? { distM } : {}), ...(sch.schedStart != null ? { schedStart: sch.schedStart } : {}), ...(sch.schedEnd != null ? { schedEnd: sch.schedEnd } : {}) }).catch(wrap('Could not clock in'));
    // Simple "who is in" board for the team: a small copy of the arrival, readable by everyone signed in.
    { const sw0 = await swOf(storeId); const li = lateInfo({ inTs: t, schedStart: sch.schedStart, excused: false }, sw0); await setDoc(ref('attendancePresence', `${date}_${S().uid}`), { date, userId: S().uid, userName: S().user.name, storeId, inTs: t, outTs: null, ...(adm ? { admin: true } : {}), late: li.late, lateMin: li.late_minutes, earlyMin: Math.max(0, (sch.schedStart ?? sw0?.work_start_minutes ?? 540) - localMinutes(t)), feeCents: li.late ? await deductionCents().catch(() => 0) : 0, leftEarlyMin: 0 }).catch(() => {}); }
    return attMine({ store_id: storeId });
  }
  async function clockOut(b) {
    need('attendance.use'); const storeId = assertStore(b.store_id); const date = dateOf(now()); const id = attId(storeId, S().uid, date);
    const a = await read('attendance', id); if (!a) throw bad('NOT_IN', 'You have not clocked in today.'); if (a.outTs && !S().isSuper) throw bad('ALREADY_OUT', 'You have already clocked out.');
    // Same place rule as clocking in (no selfie): leaving from home would hide an early leave.
    { const chk = await checksOf(storeId); if (chk.geo && !S().isSuper) {
      const la = Number(b.lat); const lo = Number(b.lng); const acc = Math.min(Math.max(Number(b.acc) || 0, 0), 50);
      if (!Number.isFinite(la) || !Number.isFinite(lo) || b.lat == null) throw bad('NO_LOCATION', 'Allow your phone to share its location, then try again.');
      const distM = Math.round(meters(chk.geo.lat, chk.geo.lng, la, lo));
      if (distM > chk.geo.radius + acc) throw bad('TOO_FAR', `You are about ${distM} m from the shop. Clock out when you are at the shop.`);
    } }
    const tOut = now(); const early = earlyInfo({ outTs: tOut, schedEnd: a.schedEnd }); const reason = String(b.reason || '').trim().slice(0, 200);
    if (early > 0 && reason.length < 2 && !S().isSuper) throw bad('REASON_REQUIRED', 'You are leaving before your finishing time. Please write the reason.');
    await updateDoc(ref('attendance', id), { outTs: tOut, ...(early > 0 ? { leaveReason: reason } : {}) }).catch(wrap('Could not clock out'));
    await updateDoc(ref('attendancePresence', `${date}_${S().uid}`), { outTs: tOut, leftEarlyMin: early }).catch(() => {});
    return attMine({ store_id: storeId });
  }
  // After finishing time, if the phone is away from the shop and the person never clocked out, clock them out now. The app asks this whenever it is open after hours.
  async function awayOut(b) {
    need('attendance.use'); if (S().isSuper) return { skipped: 'admin' }; const storeId = assertStore(b.store_id); const date = dateOf(now()); const id = attId(storeId, S().uid, date);
    const a = await read('attendance', id); if (!a || a.outTs) return { skipped: 'none' };
    if (!Number.isInteger(a.schedEnd) || localMinutes(now()) < a.schedEnd) return { skipped: 'not_yet' };
    const chk = await checksOf(storeId); if (!chk.geo) return { skipped: 'no_geo' };
    const la = Number(b.lat); const lo = Number(b.lng); const acc = Math.min(Math.max(Number(b.acc) || 0, 0), 100);
    if (!Number.isFinite(la) || !Number.isFinite(lo) || b.lat == null) return { skipped: 'no_location' };
    const distM = Math.round(meters(chk.geo.lat, chk.geo.lng, la, lo)); if (distM <= chk.geo.radius + acc + 50) return { skipped: 'at_shop' };
    const tOut = now();
    await updateDoc(ref('attendance', id), { outTs: tOut, autoOut: true }).catch(wrap('Could not clock out'));
    await updateDoc(ref('attendancePresence', `${date}_${S().uid}`), { outTs: tOut, leftEarlyMin: 0 }).catch(() => {});
    return { out: true };
  }
  // Who is working today, across every shop. Only people who have clocked in today can open it.
  async function attBoard() {
    need('attendance.use'); const date = dateOf(now()); const mine = await read('attendancePresence', `${date}_${S().uid}`).catch(() => null);
    if (!mine) return { locked: true, date };
    const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
    const present = new Map((await list('attendancePresence', where('date', '==', date))).map((r) => [r.userId, r]));
    const shops = (await list('publicStores')).filter((x) => x.active !== false && x.kind !== 'warehouse');
    const staff = (await list('staffDirectory')).filter((r) => r.active !== false && (['manager', 'cashier'].includes(r.role) || (r.role === 'owner' && r.worksIn != null)));
    const shopStart = new Map(); const shopGrace = new Map(); for (const sh of shops) { const sw = await swOf(sh.id); shopStart.set(Number(sh.id), sw?.work_start_minutes ?? 540); shopGrace.set(Number(sh.id), sw?.late_grace_minutes ?? 0); }
    // Late and early are judged against the person's hours as they are set now, so a record made before the hours were set is not called on time by mistake.
    const onLeave = new Set(); const halfOf = new Map(); const leaveWhy = new Map(); for (const sh of shops) for (const x of await list('leaveRequests', where('storeId', '==', Number(sh.id))).catch(() => [])) if (x.status === 'approved' && x.from <= date && x.to >= date) { if (x.half) halfOf.set(x.userId, x.half); else { onLeave.add(x.userId); leaveWhy.set(x.userId, { reason: x.reason || '', type: x.type || '', to: x.to }); } }
    // The person's hours today: a half day of leave moves the start (morning off) or the end (afternoon off) to the middle of the shift.
    const askOf = new Map(); for (const sh of shops) for (const x of await list('lateAsks', where('storeId', '==', Number(sh.id))).catch(() => [])) if (x.date === date && x.status === 'approved' && Number.isInteger(x.arriveMin)) askOf.set(x.userId, x.arriveMin);
    const eff = (r, shopId) => { let start = Number.isInteger(r.workStartMin) ? r.workStartMin : null; let end = Number.isInteger(r.workEndMin) ? r.workEndMin : null; const h = halfOf.get(r.id); if (h) { const mid = halfMid(start ?? shopStart.get(Number(shopId)) ?? 540, end); if (h === 'am') start = mid; else if (end != null) end = mid; } const ak = askOf.get(r.id); if (ak != null && ak > (start ?? shopStart.get(Number(shopId)) ?? 540)) start = ak; return { start, end }; };
    const judge = (r, p, shopId) => { const e = eff(r, shopId); const start = e.start ?? shopStart.get(Number(shopId)); const mins = localMinutes(p.inTs) - start; const late = mins > (shopGrace.get(Number(shopId)) ?? 0); const em = e.end != null && p.outTs != null ? e.end - localMinutes(p.outTs) : null; return { late, lateMin: late ? mins : 0, early: p.outTs == null ? 0 : em != null ? (em > 0 && em < 720 ? em : 0) : (p.leftEarlyMin || 0) }; };
    // Best effort: when a manager opens the board, fix today's saved late and early flags that were made before the person's hours were set.
    if (can('attendance.manage')) for (const r of staff) { const p = present.get(r.id); if (!p || isAdminRec(p)) continue; const j = judge(r, p, p.storeId);
      if (j.late !== !!p.late || j.lateMin !== (p.lateMin || 0) || (p.outTs != null && j.early !== (p.leftEarlyMin || 0))) {
        await updateDoc(ref('attendancePresence', `${date}_${r.id}`), { late: j.late, lateMin: j.lateMin, feeCents: j.late ? await deductionCents().catch(() => 0) : 0, leftEarlyMin: j.early }).catch(() => {});
        await updateDoc(ref('attendance', attId(p.storeId, r.id, date)), { schedStart: eff(r, p.storeId).start, schedEnd: eff(r, p.storeId).end }).catch(() => {}); } }
    const leave = new Map(); if (can('attendance.manage')) for (const r of staff) { const p = present.get(r.id); if (!p || isAdminRec(p) || p.outTs == null) continue; if (judge(r, p, p.storeId).early > 0) { const a = await read('attendance', attId(p.storeId, p.userId, date)).catch(() => null); if (a) leave.set(r.id, a); } }
    const feeNow = await deductionCents().catch(() => 500);
    const out = shops.map((sh) => ({ id: sh.id, name: sh.name, people: staff.filter((r) => (r.storeIds || []).map(Number).includes(Number(sh.id)) || (r.role === 'owner' && Number(r.worksIn) === Number(sh.id)) || present.get(r.id)?.storeId === sh.id).map((r) => { const p = present.get(r.id); const lv = onLeave.has(r.id); const off = lv || (Number.isInteger(r.dayOff) && r.dayOff === dow);
      return { id: r.id, name: r.name, state: p ? (p.outTs ? 'left' : 'in') : off ? 'off' : 'not_in', ...(lv && !p ? { on_leave: true, leave_why: leaveWhy.get(r.id)?.reason || '', leave_type: leaveWhy.get(r.id)?.type || '', leave_to: leaveWhy.get(r.id)?.to || null } : {}), ...(halfOf.has(r.id) ? { half_leave: halfOf.get(r.id) } : {}), in_ts: p?.inTs ?? null, out_ts: p?.outTs ?? null, late_minutes: p ? judge(r, p, sh.id).lateMin : 0, late: p ? judge(r, p, sh.id).late : false, fee_cents: p && judge(r, p, sh.id).late && !p.excused ? feeNow : 0, excused: !!p?.excused, excuse_reason: p?.excuseReason || '', excused_by: p?.excusedByName || '', ...(p && can('attendance.manage') ? { rec_id: attId(p.storeId, r.id, date) } : {}), early_minutes: p ? judge(r, p, sh.id).early : 0, ...(leave.has(r.id) ? { att_id: leave.get(r.id).id, leave_reason: leave.get(r.id).leaveReason || '', leave_ok: leave.get(r.id).leaveOk ?? null, leave_by_name: leave.get(r.id).leaveByName || '' } : {}), sched_start: eff(r, sh.id).start ?? shopStart.get(Number(sh.id)), sched_end: eff(r, sh.id).end }; }).sort((a, b) => ({ in: 0, left: 1, not_in: 2, off: 3 }[a.state] - { in: 0, left: 1, not_in: 2, off: 3 }[b.state]) || a.name.localeCompare(b.name)) })).filter((x) => x.people.length);
    return { date, shops: out, photos: await staffPhotos() };
  }
  // ---- Leave: staff ask for days off, managers decide, approved leave shows on the board and in the plan ----
  const LEAVE_TYPES = ['annual', 'sick', 'other'];
  const isoOk = (x) => /^\d{4}-\d{2}-\d{2}$/.test(String(x || '')) && !Number.isNaN(Date.parse(`${x}T00:00:00Z`));
  const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
  const leaveDays = (from, to, dayOff) => { let n = 0; for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 864e5) { if (!(Number.isInteger(dayOff) && new Date(t).getUTCDay() === dayOff)) n++; } return n; };
  const leaveView = (x) => ({ id: x.id, user_id: x.userId, name: x.userName, store_id: x.storeId, type: x.type, from: x.from, to: x.to, days: x.days, half: x.half || null, reason: x.reason || '', status: x.status, decided_by: x.decidedByName || '', note: x.note || '', at: x.createdAt || 0 });
  // Yearly leave plan: the days each person intends to take. Staff see everyone's plan once they have submitted their own.
  const planYearNow = () => { const t = dateOf(now()); return t.slice(5, 7) === '12' ? String(Number(t.slice(0, 4)) + 1) : t.slice(0, 4); };
  async function plansOf(shops) {
    const rows = (await Promise.all((S().stores || []).map((id) => list('leavePlans', where('storeId', '==', Number(id))).catch(() => [])))).flat();
    return rows.filter((x) => x.userId !== S().uid || true).map((x) => ({ id: x.id, user_id: x.userId, name: x.userName, shop: shops.get(Number(x.storeId)) || '', year: x.year, days: x.days || [], status: x.status || 'approved' })).sort((a, b) => (a.name < b.name ? -1 : 1));
  }
  const planCheck = (days, year, today, maxM, keep = []) => {
    const ds = [...new Set((Array.isArray(days) ? days : []).map(String))].sort();
    for (const d of ds) { if (!isoOk(d) || !d.startsWith(`${year}-`)) throw bad('BAD_INPUT', 'Choose days in the plan year.'); if (d < today && !keep.includes(d)) throw bad('PAST', 'Choose days from today onwards.'); }
    const per = {}; for (const d of ds) { per[d.slice(0, 7)] = (per[d.slice(0, 7)] || 0) + 1; if (maxM > 0 && per[d.slice(0, 7)] > maxM) throw bad('MONTH_LIMIT', `You can plan only ${maxM} days in one month.`); }
    return ds;
  };
  async function planSubmit(b) {
    need('attendance.use'); if (S().isSuper) throw bad('NOT_FOR_ADMIN', 'Staff make their own plan.'); const uid = S().uid; const today = dateOf(now()); const year = String(b.year || planYearNow());
    const maxM = Number((await swOf(S().storeId))?.leave_days_per_month ?? 4);
    const id = `${uid}_${year}`; const old = await read('leavePlans', id).catch(() => null);
    const days = planCheck(b.days, year, today, maxM, old ? old.days || [] : []); if (!days.length) throw bad('BAD_INPUT', 'Pick at least one day.');
    if (old) await updateDoc(ref('leavePlans', id), { days, status: 'pending', note: '', decidedByName: '', submittedAt: now(), updatedAt: now() }).catch(wrap('Could not send'));
    else await setDoc(ref('leavePlans', id), { userId: uid, userName: S().user.name, storeId: Number(S().storeId), year, days, status: 'pending', note: '', decidedByName: '', submittedAt: now(), updatedAt: now() }).catch(wrap('Could not send'));
    await setDoc(ref('leavePlanners', uid), { userId: uid, at: now() }).catch(() => {}); return { ok: true, days: days.length };
  }
  async function planDecide(id, b) {
    need('attendance.manage'); const x = await read('leavePlans', id).catch(() => null); if (!x) throw notFound('Plan not found.'); assertStore(x.storeId);
    if (x.status !== 'pending') throw bad('NOT_PENDING', 'This plan was already decided.'); if (x.userId === S().uid && !S().isSuper) throw bad('SELF', 'Someone else must decide your own plan.');
    const ok = !!b.ok; const note = String(b.note || '').trim().slice(0, 200); if (!ok && !note) throw bad('BAD_INPUT', 'Please write the reason.');
    await updateDoc(ref('leavePlans', id), { status: ok ? 'approved' : 'rejected', decidedBy: S().uid, decidedByName: S().user.name, decidedAt: now(), note }).catch(wrap('Could not save'));
    await audit(Number(x.storeId), ok ? 'leave.plan.approve' : 'leave.plan.reject', 'leave', id, { user: x.userName, year: x.year }).catch(() => {}); return { ok: true };
  }
  async function planMove(b) {
    need('attendance.use'); const uid = S().uid; const today = dateOf(now()); const year = String(b.year || planYearNow()); const id = `${uid}_${year}`; const p = await read('leavePlans', id).catch(() => null); if (!p) throw notFound('Make your plan first.');
    const from = String(b.from || ''); const to = String(b.to || ''); if (!p.days.includes(from)) throw bad('BAD_INPUT', 'That day is not in your plan.'); if (p.days.includes(to)) throw bad('BAD_INPUT', 'That day is already in your plan.');
    const maxM = Number((await swOf(S().storeId))?.leave_days_per_month ?? 4); const days = planCheck(p.days.filter((d) => d !== from).concat(to), year, today, maxM);
    await updateDoc(ref('leavePlans', id), { days, status: 'pending', note: '', decidedByName: '', submittedAt: now(), updatedAt: now() }).catch(wrap('Could not save')); return { ok: true };
  }
  async function leaveGet() {
    need('attendance.use'); const uid = S().uid; const today = dateOf(now()); const year = today.slice(0, 4);
    const mine = (await list('leaveRequests', where('userId', '==', uid)).catch(() => [])).sort((a, b) => (b.from < a.from ? -1 : 1));
    const sw = (await swOf(S().storeId)) || {}; const allowance = Number(sw.leave_days_per_year ?? 18);
    const inYear = mine.filter((x) => x.type === 'annual' && String(x.from).startsWith(year));
    let team = null;
    if (can('attendance.manage')) {
      const rows = (await Promise.all((S().stores || []).map((id) => list('leaveRequests', where('storeId', '==', Number(id))).catch(() => [])))).flat();
      const shops = new Map((await B.loadStores()).map((x) => [x.id, x.name]));
      const view = (x) => ({ ...leaveView(x), shop: shops.get(Number(x.storeId)) || '' });
      const pending = rows.filter((x) => x.status === 'pending' && (x.userId !== uid || S().isSuper)).sort((a, b) => (a.from < b.from ? -1 : 1)).map((x) => ({ ...view(x), clash: rows.filter((y) => y.id !== x.id && y.status === 'approved' && Number(y.storeId) === Number(x.storeId) && y.from <= x.to && y.to >= x.from).map((y) => y.userName) }));
      const plan = rows.filter((x) => x.status === 'approved' && x.to >= `${year}-01-01`).sort((a, b) => (a.from < b.from ? -1 : 1)).map(view);
      const dirAll = await list('staffDirectory').catch(() => []);
      const mine = new Set((S().stores || []).map(Number));
      const people = dirAll.filter((r) => r.active !== false && r.name && r.id !== S().superUid && (['manager', 'cashier'].includes(r.role) || (r.role === 'owner' && r.worksIn != null))).map((r) => { const sid = (r.storeIds || []).map(Number).find((i) => mine.has(i)) ?? (r.role === 'owner' && mine.has(Number(r.worksIn)) ? Number(r.worksIn) : null); return sid == null ? null : { id: r.id, name: r.name, day_off: Number.isInteger(r.dayOff) ? r.dayOff : null, store_id: sid, shop: shops.get(sid) || '' }; }).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
      const plansAll = await plansOf(shops); const reqRows = (await Promise.all((S().stores || []).map((sid) => list('leavePlans', where('storeId', '==', Number(sid))).catch(() => [])))).flat().filter((x) => x.status === 'pending' && (x.userId !== uid || S().isSuper));
      team = { pending, plan, people, plans: plansAll, plan_requests: reqRows.map((x) => ({ id: x.id, name: x.userName, shop: shops.get(Number(x.storeId)) || '', year: x.year, days: x.days || [] })) };
      // Keep the staff-safe team plan in step (also fills in requests made before it existed).
      const haveB = new Set((await Promise.all((S().stores || []).map((id) => list('leaveBoard', where('storeId', '==', Number(id))).catch(() => [])))).flat().map((x) => x.id));
      for (const x of rows) if (['pending', 'approved'].includes(x.status) && x.to >= today && !haveB.has(x.id)) await setDoc(ref('leaveBoard', x.id), { userId: x.userId, userName: x.userName, storeId: x.storeId, from: x.from, to: x.to, days: x.days, ...(x.half ? { half: x.half } : {}), status: x.status }).catch(() => {});
    }
    // Planned leave days that have already passed but the person worked (clocked in): ask them to move the date.
    const dayOffMe = (await read('staffDirectory', uid).catch(() => null))?.dayOff; const unused = [];
    for (const x of mine) {
      if (x.status !== 'approved' || x.type !== 'annual' || x.half || x.from > today || x.to < addDays(today, -31)) continue;
      const worked = []; const lastD = x.to < today ? x.to : today;
      for (let t = Date.parse(`${x.from}T00:00:00Z`); t <= Date.parse(`${lastD}T00:00:00Z`); t += 864e5) { const ds = new Date(t).toISOString().slice(0, 10); if (Number.isInteger(dayOffMe) && new Date(t).getUTCDay() === dayOffMe) continue; const a = await read('attendance', `${x.storeId}_${uid}_${ds}`).catch(() => null); if (a && a.inTs) worked.push(ds); }
      if (worked.length) unused.push({ id: x.id, from: x.from, to: x.to, worked, can_move: x.to <= today });
    }
    const py = planYearNow(); const myPlan = await read('leavePlans', `${uid}_${py}`).catch(() => null);
    const covered = (d) => mine.some((x) => ['pending', 'approved'].includes(x.status) && x.from <= d && x.to >= d);
    const plan_alert = []; if (myPlan && myPlan.status !== 'rejected') for (const dd of myPlan.days) { const diff = (Date.parse(`${dd}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 864e5; if (diff > 1 || diff < -30 || covered(dd)) continue; plan_alert.push({ date: dd, when: diff === 1 ? 'tomorrow' : diff === 0 ? 'today' : 'missed' }); }
    // Staff: the whole team's plan (names and dates only), unlocked once they have made their own first request.
    let share = null;
    if (!team) {
      const ok = !!(await read('leavePlanners', uid).catch(() => null));
      if (!ok) share = { unlocked: false };
      else {
        const shops = new Map((await B.loadStores()).map((x) => [x.id, x.name]));
        const rows = (await Promise.all((S().stores || []).map((id) => list('leaveBoard', where('storeId', '==', Number(id))).catch(() => [])))).flat().filter((x) => ['approved', 'pending'].includes(x.status) && x.to >= `${year}-01-01`);
        const v = (x) => ({ id: x.id, name: x.userName, shop: shops.get(Number(x.storeId)) || '', from: x.from, to: x.to, days: x.days, half: x.half || null, status: x.status });
        const by = (a, b) => (a.from < b.from ? -1 : 1);
        share = { unlocked: true, plan: rows.filter((x) => x.status === 'approved').sort(by).map(v), pending: rows.filter((x) => x.status === 'pending').sort(by).map(v), plans: await plansOf(shops) };
      }
    }
    const meDir = await read('staffDirectory', uid).catch(() => null); const day_off = Number.isInteger(meDir?.dayOff) ? meDir.dayOff : null;
    return { today, allowance, day_off, used: inYear.filter((x) => x.status === 'approved').reduce((n, x) => n + (x.days || 0), 0), pending_days: inYear.filter((x) => x.status === 'pending').reduce((n, x) => n + (x.days || 0), 0), mine: mine.map(leaveView), team, share, unused, plan: { year: py, days: myPlan ? myPlan.days : [], submitted: !!myPlan, status: myPlan ? (myPlan.status || 'approved') : '', note: myPlan ? (myPlan.note || '') : '', decided_by: myPlan ? (myPlan.decidedByName || '') : '' }, plan_alert, max_per_month: Number(sw.leave_days_per_month ?? 4) };
  }
  async function leaveAsk(b) {
    need('attendance.use'); const forOther = b.user_id && b.user_id !== S().uid; if (forOther) need('attendance.manage'); else if (S().isSuper) throw bad('NOT_FOR_ADMIN', 'Choose the person this leave is for.');
    const type = LEAVE_TYPES.includes(b.type) ? b.type : 'annual'; const from = b.from, to = b.to || b.from; const today = dateOf(now());
    if (!isoOk(from) || !isoOk(to)) throw bad('BAD_INPUT', 'Choose the dates.'); if (to < from) throw bad('BAD_INPUT', 'The last day is before the first day.'); if (from < today) throw bad('PAST', 'Leave must start today or later.');
    if (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`) > 60 * 864e5) throw bad('TOO_LONG', 'Please ask for 60 days or fewer at a time.');
    const half = (b.half === 'am' || b.half === 'pm') && from === to ? b.half : null;
    const reason = String(b.reason || '').trim().slice(0, 200); if (type === 'other' && reason.length < 3) throw bad('REASON', 'Please write a short reason.');
    const who = forOther ? await read('staffDirectory', b.user_id).catch(() => null) : null; if (forOther && !who) throw bad('BAD_INPUT', 'Choose the person.');
    const uid = forOther ? b.user_id : S().uid; const uname = forOther ? who.name : S().user.name;
    let storeId = Number(S().storeId); if (forOther) { const sids = [...(who.storeIds || []).map(Number), ...(who.role === 'owner' && who.worksIn != null ? [Number(who.worksIn)] : [])]; storeId = sids.find((i) => (S().stores || []).map(Number).includes(i)); if (storeId == null) throw forbidden('You do not manage this person.'); }
    const dir = forOther ? who : await read('staffDirectory', S().uid).catch(() => null); const days = half ? (leaveDays(from, to, Number.isInteger(dir?.dayOff) ? dir.dayOff : null) >= 1 ? 0.5 : 0) : leaveDays(from, to, Number.isInteger(dir?.dayOff) ? dir.dayOff : null);
    if (days <= 0) throw bad('BAD_INPUT', 'Those dates are only your day off.');
    // Moving a planned leave that passed without being taken: the old request is cancelled once the new one is saved.
    let movedId = null;
    if (!forOther && b.moved_from) {
      const old = await read('leaveRequests', String(b.moved_from)).catch(() => null);
      if (old && old.userId === uid && old.status === 'approved' && old.to <= today && !old.half) {
        let all = true; for (let t = Date.parse(`${old.from}T00:00:00Z`); t <= Date.parse(`${old.to}T00:00:00Z`); t += 864e5) { if (Number.isInteger(dir?.dayOff) && new Date(t).getUTCDay() === dir.dayOff) continue; const ds = new Date(t).toISOString().slice(0, 10); const a0 = await read('attendance', `${old.storeId}_${uid}_${ds}`).catch(() => null); if (!(a0 && a0.inTs)) { all = false; break; } }
        if (all) movedId = old.id;
      }
    }
    const mine = (await list('leaveRequests', where('userId', '==', uid)).catch(() => [])).filter((x) => x.id !== movedId);
    // At most N annual days in any one month (default 4); managers and the owner recording for someone are not limited.
    if (!forOther && type === 'annual') {
      const maxM = Number((await swOf(storeId))?.leave_days_per_month ?? 4);
      if (maxM > 0) {
        const clip = (f, t, m) => { const a1 = f > `${m}-01` ? f : `${m}-01`; const e = `${m}-31`; const b1 = t < e ? t : e; return a1 <= b1 ? [a1, b1] : null; };
        const dOff = Number.isInteger(dir?.dayOff) ? dir.dayOff : null;
        for (let m = from.slice(0, 7); m <= to.slice(0, 7); m = addDays(`${m}-28`, 5).slice(0, 7)) {
          const c = clip(from, to, m); if (!c) continue; const add = half ? 0.5 : leaveDays(c[0], c[1], dOff);
          let used = 0; for (const x of mine) { if (x.type !== 'annual' || !['pending', 'approved'].includes(x.status)) continue; const cc = clip(x.from, x.to, m); if (cc) used += x.half ? 0.5 : leaveDays(cc[0], cc[1], dOff); }
          if (used + add > maxM) throw bad('MONTH_LIMIT', `You can take only ${maxM} days of leave in one month. You already have ${used} in ${m}. Please choose other dates.`);
        }
      }
    }
    if (mine.some((x) => ['pending', 'approved'].includes(x.status) && x.from <= to && x.to >= from)) throw bad('OVERLAP', forOther ? `${uname} already has leave on some of those days.` : 'You already have leave on some of those days.');
    const r = doc(collection(db, 'leaveRequests'));
    await setDoc(r, { userId: uid, userName: uname, storeId, type, from, to, days, ...(half ? { half } : {}), reason, createdAt: now(), ...(forOther ? { status: 'approved', decidedBy: S().uid, decidedByName: S().user.name, decidedAt: now(), note: '' } : { status: 'pending' }) }).catch(wrap('Could not send'));
    if (movedId) { await updateDoc(ref('leaveRequests', movedId), { status: 'cancelled', cancelledAt: now() }).catch(() => {}); await updateDoc(ref('leaveBoard', movedId), { status: 'cancelled' }).catch(() => {}); }
    await setDoc(ref('leaveBoard', r.id), { userId: uid, userName: uname, storeId, from, to, days, ...(half ? { half } : {}), status: forOther ? 'approved' : 'pending' }).catch(() => {});
    await audit(storeId, forOther ? 'leave.record' : 'leave.request', 'leave', r.id, { user: uname, from, to, days, type }).catch(() => {}); return { ok: true, id: r.id, days };
  }
  async function leaveDecide(id, b) {
    need('attendance.manage'); const x = await read('leaveRequests', id).catch(() => null); if (!x) throw notFound('Request not found.'); assertStore(x.storeId);
    if (x.status !== 'pending') throw bad('NOT_PENDING', 'This request was already decided.'); if (x.userId === S().uid && !S().isSuper) throw bad('SELF', 'Someone else must decide your own request.');
    const ok = !!b.ok; await updateDoc(ref('leaveRequests', id), { status: ok ? 'approved' : 'rejected', decidedBy: S().uid, decidedByName: S().user.name, decidedAt: now(), note: String(b.note || '').trim().slice(0, 200) }).catch(wrap('Could not save'));
    await setDoc(ref('leaveBoard', id), { userId: x.userId, userName: x.userName, storeId: x.storeId, from: x.from, to: x.to, days: x.days, ...(x.half ? { half: x.half } : {}), status: ok ? 'approved' : 'rejected' }, { merge: true }).catch(() => {});
    await audit(Number(x.storeId), ok ? 'leave.approve' : 'leave.reject', 'leave', id, { user: x.userName, from: x.from, to: x.to }).catch(() => {}); return { ok: true };
  }
  async function leaveCancel(id) {
    need('attendance.use'); const x = await read('leaveRequests', id).catch(() => null); if (!x || x.userId !== S().uid) throw notFound('Request not found.');
    if (!(x.status === 'pending' || (x.status === 'approved' && x.from > dateOf(now())))) throw bad('LOCKED', 'This leave can no longer be cancelled here. Please ask your manager.');
    await updateDoc(ref('leaveRequests', id), { status: 'cancelled', cancelledAt: now() }).catch(wrap('Could not save'));
    await updateDoc(ref('leaveBoard', id), { status: 'cancelled' }).catch(() => {}); return { ok: true };
  }
  // The attendance coach: Claude writes a short note for each person every morning (a Mac mini job) and answers their questions.
  // Everyone reads only their own note and chat; managers and the owner can read the notes of their shops.
  async function advGet() {
    need('attendance.use'); const uid = S().uid; const adm = !!S().isSuper;
    const mine = await read('attendanceAdvice', uid).catch(() => null);
    const msgs = (await list('advisorChat', where('uid', '==', uid)).catch(() => [])).sort((x, y) => (x.createdAt || 0) - (y.createdAt || 0)).slice(-40).map((m) => ({ id: m.id, role: m.role, text: m.text, at: m.createdAt || 0 }));
    let team = [];
    if (can('attendance.manage')) team = (await Promise.all((S().stores || []).map((id) => list('attendanceAdvice', where('storeId', '==', Number(id))).catch(() => [])))).flat().filter((x) => x.userId !== uid).map((x) => ({ id: x.userId, name: x.name, shop: x.shop || '', kind: x.kind, headline: x.headline || {}, stats: x.stats || {} })).sort((x, y) => (y.stats?.late_days || 0) - (x.stats?.late_days || 0) || x.name.localeCompare(y.name));
    const view = (x) => (x ? { kind: x.kind, headline: x.headline || {}, text: x.text || {}, stats: x.stats || {}, at: x.updatedAt || 0 } : null);
    return { mine: view(mine), messages: msgs, team, waiting: msgs.length > 0 && msgs[msgs.length - 1].role === 'user' };
  }
  async function advSend(b) {
    need('attendance.use');
    const text = String(b.text || '').trim(); if (text.length < 2 || text.length > 600) throw bad('BAD_INPUT', 'Write a short message (up to 600 letters).');
    const today = dateOf(now()); const mineToday = (await list('advisorChat', where('uid', '==', S().uid)).catch(() => [])).filter((m) => m.role === 'user' && dateOf(m.createdAt) === today);
    if (mineToday.length >= 20) throw bad('LIMIT', 'You have asked many questions today. Please try again tomorrow.');
    const r = doc(collection(db, 'advisorChat')); await setDoc(r, { uid: S().uid, name: S().user.name, role: 'user', text, lang: b.lang === 'km' ? 'km' : 'en', status: 'new', createdAt: now() }).catch(wrap('Could not send'));
    return { ok: true, id: r.id };
  }
  // Rankings from the daily board copies: late, early, late fines, leaving early. Only for people who have clocked in today.
  async function attRanks(q) {
    need('attendance.use'); const today = dateOf(now()); if (!(await read('attendancePresence', `${today}_${S().uid}`).catch(() => null))) return { locked: true };
    const period = ['week', 'month', 'year'].includes(q.period) ? q.period : 'week';
    const start = period === 'week' ? weekOf(today) : period === 'month' ? `${today.slice(0, 8)}01` : `${today.slice(0, 4)}-01-01`;
    const shops = new Map((await list('publicStores')).map((x) => [Number(x.id), x.name]));
    const per = new Map();
    for (const r of (await list('attendancePresence', where('date', '>=', start))).filter((x) => !isAdminRec(x))) {
      const p = per.get(r.userId) || { id: r.userId, name: r.userName, shop: '', lateDays: 0, lateMin: 0, earlyDays: 0, earlyMin: 0, leftDays: 0, leftMin: 0, cents: 0, last: '' };
      if (r.date >= p.last) { p.last = r.date; p.shop = shops.get(Number(r.storeId)) || ''; p.name = r.userName || p.name; }
      if (r.late) { p.lateDays += 1; p.lateMin += r.lateMin || 0; p.cents += r.feeCents || 0; }
      if ((r.earlyMin || 0) > 0) { p.earlyDays += 1; p.earlyMin += r.earlyMin; }
      if ((r.leftEarlyMin || 0) > 0) { p.leftDays += 1; p.leftMin += r.leftEarlyMin; }
      per.set(r.userId, p);
    }
    const all = [...per.values()]; const top = (key, minKey, tie) => all.filter((x) => x[key] > 0 || (tie && x[tie] > 0)).sort((a, b) => b[key] - a[key] || b[minKey] - a[minKey] || a.name.localeCompare(b.name)).slice(0, 10).map((x) => ({ id: x.id, name: x.name, shop: x.shop, days: x[key], minutes: x[minKey], cents: x.cents }));
    return { period, from: start, late: top('lateDays', 'lateMin'), early: top('earlyDays', 'earlyMin'), fines: all.filter((x) => x.cents > 0).sort((a, b) => b.cents - a.cents || b.lateDays - a.lateDays).slice(0, 10).map((x) => ({ id: x.id, name: x.name, shop: x.shop, days: x.lateDays, minutes: x.lateMin, cents: x.cents })), left_early: top('leftDays', 'leftMin') };
  }
  async function attList(q) {
    need('attendance.manage'); const month = monthOk(q.month); const fee = await deductionCents();
    const all = String(q.store_id) === 'all' && can('dashboard.all_stores');
    const stores = (await B.loadStores()).filter((x) => x.active !== false && x.kind !== 'warehouse'); const ids = all ? stores.filter((x) => S().stores.includes(x.id)).map((x) => x.id) : [assertStore(q.store_id || S().storeId)];
    const nm = new Map(stores.map((x) => [x.id, x.name])); const rows = []; let sw = null;
    for (const id of ids) { const w = await swOf(id); sw = sw || w; for (const r of (await list('attendance', where('storeId', '==', id), where('month', '==', month))).filter((x) => !isAdminRec(x))) rows.push({ ...attView(r, w), store_name: nm.get(id) || '' }); }
    rows.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.user_name.localeCompare(b.user_name)));
    const per = {};
    for (const v of rows) { const p = per[v.user_id] || (per[v.user_id] = { user_id: v.user_id, user_name: v.user_name, shop: v.store_name, days: 0, late_days: 0, late_minutes: 0, fee_cents: 0, early_days: 0, early_minutes: 0 }); p.days += 1; if (v.left_early_minutes > 0) { p.early_days += 1; p.early_minutes += v.left_early_minutes; } if (v.late) { p.late_days += 1; p.late_minutes += v.late_minutes; p.fee_cents += fee; } }
    const summary = Object.values(per).sort((a, b) => b.late_days - a.late_days || b.late_minutes - a.late_minutes || a.user_name.localeCompare(b.user_name));
    return { month, store_id: all ? 'all' : ids[0], work_start_minutes: sw?.work_start_minutes ?? 540, late_grace_minutes: sw?.late_grace_minutes ?? 0, late_fee_cents: fee, total_fee_cents: summary.reduce((n, x) => n + x.fee_cents, 0), summary, rows };
  }
  async function attHours(b) {
    if (S().user.role !== 'owner') throw forbidden('Only the owner can set working hours.');
    const storeId = assertStore(b.store_id); const dir = await read('staffDirectory', b.user_id); if (!dir || !((dir.storeIds || []).map(Number).includes(storeId) || (dir.role === 'owner' && Number(dir.worksIn) === storeId))) throw bad('BAD_INPUT', 'Choose someone who works in this store.');
    const st = b.start ? parseTime(b.start) : null; const en = b.end ? parseTime(b.end) : null;
    if ((b.start && st == null) || (b.end && en == null)) throw bad('BAD_INPUT', 'Enter the times like 08:30.');
    if (st != null && en != null && en <= st) throw bad('BAD_INPUT', 'The finishing time must be after the starting time.');
    const off = b.day_off === '' || b.day_off == null ? null : Number(b.day_off); if (off != null && !(Number.isInteger(off) && off >= 0 && off <= 6)) throw bad('BAD_INPUT', 'Choose a day off.');
    await updateDoc(ref('staffDirectory', b.user_id), { workStartMin: st, workEndMin: en, dayOff: off }).catch(wrap('Could not save'));
    // If they already clocked in today, judge today's record against the new hours.
    { const today = dateOf(now()); const a = await read('attendance', attId(storeId, b.user_id, today)).catch(() => null);
      if (a && !isAdminRec(a)) { const sw = await swOf(storeId); const na = { ...a, schedStart: st, schedEnd: en }; const li = lateInfo(na, sw);
        await updateDoc(ref('attendance', a.id), { schedStart: st, schedEnd: en }).catch(() => {});
        await updateDoc(ref('attendancePresence', `${today}_${b.user_id}`), { late: li.late, lateMin: li.late_minutes, earlyMin: Math.max(0, (st ?? sw?.work_start_minutes ?? 540) - localMinutes(a.inTs)), feeCents: li.late ? await deductionCents().catch(() => 0) : 0, leftEarlyMin: earlyInfo(na) }).catch(() => {}); } }
    await audit(storeId, 'attendance.hours', 'staff', b.user_id, { start: b.start || null, end: b.end || null, dayOff: off }); return { ok: true };
  }
  async function expPayers(q) {
    need('expenses.manage'); const storeId = assertStore(q.store_id || S().storeId);
    return (await list('staffDirectory')).filter((r) => r.active !== false && (r.storeIds || []).map(Number).includes(storeId)).map((r) => ({ id: r.id, name: r.name }));
  }
  async function attStaff(q) {
    need('attendance.manage'); const storeId = assertStore(q.store_id || S().storeId);
    const rows = await list('staffDirectory'); const phones = S().user.role === 'owner' ? new Map((await list('users')).map((u) => [u.id, Array.isArray(u.phones) && u.phones.length ? u.phones : u.phone ? [u.phone] : []])) : new Map(); return rows.filter((r) => r.active !== false && ((r.storeIds || []).map(Number).includes(storeId) || (r.role === 'owner' && r.worksIn != null && Number(r.worksIn) === storeId))).map((r) => ({ id: r.id, name: r.name, role: r.role, start_min: Number.isInteger(r.workStartMin) ? r.workStartMin : null, end_min: Number.isInteger(r.workEndMin) ? r.workEndMin : null, day_off: Number.isInteger(r.dayOff) ? r.dayOff : null, phones: phones.get(r.id) || [], phone: (phones.get(r.id) || [])[0] || '' }));
  }
  const parseTime = (s) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '')); if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null; return Number(m[1]) * 60 + Number(m[2]); };
  const atLocal = (date, minutes) => Date.parse(`${date}T00:00:00Z`) - PP + minutes * 60000;
  async function attManual(b) {
    need('attendance.manage'); const storeId = assertStore(b.store_id); const date = dateOk(b.date); const inM = parseTime(b.in_time); const outM = b.out_time ? parseTime(b.out_time) : null;
    if (!date || inM == null) throw bad('BAD_INPUT', 'Choose a date and a valid arrival time (like 08:45).');
    if (b.out_time && outM == null) throw bad('BAD_INPUT', 'The leaving time is not valid.');
    if (b.user_id === S().uid && S().user.role !== 'owner') throw forbidden('You cannot edit your own attendance.');
    const dir = await read('staffDirectory', b.user_id); if (!dir || !((dir.storeIds || []).map(Number).includes(storeId) || (dir.role === 'owner' && Number(dir.worksIn) === storeId))) throw bad('BAD_INPUT', 'Choose someone who works in this store.');
    const id = attId(storeId, b.user_id, date); const old = await read('attendance', id); const sch2 = await schedOf(b.user_id);
    await setDoc(ref('attendance', id), { storeId, userId: b.user_id, userName: dir.name, date, month: date.slice(0, 7), inTs: atLocal(date, inM), outTs: outM == null ? null : atLocal(date, outM), manual: true, excused: old?.excused || false, ...(sch2.schedStart != null ? { schedStart: sch2.schedStart } : {}), ...(sch2.schedEnd != null ? { schedEnd: sch2.schedEnd } : {}) }).catch(wrap('Could not save'));
    await audit(storeId, 'attendance.manual', 'attendance', id, { by: S().uid, in: b.in_time, out: b.out_time || null }); return { id };
  }
  // Ask permission to arrive late: only before the person's own start time. If the manager approves, lateness is judged from the agreed time; otherwise it counts as late.
  async function lateAskCreate(b) {
    need('attendance.use'); if (S().isSuper) throw bad('NOT_FOR_ADMIN', 'The admin does not need to ask.'); const storeId = assertStore(b.store_id); const date = dateOf(now()); const id = `${date}_${S().uid}`;
    if (await read('lateAsks', id).catch(() => null)) throw bad('ALREADY', 'You already asked today.');
    if (await read('attendance', attId(storeId, S().uid, date))) throw bad('ALREADY_IN', 'You have already clocked in today.');
    const sch = await schedOf(S().uid, storeId); const sw = await swOf(storeId); const start = sch.baseStart ?? sch.schedStart ?? sw.work_start_minutes ?? 540;
    if (localMinutes(now()) >= start) throw bad('TOO_LATE_TO_ASK', 'It is too late to ask. You must ask before your working hours start.');
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(b.arrive || '')); const arr = m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
    if (!Number.isFinite(arr) || arr > 1439 || arr <= start || (sch.schedEnd != null && arr >= sch.schedEnd)) throw bad('BAD_INPUT', 'Choose the time you will arrive. It must be after your start time.');
    const reason = String(b.reason || '').trim().slice(0, 200); if (reason.length < 2) throw bad('REASON', 'Please write a short reason.');
    await setDoc(ref('lateAsks', id), { date, userId: S().uid, userName: S().user.name, storeId, arriveMin: arr, reason, status: 'pending', createdAt: now() }).catch(wrap('Could not send'));
    return attMine({ store_id: storeId });
  }
  async function lateAskList() {
    need('attendance.manage'); const date = dateOf(now()); const out = [];
    for (const st of (await B.loadStores()).filter((x) => x.active !== false && x.kind !== 'warehouse' && S().stores.includes(x.id))) for (const x of await list('lateAsks', where('storeId', '==', st.id)).catch(() => [])) if (x.date === date) out.push({ id: x.id || `${x.date}_${x.userId}`, user_id: x.userId, user_name: x.userName, store_name: st.name, arrive_minutes: x.arriveMin, reason: x.reason, status: x.status, mine: x.userId === S().uid, by: x.decidedByName || null });
    return { items: out.sort((a, b) => a.arrive_minutes - b.arrive_minutes) };
  }
  async function lateAskDecide(id, b) {
    need('attendance.manage'); const x = await read('lateAsks', id); if (!x) throw notFound('Request not found.'); assertStore(x.storeId);
    if (x.status !== 'pending') throw bad('NOT_PENDING', 'This request was already decided.'); if (x.userId === S().uid && S().user.role !== 'owner') throw bad('SELF', 'Someone else must decide your own request.');
    await updateDoc(ref('lateAsks', id), { status: b.approve ? 'approved' : 'rejected', decidedBy: S().uid, decidedByName: S().user.name, decidedAt: now() }).catch(wrap('Could not save'));
    await audit(x.storeId, 'attendance.late_ask', 'lateAsks', id, { approve: !!b.approve }); return { ok: true };
  }
  // Owner only: start fresh. Deletes every attendance record and late/fee entry BEFORE today, for every shop and every person. Today is kept.
  async function attResetLate(b) {
    if (!S().isSuper) throw forbidden('Only the owner can do this.');
    const today = dateOf(now()); const stores = (await B.loadStores()).filter((x) => x.kind !== 'warehouse'); let n = 0;
    const dels = [];
    for (const st of stores) {
      for (const r of await list('attendance', where('storeId', '==', st.id))) if (r.date < today) dels.push(ref('attendance', r.id || attId(st.id, r.userId, r.date)));
      for (const r of await list('attendancePresence', where('storeId', '==', st.id))) if (r.date < today) dels.push(ref('attendancePresence', `${r.date}_${r.userId}`));
    }
    if (b && b.count_only) return { ok: true, count: dels.length };
    for (let k = 0; k < dels.length; k += 400) { const wb = writeBatch(db); dels.slice(k, k + 400).forEach((d) => wb.delete(d)); await wb.commit().catch(wrap('Could not delete')); n += Math.min(400, dels.length - k); }
    await audit(S().storeId, 'attendance.start_fresh', 'attendance', today, { deleted: n }); return { ok: true, deleted: n };
  }
  async function attExcuse(id, b) {
    need('attendance.manage'); const a = await read('attendance', id); if (!a) throw notFound(); assertStore(a.storeId);
    if (a.userId === S().uid && S().user.role !== 'owner') throw forbidden('You cannot excuse your own late arrival.');
    const ex = !!b.excused; const reason = String(b.reason || '').trim().slice(0, 200); if (ex && !reason) throw bad('BAD_INPUT', 'Please write the reason.');
    const f = { excused: ex, excuseReason: ex ? reason : '', excusedByName: ex ? S().user.name : '' };
    await updateDoc(ref('attendance', id), f).catch(wrap('Could not save')); await updateDoc(ref('attendancePresence', `${a.date}_${a.userId}`), f).catch(() => {}); await audit(a.storeId, 'attendance.excuse', 'attendance', id, { excused: ex, reason }); return { ok: true };
  }
  // A manager or the owner says yes or no to an early leave. The answer and who gave it are kept on the record.
  async function attLeaveOk(id, b) {
    need('attendance.manage'); const a = await read('attendance', id); if (!a) throw notFound(); assertStore(a.storeId);
    const cur = await schedOf(a.userId).catch(() => ({})); if (a.outTs == null || !(earlyInfo({ ...a, schedEnd: cur.schedEnd ?? a.schedEnd }) > 0)) throw bad('NOT_EARLY', 'This person did not leave early.');
    if (a.userId === S().uid && S().user.role !== 'owner') throw forbidden('You cannot approve your own early leave.');
    const ok = b.ok === true ? 'approved' : b.ok === false ? 'rejected' : null; if (!ok && b.ok !== null) throw bad('BAD_INPUT', 'Approve or reject.');
    await updateDoc(ref('attendance', id), ok ? { leaveOk: ok, leaveBy: S().uid, leaveByName: S().user.name, leaveOkTs: now() } : { leaveOk: null, leaveBy: null, leaveByName: null, leaveOkTs: null }).catch(wrap('Could not save'));
    await audit(a.storeId, 'attendance.leave_ok', 'attendance', id, { result: ok }); return { ok: true };
  }
  async function attDelete(id) {
    need('attendance.manage'); const a = await read('attendance', id); if (!a) throw notFound(); assertStore(a.storeId);
    if (a.userId === S().uid && S().user.role !== 'owner') throw forbidden('You cannot delete your own attendance.');
    const wb = writeBatch(db); wb.delete(ref('attendance', id)); auditIn(wb, a.storeId, 'attendance.delete', 'attendance', id, { user: a.userName, date: a.date }); await wb.commit().catch(wrap('Could not delete')); return { ok: true };
  }

  // ---------- payroll (owner only) ----------
  const deductionCents = async () => (await read('settings', 'payroll'))?.lateDeductionCents ?? 500;
  async function payroll(q) {
    need('payroll.view'); const month = monthOk(q.month); const ded = await deductionCents(); const only = q.store_id && q.store_id !== 'all' ? Number(q.store_id) : null;
    const users = (await list('users')).filter((u) => u.active === true && ((u.salaryCents || 0) > 0 || u.role !== 'owner'));
    const stores = (await B.loadStores()).filter((s) => s.active !== false && s.kind !== 'warehouse');
    const att = []; for (const st of stores) for (const a of (await list('attendance', where('storeId', '==', st.id), where('month', '==', month))).filter((x) => !isAdminRec(x))) att.push({ a, sw: st.switches });
    const rows = []; const homeOf = (u) => Number((u.storeIds || [])[0]) || stores[0]?.id;
    for (const u of users) {
      if (only && homeOf(u) !== only) continue;
      const mine = att.filter((x) => x.a.userId === u.id); const lateDays = mine.filter((x) => lateInfo(x.a, x.sw).late).length; const excused = mine.filter((x) => x.a.excused && lateInfo({ ...x.a, excused: false }, x.sw).late).length;
      const base = u.salaryCents || 0; const deduction = 0; // late fees are paid daily by staff, never taken from salary
      const paid = !!(await read('expenses', `salary_${u.id}_${month}`));
      rows.push({ user_id: u.id, name: u.name, role: u.role, store_ids: u.storeIds || [], store_id: homeOf(u), store_name: stores.find((s) => s.id === homeOf(u))?.name || '', multi_store: (u.storeIds || []).length > 1, base_cents: base, days_present: mine.length, late_days: lateDays, excused_days: excused, deduction_cents: deduction, net_cents: base - deduction, recorded: paid });
    }
    rows.sort((a, b) => a.name.localeCompare(b.name));
    return { month, store_id: only ? String(only) : 'all', stores: stores.map((s) => ({ id: s.id, name: s.name })), late_deduction_cents: ded, rows, total_net_cents: rows.reduce((n, r) => n + r.net_cents, 0), total_base_cents: rows.reduce((n, r) => n + r.base_cents, 0) };
  }
  async function payrollSettings(b) {
    need('payroll.view'); const c = Math.round(Number(b.late_deduction_usd) * 100); if (!(c >= 0 && c <= 100000)) throw bad('BAD_INPUT', 'Enter a deduction between $0 and $1000.');
    await setDoc(ref('settings', 'payroll'), { lateDeductionCents: c, ts: now(), setBy: S().uid }); await audit(null, 'payroll.settings', 'settings', 'payroll', { cents: c }); return { ok: true };
  }
  async function payrollRecord(b) {
    need('payroll.view'); const month = monthOk(b.month); const p = await payroll({ month, store_id: b.store_id }); const stores = (await B.loadStores()).filter((s) => s.active !== false && s.kind !== 'warehouse');
    const date = `${month}-28`; const wb = writeBatch(db); let n = 0; const rate = await B.currentRate();
    for (const r of p.rows) {
      if (r.recorded || r.net_cents <= 0) continue;
      const storeId = Number((r.store_ids || [])[0]) || stores[0]?.id; if (!storeId) continue;
      wb.set(ref('expenses', `salary_${r.user_id}_${month}`), { storeId, date, month, category: 'Salary', amountCents: r.net_cents, inputCurrency: 'USD', inputAmount: Math.round(r.net_cents) / 100, rate, note: `Salary ${month} (${r.name})${r.deduction_cents ? `, late deduction ${r.deduction_cents / 100}` : ''}`, createdBy: S().uid, createdByName: S().user.name, createdTs: now() }); n += 1;
    }
    if (!n) throw bad('NOTHING_TO_RECORD', 'Everything for this month is already recorded, or there is no salary set.');
    auditIn(wb, null, 'payroll.record', 'payroll', month, { people: n }); await wb.commit().catch(wrap('Could not record')); return { recorded: n };
  }

  // ---------- factory orders (suits made for us by a factory: what was ordered, paid and received) ----------
  const orderView = (o) => {
    const rec = {}; for (const d of o.deliveries || []) for (const [k, v] of Object.entries(d.qty || {})) rec[k] = (rec[k] || 0) + Number(v || 0);
    const paid = (o.payments || []).reduce((a, p) => a + p.amountCents, 0);
    const lines = (o.lines || []).map((l) => ({ ...l, received: rec[l.code] || 0 }));
    return { id: o.id, name: o.name, factory: o.factory, invoice_no: o.invoiceNo || '', order_date: o.orderDate || '', expected_date: o.expectedDate || '', note: o.note || '', terms: o.terms || '', fabric: o.fabric || {}, prices: o.prices || {}, plan: o.plan || null, total_cents: o.totalCents || 0, paid_cents: paid, balance_cents: (o.totalCents || 0) - paid, lines, ordered: lines.reduce((a, l) => a + l.qty, 0), received: lines.reduce((a, l) => a + l.received, 0), payments: o.payments || [], deliveries: o.deliveries || [], can_edit: can('orders.manage') };
  };
  async function ordersList() { need('orders.view'); const rows = await list('factoryOrders'); rows.sort((a, b) => (a.orderDate < b.orderDate ? 1 : a.orderDate > b.orderDate ? -1 : 0)); return { rows: rows.map(orderView) }; }
  async function orderUpdate(id, b) {
    need('orders.manage'); const o = await read('factoryOrders', id); if (!o) throw notFound('Order not found.'); const up = {};
    if (b.expected_date !== undefined) { const d = b.expected_date === '' ? '' : dateOk(b.expected_date); if (d === null) throw bad('BAD_INPUT', 'Choose a valid date.'); up.expectedDate = d; }
    if (b.note !== undefined) up.note = txt(b.note, 400);
    const wb = writeBatch(db); wb.update(ref('factoryOrders', id), up); auditIn(wb, null, 'order.update', 'factoryOrder', id, up); await wb.commit().catch(wrap('Could not save')); return { ok: true };
  }
  async function orderPayment(id, b) {
    need('orders.manage'); const o = await read('factoryOrders', id); if (!o) throw notFound('Order not found.');
    const date = dateOk(b.date); if (!date) throw bad('BAD_INPUT', 'Choose the date of the payment.'); const amt = Math.round(Number(b.amount) * 100); if (!(amt > 0)) throw bad('BAD_INPUT', 'Enter the amount paid in dollars.');
    const payments = [...(o.payments || []), { date, amountCents: amt, ref: txt(b.ref, 60).trim(), note: txt(b.note, 200), by: S().user.name, ts: now() }].sort((x, y) => (x.date < y.date ? -1 : 1));
    const wb = writeBatch(db); wb.update(ref('factoryOrders', id), { payments }); auditIn(wb, null, 'order.payment', 'factoryOrder', id, { amt, date }); await wb.commit().catch(wrap('Could not save')); return { ok: true };
  }
  async function orderDelivery(id, b) {
    need('orders.manage'); const o = await read('factoryOrders', id); if (!o) throw notFound('Order not found.');
    const date = dateOk(b.date); if (!date) throw bad('BAD_INPUT', 'Choose the date the goods arrived.'); const qty = {};
    for (const l of o.lines || []) { const n = Math.floor(Number((b.qty || {})[l.code] || 0)); if (n < 0) throw bad('BAD_INPUT', 'A quantity cannot be negative.'); if (n) qty[l.code] = n; }
    if (!Object.keys(qty).length) throw bad('BAD_INPUT', 'Enter how many pieces arrived.');
    const deliveries = [...(o.deliveries || []), { date, qty, note: txt(b.note, 200), by: S().user.name, ts: now() }].sort((x, y) => (x.date < y.date ? -1 : 1));
    const wb = writeBatch(db); wb.update(ref('factoryOrders', id), { deliveries }); auditIn(wb, null, 'order.delivery', 'factoryOrder', id, { date, qty }); await wb.commit().catch(wrap('Could not save')); return { ok: true };
  }
  async function orderEntryDelete(id, b) {
    need('orders.manage'); const o = await read('factoryOrders', id); if (!o) throw notFound('Order not found.'); const kind = b.kind === 'payment' ? 'payments' : b.kind === 'delivery' ? 'deliveries' : null; if (!kind) throw bad('BAD_INPUT', 'Unknown entry.');
    const arr = [...(o[kind] || [])]; const i = Number(b.index); if (!(i >= 0 && i < arr.length)) throw notFound('Entry not found.'); const [gone] = arr.splice(i, 1);
    const wb = writeBatch(db); wb.update(ref('factoryOrders', id), { [kind]: arr }); auditIn(wb, null, `order.${b.kind}.delete`, 'factoryOrder', id, gone); await wb.commit().catch(wrap('Could not delete')); return { ok: true };
  }

  // ---------- shareholder capital (each store has its own investment) ----------
  const cents = (usdv) => Math.round(Number(usdv) * 100);
  async function capitalView(q) {
    need('capital.view');
    const stores = (await B.loadStores()).filter((x) => x.active !== false && x.kind !== 'warehouse');
    const sel = String(q.store_id || 'all'); const ids = sel === 'all' ? stores.map((x) => x.id) : [Number(sel)];
    if (sel !== 'all' && !stores.find((x) => x.id === ids[0])) throw bad('BAD_INPUT', 'Unknown store.');
    const sh = await list('shareholders'); const allPays = await list('capitalPayments'); const exps = await list('expenses');
    const pays = allPays.filter((p) => ids.includes(Number(p.storeId))); const ex = exps.filter((e) => ids.includes(Number(e.storeId)));
    const agreedOf = (x, sid) => (x.agreedByStore || {})[sid] || 0;
    const paidBy = new Map(); for (const p of pays) paidBy.set(p.shareholderId, (paidBy.get(p.shareholderId) || 0) + p.amountCents);
    const reversed = new Set(allPays.filter((p) => p.kind === 'reversal').map((p) => p.reversesId));
    const rows = sh.map((x) => { const agreed = ids.reduce((n, sid) => n + agreedOf(x, sid), 0); const paid = paidBy.get(x.id) || 0; return { id: x.id, name: x.name, letter: x.letter || String(x.name || '').trim().charAt(0).toUpperCase(), note: x.note || '', active: x.active !== false, agreed_cents: agreed, paid_cents: paid, outstanding_cents: agreed - paid, agreed_by_store: x.agreedByStore || {} }; })
      .filter((r) => sel === 'all' || r.agreed_cents || r.paid_cents).sort((a2, b2) => String(a2.name).localeCompare(b2.name));
    const names = new Map(sh.map((x) => [x.id, x.name])); const snames = new Map(stores.map((x) => [x.id, x.name]));
    const payments = pays.sort((a2, b2) => (b2.date || '').localeCompare(a2.date || '') || (b2.createdTs || 0) - (a2.createdTs || 0)).map((p) => ({ id: p.id, shareholder_id: p.shareholderId, shareholder_name: names.get(p.shareholderId) || '—', store_id: Number(p.storeId), store_name: snames.get(Number(p.storeId)) || '', date: p.date, amount_cents: p.amountCents, note: p.note || '', kind: p.kind || 'payment', reversed: reversed.has(p.id), by: p.createdByName || '' }));
    const byCat = new Map(); let spent = 0; for (const e of ex) { spent += e.amountCents || 0; byCat.set(e.category, (byCat.get(e.category) || 0) + (e.amountCents || 0)); }
    const by_store = stores.map((st) => { const ag = sh.reduce((n, x) => n + agreedOf(x, st.id), 0); const pd = allPays.filter((p) => Number(p.storeId) === st.id).reduce((n, p) => n + p.amountCents, 0); const sp = exps.filter((e) => Number(e.storeId) === st.id).reduce((n, e) => n + (e.amountCents || 0), 0); return { store_id: st.id, name: st.name, agreed_cents: ag, paid_cents: pd, outstanding_cents: ag - pd, expenses_cents: sp, left_cents: pd - sp }; });
    const agreed = rows.reduce((n, r) => n + r.agreed_cents, 0); const paid = rows.reduce((n, r) => n + r.paid_cents, 0);
    return { store_id: sel, stores: stores.map((x) => ({ id: x.id, name: x.name })), shareholders: rows, all_shareholders: sh.slice().sort((p, q2) => (p.createdTs || 0) - (q2.createdTs || 0)).map((x) => ({ id: x.id, name: x.name, letter: x.letter || String(x.name || '').trim().charAt(0).toUpperCase(), active: x.active !== false })), payments, by_store, totals: { agreed_cents: agreed, paid_cents: paid, outstanding_cents: agreed - paid, expenses_cents: spent, left_cents: paid - spent }, expenses_by_category: [...byCat.entries()].map(([category, c]) => ({ category, cents: c })).sort((a2, b2) => b2.cents - a2.cents), can_edit: can('capital.manage') };
  }
  async function shareholderSave(b, id) {
    need('capital.manage'); const name = txt(b.name, 80).trim(); if (!name) throw bad('BAD_INPUT', 'Enter the shareholder name.');
    const stores = (await B.loadStores()).filter((x) => x.kind !== 'warehouse'); const agreedByStore = {};
    for (const st of stores) { const v = cents((b.agreed_by_store || {})[st.id] || 0); if (!(v >= 0 && v <= 100000000000)) throw bad('BAD_INPUT', 'Enter amounts in dollars.'); if (v) agreedByStore[st.id] = v; }
    const r = id ? ref('shareholders', id) : doc(collection(db, 'shareholders'));
    if (id && !(await read('shareholders', id))) throw notFound('Shareholder not found.');
    const wb = writeBatch(db); wb.set(r, { name, letter: (txt(b.letter, 3).trim() || name.trim().charAt(0)).toUpperCase(), agreedByStore, note: txt(b.note, 200), active: b.active !== false, ...(id ? {} : { createdTs: now() }) }, { merge: true });
    auditIn(wb, null, id ? 'capital.shareholder.update' : 'capital.shareholder.add', 'shareholder', r.id, { name, agreedByStore }); await wb.commit().catch(wrap('Could not save')); return { id: r.id };
  }
  async function shareholderDelete(id) {
    need('capital.manage'); if (!(await read('shareholders', id))) throw notFound('Shareholder not found.');
    if ((await list('capitalPayments', where('shareholderId', '==', String(id)))).length) throw bad('HAS_HISTORY', 'This person has recorded payments, so they cannot be deleted. Untick Active instead.');
    const wb = writeBatch(db); wb.delete(ref('shareholders', id)); auditIn(wb, null, 'capital.shareholder.delete', 'shareholder', id, {}); await wb.commit().catch(wrap('Could not delete')); return { ok: true };
  }
  async function paymentAdd(b) {
    need('capital.manage'); const sh = await read('shareholders', b.shareholder_id); if (!sh) throw notFound('Choose a shareholder.');
    const store = (await B.loadStores()).find((x) => x.id === Number(b.store_id)); if (!store) throw bad('BAD_INPUT', 'Choose which store this money is for.');
    const date = dateOk(b.date); if (!date) throw bad('BAD_INPUT', 'Choose the date the money was received.');
    const amt = cents(b.amount_usd); if (!(amt > 0 && amt <= 100000000000)) throw bad('BAD_INPUT', 'Enter the amount received in dollars.');
    const r = doc(collection(db, 'capitalPayments')); const wb = writeBatch(db);
    wb.set(r, { shareholderId: String(b.shareholder_id), storeId: store.id, amountCents: amt, date, note: txt(b.note, 200), kind: 'payment', createdBy: S().uid, createdByName: S().user.name, createdTs: now() });
    auditIn(wb, store.id, 'capital.payment', 'shareholder', b.shareholder_id, { amt, date }); await wb.commit().catch(wrap('Could not save')); return { id: r.id };
  }
  async function paymentReverse(id, b) {
    need('capital.manage'); const p = await read('capitalPayments', id); if (!p) throw notFound('Payment not found.');
    if (p.kind === 'reversal') throw bad('BAD_INPUT', 'This entry is already a correction.');
    const reason = txt(b.reason, 200).trim(); if (reason.length < 3) throw bad('REASON', 'Write the reason for reversing this payment.');
    if ((await list('capitalPayments', where('reversesId', '==', String(id)))).length) throw bad('ALREADY', 'This payment is already reversed.');
    const r = doc(collection(db, 'capitalPayments')); const wb = writeBatch(db);
    wb.set(r, { shareholderId: p.shareholderId, storeId: p.storeId, amountCents: -p.amountCents, date: dateOf(now()), note: `Reversal: ${reason}`, kind: 'reversal', reversesId: String(id), createdBy: S().uid, createdByName: S().user.name, createdTs: now() });
    auditIn(wb, p.storeId, 'capital.reverse', 'shareholder', p.shareholderId, { id, reason }); await wb.commit().catch(wrap('Could not save')); return { id: r.id };
  }

  async function route(method, path, q, b) {
    let m;
    if (method === 'GET' && path === '/capital') return capitalView(q);
    if (method === 'POST' && path === '/capital/shareholders') return shareholderSave(b, null);
    if (method === 'POST' && (m = path.match(/^\/capital\/shareholders\/([^/]+)\/delete$/))) return shareholderDelete(m[1]);
    if (method === 'POST' && (m = path.match(/^\/capital\/shareholders\/([^/]+)$/))) return shareholderSave(b, m[1]);
    if (method === 'POST' && path === '/capital/payments') return paymentAdd(b);
    if (method === 'POST' && (m = path.match(/^\/capital\/payments\/([^/]+)\/reverse$/))) return paymentReverse(m[1], b);
    if (method === 'GET' && path === '/expense-categories') { need('expenses.manage'); return categories(); }
    if (method === 'POST' && path === '/expense-categories') return addCategory(b);
    if (method === 'POST' && (m = path.match(/^\/expense-categories\/([^/]+)\/subs$/))) return addSub(m[1], b);
    if (method === 'POST' && (m = path.match(/^\/expense-categories\/([^/]+)\/subs\/delete$/))) return deleteSub(m[1], b);
    if (method === 'POST' && (m = path.match(/^\/expense-categories\/([^/]+)\/delete$/))) return deleteCategory(m[1]);
    if (method === 'GET' && path === '/expenses') return expensesList(q);
    if (method === 'GET' && path === '/expense-settings') { need('expenses.manage'); return { photo_required_cents: await photoThreshold() }; }
    if (method === 'POST' && path === '/expense-settings') return expenseSettings(b);
    if (method === 'GET' && (m = path.match(/^\/expenses\/([^/]+)\/photo$/))) return expensePhoto(m[1]);
    if (method === 'POST' && path === '/expenses/import') return expensesImport(b);
    if (method === 'POST' && path === '/income/import') return incomeImport(b);
    if (method === 'POST' && path === '/income/attach') return incomeAttach(b);
    if (method === 'POST' && path === '/expenses') return expenseAdd(b);
    if (method === 'GET' && path === '/income-pending') return pendingList(q);
    if (method === 'GET' && path === '/income-pending/count') return pendingCount();
    if (method === 'GET' && (m = path.match(/^\/income-pending\/([^/]+)\/photos$/))) return pendingPhotos(m[1]);
    if (method === 'POST' && (m = path.match(/^\/income-pending\/([^/]+)\/approve$/))) return pendingApprove(m[1], b);
    if (method === 'POST' && (m = path.match(/^\/income-pending\/([^/]+)\/reject$/))) return pendingReject(m[1]);
    if (method === 'GET' && path === '/change-log') return changeLogList(q);
    if (method === 'GET' && path === '/invoice-settings') return invoiceSettingsGet();
    if (method === 'POST' && path === '/invoice-settings') return invoiceSettingsSave(b);
    { const pm = method === 'POST' && path.match(/^\/admin\/users\/([^/]+)\/photo$/); if (pm) return staffPhotoSet(pm[1], b); }
    if (method === 'GET' && path === '/tasks') return tasksList(q);
    if (method === 'GET' && path === '/tasks/history') return tasksHistory(q);
    if (method === 'POST' && path === '/tasks') return tasksAdd(b);
    if (method === 'POST' && path === '/tasks/carry') return tasksCarry(b);
    if (method === 'POST' && (m = path.match(/^\/tasks\/([^/]+)\/delete$/))) return tasksDelete(m[1]);
    if (method === 'POST' && (m = path.match(/^\/tasks\/([^/]+)$/))) return tasksUpdate(m[1], b);
    if (method === 'GET' && path === '/orders') return ordersList();
    if (method === 'POST' && (m = path.match(/^\/orders\/([^/]+)\/payments$/))) return orderPayment(m[1], b);
    if (method === 'POST' && (m = path.match(/^\/orders\/([^/]+)\/deliveries$/))) return orderDelivery(m[1], b);
    if (method === 'POST' && (m = path.match(/^\/orders\/([^/]+)\/entries\/delete$/))) return orderEntryDelete(m[1], b);
    if (method === 'POST' && (m = path.match(/^\/orders\/([^/]+)$/))) return orderUpdate(m[1], b);
    if (method === 'GET' && path === '/income') return incomeList(q);
    if (method === 'POST' && path === '/income') return incomeAdd(b);
    if (method === 'GET' && (m = path.match(/^\/income\/([^/]+)\/photo$/))) return incomePhoto(m[1]);
    if (method === 'POST' && (m = path.match(/^\/income\/([^/]+)\/delete$/))) return incomeDelete(m[1]);
    if (method === 'POST' && (m = path.match(/^\/income\/([^/]+)\/edit$/))) return incomeUpdate(m[1], b);
    if (method === 'POST' && (m = path.match(/^\/expenses\/([^/]+)\/edit$/))) return expenseUpdate(m[1], b);
    if (method === 'POST' && (m = path.match(/^\/expenses\/([^/]+)\/delete$/))) return expenseDelete(m[1]);
    if (method === 'GET' && path === '/attendance/me') return attMine(q);
    if (method === 'GET' && path === '/attendance/settings') return attSettings(q);
    if (method === 'POST' && path === '/attendance/settings') return attSettingsSave(b);
    if (method === 'GET' && (m = path.match(/^\/attendance\/([^/]+)\/selfie$/))) return attSelfie(m[1]);
    if (method === 'POST' && path === '/attendance/clock-in') return clockIn(b);
    if (method === 'POST' && path === '/attendance/clock-out') return clockOut(b);
    if (method === 'POST' && path === '/attendance/away-out') return awayOut(b);
    if (method === 'GET' && path === '/attendance/board') return attBoard();
    if (method === 'GET' && path === '/attendance/ranks') return attRanks(q);
    if (method === 'GET' && path === '/leave') return leaveGet();
    if (method === 'POST' && path === '/leave/plan') return planSubmit(b);
    if (method === 'POST' && path === '/leave/plan/move') return planMove(b);
    if (method === 'POST' && (m = path.match(/^\/leave\/plan\/([^/]+)\/decide$/))) return planDecide(m[1], b);
    if (method === 'POST' && path === '/leave') return leaveAsk(b);
    if (method === 'POST' && (m = path.match(/^\/leave\/([^/]+)\/decide$/))) return leaveDecide(m[1], b);
    if (method === 'POST' && (m = path.match(/^\/leave\/([^/]+)\/cancel$/))) return leaveCancel(m[1]);
    if (method === 'GET' && path === '/attendance/advice') return advGet();
    if (method === 'POST' && path === '/attendance/advice/chat') return advSend(b);
    if (method === 'GET' && path === '/attendance/staff') return attStaff(q);
    if (method === 'GET' && path === '/expense-payers') return expPayers(q);
    if (method === 'GET' && path === '/attendance') return attList(q);
    if (method === 'POST' && path === '/attendance/manual') return attManual(b);
    if (method === 'POST' && path === '/attendance/hours') return attHours(b);
    if (method === 'POST' && path === '/attendance/late-ask') return lateAskCreate(b);
    if (method === 'GET' && path === '/attendance/late-asks') return lateAskList();
    if (method === 'POST' && (m = path.match(/^\/attendance\/late-ask\/([^/]+)\/decide$/))) return lateAskDecide(m[1], b);
    if (method === 'POST' && path === '/attendance/reset-late') return attResetLate(b);
    if (method === 'POST' && (m = path.match(/^\/attendance\/([^/]+)\/excuse$/))) return attExcuse(m[1], b);
    if (method === 'POST' && (m = path.match(/^\/attendance\/([^/]+)\/leave-ok$/))) return attLeaveOk(m[1], b);
    if (method === 'POST' && (m = path.match(/^\/attendance\/([^/]+)\/delete$/))) return attDelete(m[1]);
    if (method === 'GET' && path === '/payroll') return payroll(q);
    if (method === 'POST' && path === '/payroll/settings') return payrollSettings(b);
    if (method === 'POST' && path === '/payroll/record') return payrollRecord(b);
    return undefined;
  }
  return { route, expensesFor };
}
