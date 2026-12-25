import { onSchedule } from 'firebase-functions/v2/scheduler';
import { onDocumentWrittenWithAuthContext, onDocumentCreated } from 'firebase-functions/v2/firestore';
import { onCall, onRequest, HttpsError } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { GoogleAuth } from 'google-auth-library';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { INVOICE_PROMPT, salesOf, parseAiJson, decideInvoice, pickPhotoSize, buildApprovalNotice, buildReminder, buildShopTotal, buildOwnerTotal, buildTasksNudge } from './invoice.js';
import { WATCHED, describeChange } from './changelog.js';
import { autoOutTs, buildSummary, buildChecklistMorning, buildChecklistEvening, DEFAULT_TASKS, phnomPenhDate, tillPassword, validPin } from './logic.js';

initializeApp();
const db = getFirestore();
const REGION = 'asia-southeast1';
const TELEGRAM_BOT_TOKEN = defineSecret('TELEGRAM_BOT_TOKEN');
// The webhook secret is worked out from the bot token (nothing extra to type or store). Telegram sends it back on every update and we compare.
const webhookSecret = () => createHmac('sha256', TELEGRAM_BOT_TOKEN.value()).update('angkor-invoice-webhook-v1').digest('hex');
const sameSecret = (a, b) => { const x = Buffer.from(String(a || '')); const y = Buffer.from(String(b || '')); return x.length === y.length && timingSafeEqual(x, y); };

async function sendTelegram(token, chatId, text) {
  const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: chatId, text }),
  });
  if (!r.ok) throw new Error(`Telegram said ${r.status}: ${await r.text()}`);
}

async function summaryText(date) {
  const stores = (await db.collection('stores').get()).docs.map((d) => ({ ...d.data(), id: Number(d.data().id) }));
  const stats = new Map(); for (const s of stores) { const d = await db.doc(`dailyStats/${s.id}_${date}`).get(); if (d.exists) stats.set(d.id, d.data()); }
  const expenses = (await db.collection('expenses').where('date', '==', date).get()).docs.map((d) => d.data());
  return buildSummary({ date, stores, stats, expenses });
}

// Every night at 21:30 Phnom Penh time: send the day's sales to the owners' Telegram chat.
export const telegramDaily = onSchedule({ schedule: '30 21 * * *', timeZone: 'Asia/Phnom_Penh', region: REGION, secrets: [TELEGRAM_BOT_TOKEN] }, async () => {
  const cfg = (await db.doc('settings/telegram').get()).data() || {};
  if (!cfg.enabled || !cfg.chatId) return;
  await sendTelegram(TELEGRAM_BOT_TOKEN.value(), cfg.chatId, await summaryText(phnomPenhDate()));
});

async function requireOwner(req) {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Please sign in.');
  const u = (await db.doc(`users/${req.auth.uid}`).get()).data();
  if (!u || u.active !== true || u.role !== 'owner') throw new HttpsError('permission-denied', 'Only an owner can do this.');
  return u;
}

// Owner presses "Send test message" in Settings.
export const telegramTest = onCall({ region: REGION, secrets: [TELEGRAM_BOT_TOKEN] }, async (req) => {
  await requireOwner(req);
  const cfg = (await db.doc('settings/telegram').get()).data() || {};
  if (!cfg.chatId) throw new HttpsError('failed-precondition', 'Enter the Telegram chat ID first.');
  try { await sendTelegram(TELEGRAM_BOT_TOKEN.value(), cfg.chatId, `Test from Angkor Formal ✔\n\n${await summaryText(phnomPenhDate())}`); } catch (e) { throw new HttpsError('internal', String(e.message || e)); }
  return { ok: true };
});

// ---------- daily manager checklist ----------
async function checklistConfig() {
  const c = (await db.doc('settings/checklist').get()).data() || {};
  return { enabled: !!c.enabled, chatId: c.chatId || '', tasks: Array.isArray(c.tasks) && c.tasks.length ? c.tasks : DEFAULT_TASKS };
}
async function checklistStores() { return (await db.collection('stores').get()).docs.map((d) => ({ ...d.data(), id: Number(d.data().id) })); }
async function morningText(cfg, date) {
  const jobs = (await db.collection('alterations').get()).docs.map((d) => d.data());
  return buildChecklistMorning({ date, stores: await checklistStores(), jobs, tasks: cfg.tasks });
}
async function eveningResult(cfg, date) {
  const stores = await checklistStores(); const ticks = new Map();
  for (const s of stores) { const d = await db.doc(`checklists/${s.id}_${date}`).get(); ticks.set(s.id, d.exists ? d.data().ticks || {} : {}); }
  return buildChecklistEvening({ date, stores, ticks, tasks: cfg.tasks });
}

// Every morning at 08:00 Phnom Penh time: late alterations per shop and today's task list, to the managers' group.
export const checklistMorning = onSchedule({ schedule: '0 8 * * *', timeZone: 'Asia/Phnom_Penh', region: REGION, secrets: [TELEGRAM_BOT_TOKEN] }, async () => {
  const cfg = await checklistConfig(); if (!cfg.enabled || !cfg.chatId) return;
  await sendTelegram(TELEGRAM_BOT_TOKEN.value(), cfg.chatId, await morningText(cfg, phnomPenhDate()));
});

// Every evening at 19:00: only when some shop has not ticked everything yet.
export const checklistEvening = onSchedule({ schedule: '0 19 * * *', timeZone: 'Asia/Phnom_Penh', region: REGION, secrets: [TELEGRAM_BOT_TOKEN] }, async () => {
  const cfg = await checklistConfig(); if (!cfg.enabled || !cfg.chatId) return;
  const r = await eveningResult(cfg, phnomPenhDate()); if (r.allDone) return;
  await sendTelegram(TELEGRAM_BOT_TOKEN.value(), cfg.chatId, r.text);
});

// Owner presses "Send a test now": sends both messages to the managers' group.
export const checklistTest = onCall({ region: REGION, secrets: [TELEGRAM_BOT_TOKEN] }, async (req) => {
  await requireOwner(req);
  const cfg = await checklistConfig(); if (!cfg.chatId) throw new HttpsError('failed-precondition', 'Enter the managers’ Telegram group ID first.');
  const date = phnomPenhDate();
  try {
    await sendTelegram(TELEGRAM_BOT_TOKEN.value(), cfg.chatId, `Test ✔\n\n${await morningText(cfg, date)}`);
    await sendTelegram(TELEGRAM_BOT_TOKEN.value(), cfg.chatId, `Test ✔\n\n${(await eveningResult(cfg, date)).text}`);
  } catch (e) { throw new HttpsError('internal', String(e.message || e)); }
  return { ok: true };
});

// Owner sets a new PIN (cashier) or a new password (manager / owner) for someone else.
export const staffReset = onCall({ region: REGION }, async (req) => {
  await requireOwner(req);
  const { user_id: uid, pin, password } = req.data || {};
  if (!uid) throw new HttpsError('invalid-argument', 'Choose a person.');
  const dir = (await db.doc(`staffDirectory/${uid}`).get()).data(); const u = (await db.doc(`users/${uid}`).get()).data();
  if (!u) throw new HttpsError('not-found', 'Person not found.');
  const superUid = ((await db.doc('setup/state').get()).data() || {}).firstOwner;
  if ((uid === superUid || u.role === 'owner') && req.auth.uid !== superUid) throw new HttpsError('permission-denied', 'Only the super admin can reset an owner.');
  const auth = getAuth();
  if (u.role === 'cashier') {
    if (!validPin(pin)) throw new HttpsError('invalid-argument', 'PIN must be 4 to 6 digits.');
    const first = Number((u.storeIds || [])[0]); const st = (await db.doc(`stores/${first}`).get()).data();
    if (!st) throw new HttpsError('failed-precondition', 'This person is not assigned to a store.');
    await auth.updateUser(uid, { password: tillPassword(String(pin), st.code) });
    await db.doc(`staffDirectory/${uid}`).set({ pinLength: String(pin).length }, { merge: true });
  } else {
    if (String(password || '').length < 8) throw new HttpsError('invalid-argument', 'Password must be at least 8 characters.');
    await auth.updateUser(uid, { password: String(password) });
  }
  await db.collection('auditLog').add({ ts: Date.now(), userId: req.auth.uid, storeId: null, action: 'staff.reset', entity: 'user', entityId: uid, detail: { role: u.role } });
  return { ok: true };
});


// ====================================================================================
// Invoices posted in the 4 shop Telegram groups -> read by AI -> wait for approval in the app.
// ====================================================================================
const AI_DEFAULT_MODEL = { gemini: 'gemini-2.5-flash', claude: 'claude-sonnet-5-5' };
const invoiceCfg = async () => (await db.doc('settings/invoice').get()).data() || {};
const alertChat = async () => { const c = (await db.doc('settings/checklist').get()).data() || {}; const t = (await db.doc('settings/telegram').get()).data() || {}; return c.chatId || t.chatId || ''; };
const b64 = (dataUrl) => String(dataUrl).replace(/^data:image\/\w+;base64,/, '');

async function downloadPhoto(token, fileId) {
  const g = await (await fetch(`https://api.telegram.org/bot${token}/getFile?file_id=${encodeURIComponent(fileId)}`)).json();
  if (!g.ok) throw new Error(`getFile failed: ${JSON.stringify(g)}`);
  const r = await fetch(`https://api.telegram.org/file/bot${token}/${g.result.file_path}`); if (!r.ok) throw new Error(`download ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer()); return { bytes: buf.length, dataUrl: `data:image/jpeg;base64,${buf.toString('base64')}` };
}

// Telegram calls this for every new message in the groups the bot is in. Keep it quick: save the photo, answer 200.
export const invoiceHook = onRequest({ region: REGION, secrets: [TELEGRAM_BOT_TOKEN], memory: '512MiB', timeoutSeconds: 60 }, async (req, res) => {
  if (!sameSecret(req.get('x-telegram-bot-api-secret-token'), webhookSecret())) { res.status(403).send('no'); return; }
  try {
    const m = req.body && req.body.message; if (!m || !m.chat || m.chat.type === 'private') { res.send('ok'); return; }
    const chatId = String(m.chat.id);
    await db.doc(`telegramGroups/${chatId}`).set({ title: m.chat.title || '', ts: Date.now() }, { merge: true });
    const cfg = await invoiceCfg(); const storeId = Number((cfg.groups || {})[chatId]);
    if (!cfg.enabled || !storeId) { res.send('ok'); return; }
    const pick = m.photo ? pickPhotoSize(m.photo) : (m.document && String(m.document.mime_type || '').startsWith('image/') && (m.document.file_size || 0) <= 600000 ? { file_id: m.document.file_id, file_unique_id: m.document.file_unique_id } : null);
    const unique = (m.photo && m.photo.length ? m.photo[m.photo.length - 1].file_unique_id : pick && pick.file_unique_id) || '';
    if (!pick || !unique) { res.send('ok'); return; }           // text, stickers, voice... are ignored: nothing is read or kept
    const seen = db.doc(`invoiceSeen/${unique}`); const seenDoc = await seen.get(); let repost = false;
    if (seenDoc.exists) { if (Date.now() - (seenDoc.data().ts || 0) < 15 * 60000) { res.send('ok'); return; } repost = true; } // Telegram retries come within minutes; the same photo posted again later is a real re-post (e.g. the balance paid)
    const img = await downloadPhoto(TELEGRAM_BOT_TOKEN.value(), pick.file_id); if (img.bytes > 420000) { res.send('ok'); return; }
    const key = m.media_group_id ? `${chatId}_${m.media_group_id}` : `${chatId}_${m.message_id}`; const ref = db.doc(`invoiceInbox/${key}`);
    await db.runTransaction(async (tx) => {
      const d = await tx.get(ref); const x = d.exists ? d.data() : { chatId, storeId, status: 'collecting', msgTs: (m.date || 0) * 1000, photos: [], attempts: 0 };
      if (x.photos.length >= 4) return; if (repost) x.repost = true; x.photos.push(img.dataUrl); x.lastTs = Date.now(); x.status = x.status === 'reading' ? 'reading' : 'collecting'; tx.set(ref, x);
    });
    await seen.set({ ts: Date.now() });
  } catch (e) { console.error('invoiceHook', e); }
  res.send('ok');
});

const gauth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-platform'] });
async function readWithGemini(photos, model) {
  const client = await gauth.getClient(); const { token } = await client.getAccessToken(); const project = await gauth.getProjectId();
  const r = await fetch(`https://aiplatform.googleapis.com/v1/projects/${project}/locations/global/publishers/google/models/${model}:generateContent`, {
    method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: INVOICE_PROMPT }, ...photos.map((p) => ({ inlineData: { mimeType: 'image/jpeg', data: b64(p) } }))] }], generationConfig: { temperature: 0, responseMimeType: 'application/json' } }),
  });
  const j = await r.json(); if (!r.ok) throw new Error(`Gemini ${r.status}: ${JSON.stringify(j).slice(0, 300)}`);
  return parseAiJson(j.candidates?.[0]?.content?.parts?.map((x) => x.text || '').join('') || '');
}
async function readWithClaude(photos, model) {
  const key = process.env.ANTHROPIC_API_KEY; if (!key) throw new Error('ANTHROPIC_API_KEY is not set for this function');
  const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model, max_tokens: 1800, messages: [{ role: 'user', content: [...photos.map((p) => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: b64(p) } })), { type: 'text', text: INVOICE_PROMPT }] }] }) });
  const j = await r.json(); if (!r.ok) throw new Error(`Claude ${r.status}: ${JSON.stringify(j).slice(0, 300)}`);
  return parseAiJson((j.content || []).map((x) => x.text || '').join(''));
}

async function toPending(key, x, read, cfg) {
  const msgDate = phnomPenhDate(x.msgTs || Date.now()); const msgTime = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Phnom_Penh', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(x.msgTs || Date.now())); const d = read ? decideInvoice(read, msgDate, { repost: !!x.repost }) : { isInvoice: true, amountCents: 0, totalCents: 0, paidCents: 0, transferCents: 0, date: msgDate, receiptNoRead: '', note: '', questions: [], warnings: ['no_amount'] };
  if (!d.isInvoice) return null;
  if (d.amountCents) { // same shop, same day, same amount already in Income or waiting
    const inc = (await db.collection('income').where('storeId', '==', x.storeId).where('date', '==', d.date).get()).docs.some((q) => q.data().amountCents === d.amountCents);
    const pend = (await db.collection('incomePending').where('storeId', '==', x.storeId).where('date', '==', d.date).get()).docs.some((q) => q.id !== key && q.data().amountCents === d.amountCents && q.data().status !== 'rejected');
    if (inc || pend) d.warnings.push('dup');
  }
  await db.doc(`incomePending/${key}`).set({ storeId: x.storeId, chatId: x.chatId, status: 'pending', date: d.date, msgDate, msgTime, amountCents: d.amountCents, totalCents: d.totalCents, paidCents: d.paidCents, transferCents: d.transferCents, receiptNoRead: d.receiptNoRead, note: d.note, questions: d.questions, warnings: d.warnings, photoCount: x.photos.length, createdTs: Date.now() });
  await db.doc(`incomePendingPhotos/${key}`).set({ storeId: x.storeId, photos: x.photos });
  return d;
}

// Every minute: read albums that stopped growing for 40 seconds. Only real invoices become cards; everything else is dropped.
export const invoiceProcess = onSchedule({ schedule: 'every 1 minutes', timeZone: 'Asia/Phnom_Penh', region: REGION, secrets: [TELEGRAM_BOT_TOKEN], memory: '512MiB', timeoutSeconds: 300 }, async () => {
  const cfg = await invoiceCfg(); if (!cfg.enabled) return;
  const provider = cfg.provider === 'claude' ? 'claude' : 'gemini'; const model = cfg.model || AI_DEFAULT_MODEL[provider];
  const rows = (await db.collection('invoiceInbox').where('status', '==', 'collecting').get()).docs.filter((q) => Date.now() - (q.data().lastTs || 0) > 40000);
  for (const q of rows) {
    const ref = q.ref; const claimed = await db.runTransaction(async (tx) => { const d = await tx.get(ref); if (!d.exists || d.data().status !== 'collecting') return false; tx.update(ref, { status: 'reading' }); return true; });
    if (!claimed) continue; const x = q.data(); let read = null; let failed = false;
    try { read = provider === 'claude' ? await readWithClaude(x.photos, model) : await readWithGemini(x.photos, model); } catch (e) { console.error('read failed', q.id, String(e.message || e)); failed = true; }
    if (failed && (x.attempts || 0) < 2) { await ref.update({ status: 'collecting', attempts: (x.attempts || 0) + 1, lastTs: Date.now() - 20000 }); continue; }
    // One album can hold several sales: make one card per sale (a failed read still makes one card with no amount).
    const sales = failed ? [null] : salesOf(read).filter((z) => z && z.is_invoice);
    if (!sales.length) { await ref.delete(); continue; }
    const chat = await alertChat(); const shop = (await db.doc(`stores/${x.storeId}`).get()).data()?.name || `Shop ${x.storeId}`;
    for (let i = 0; i < sales.length; i++) {
      const d = await toPending(i ? `${q.id}_${i + 1}` : q.id, x, sales[i], cfg); if (!d) continue;
      // Only tell the owner group when the amount could not be read; everything else waits quietly in the app + the end-of-day reports.
      if (chat && (d.warnings || []).includes('no_amount')) { try { await sendTelegram(TELEGRAM_BOT_TOKEN.value(), chat, buildApprovalNotice({ shop, amountCents: d.amountCents, date: d.date, questions: d.questions.length, warnings: d.warnings })); } catch (e) { console.error('notify failed', e); } }
    }
    await ref.delete();
  }
});

// 21:45: tell the approvers how many invoices still wait.
export const invoiceReminder = onSchedule({ schedule: '45 21 * * *', timeZone: 'Asia/Phnom_Penh', region: REGION, secrets: [TELEGRAM_BOT_TOKEN] }, async () => {
  const cfg = await invoiceCfg(); if (!cfg.enabled || cfg.totals === false) return; const chat = await alertChat(); if (!chat) return;
  const stores = (await db.collection('stores').get()).docs.map((d) => ({ ...d.data(), id: Number(d.data().id) })); const rows = [];
  for (const s of stores) { const n = (await db.collection('incomePending').where('storeId', '==', s.id).where('status', '==', 'pending').get()).size; rows.push({ name: s.name, count: n }); }
  const text = buildReminder(rows); if (text) await sendTelegram(TELEGRAM_BOT_TOKEN.value(), chat, text);
});

async function postShopTotals(prefix) {
  const cfg = await invoiceCfg(); const date = phnomPenhDate(); let sent = 0; const token = TELEGRAM_BOT_TOKEN.value(); const owner = /^-?\d{5,20}$/.test(String(cfg.ownerGroup || '')) ? String(cfg.ownerGroup) : ''; const rows = [];
  for (const [chatId, sid] of Object.entries(cfg.groups || {})) {
    const storeId = Number(sid); const st = (await db.doc(`stores/${storeId}`).get()).data(); if (!st) continue;
    const docs = (await db.collection('income').where('storeId', '==', storeId).where('date', '==', date).get()).docs.map((d) => d.data());
    const totalCents = docs.reduce((n, x) => n + (x.amountCents || 0), 0);
    await sendTelegram(token, chatId, `${prefix}${buildShopTotal({ shop: st.name, date, count: docs.length, totalCents })}`); sent += 1; rows.push({ shop: st.name, count: docs.length, totalCents });
  }
  // The owner team group gets ONE message: the date once, every shop, and the grand total.
  if (owner && rows.length) { try { await sendTelegram(token, owner, `${prefix}${buildOwnerTotal({ date, rows })}`); } catch (e) { console.error('owner group send failed', e); } }
  return sent;
}
// 22:00: each shop's group gets its own total of approved sales for the day.
export const shopTotals = onSchedule({ schedule: '0 22 * * *', timeZone: 'Asia/Phnom_Penh', region: REGION, secrets: [TELEGRAM_BOT_TOKEN] }, async () => {
  const cfg = await invoiceCfg(); if (!cfg.enabled || cfg.totals === false) return; await postShopTotals('');
});
// This week's (Monday-based) task counts per person, sent to the owner team group.
async function postTasksNudge(prefix) {
  const cfg = await invoiceCfg(); const owner = /^-?\d{5,20}$/.test(String(cfg.ownerGroup || '')) ? String(cfg.ownerGroup) : ''; if (!owner) return 0;
  const d = new Date(`${phnomPenhDate()}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); const week = d.toISOString().slice(0, 10);
  const by = new Map(); for (const x of (await db.collection('weeklyTasks').where('weekStart', '==', week).get()).docs.map((q) => q.data())) { const k = x.assigneeId || x.assigneeName; if (!by.has(k)) by.set(k, { name: x.assigneeName || '?', open: 0, total: 0 }); const r = by.get(k); r.total += 1; if (x.status !== 'done') r.open += 1; }
  const text = buildTasksNudge({ rows: [...by.values()].sort((a, b) => b.open - a.open || a.name.localeCompare(b.name)) }); if (!text) return 0;
  await sendTelegram(TELEGRAM_BOT_TOKEN.value(), owner, `${prefix}${text}`); return 1;
}
// Tuesday 20:00: nudge before the Wednesday meeting.
export const tasksNudge = onSchedule({ schedule: '0 20 * * 2', timeZone: 'Asia/Phnom_Penh', region: REGION, secrets: [TELEGRAM_BOT_TOKEN] }, async () => { await postTasksNudge(''); });
// Owner presses "Connect Telegram" in Settings: registers the invoice webhook with Telegram (or, with check:true, just reports its status).
export const invoiceConnect = onCall({ region: REGION, secrets: [TELEGRAM_BOT_TOKEN] }, async (req) => {
  await requireOwner(req); const token = TELEGRAM_BOT_TOKEN.value(); const api = (m, body) => fetch(`https://api.telegram.org/bot${token}/${m}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) }).then((r) => r.json());
  const url = `https://${REGION}-${process.env.GCLOUD_PROJECT}.cloudfunctions.net/invoiceHook`;
  try {
    if (!req.data?.check) { const r = await api('setWebhook', { url, secret_token: webhookSecret(), allowed_updates: ['message'] }); if (!r.ok) throw new Error(r.description || 'Telegram refused'); }
    const info = (await api('getWebhookInfo')).result || {};
    return { ok: true, connected: info.url === url, pending: info.pending_update_count || 0, last_error: info.last_error_message || '' };
  } catch (e) { throw new HttpsError('internal', String(e.message || e).replace(token, '***')); }
});
// Owner presses "Send a test total now" in Settings so managers can check the wording.
export const invoiceTotalsTest = onCall({ region: REGION, secrets: [TELEGRAM_BOT_TOKEN] }, async (req) => {
  await requireOwner(req); try { const n = await postShopTotals('Test ✔\n\n'); await postTasksNudge('Test ✔\n\n'); if (!n) throw new Error('No group is linked to a shop yet.'); } catch (e) { throw new HttpsError('internal', String(e.message || e)); }
  return { ok: true };
});


// ====================================================================================
// Change log: who added, edited or deleted a record, written by the server so it cannot be faked or erased from the app.
// ====================================================================================
// One trigger for every top-level collection; only the WATCHED ones are logged (the log itself is not watched, so there is no loop).
export const logChanges = onDocumentWrittenWithAuthContext({ document: '{col}/{id}', region: REGION }, async (event) => {
  const col = event.params.col; if (!WATCHED.includes(col)) return;
  const before = event.data?.before?.exists ? event.data.before.data() : null; const after = event.data?.after?.exists ? event.data.after.data() : null;
  const e = describeChange({ col, id: event.params.id, before, after, authType: event.authType, authId: event.authId, ts: Date.now() }); if (!e) return;
  if (e.userId) { try { e.userName = ((await db.doc(`users/${e.userId}`).get()).data() || {}).name || ''; } catch { e.userName = ''; } }
  await db.collection('changeLog').add(e);
});

// 23:00 every night: anyone who never pressed Leave work is clocked out at their own finishing time (or 23:00) and signed out of the app.
export const attendanceAutoOut = onSchedule({ schedule: '0 23 * * *', timeZone: 'Asia/Phnom_Penh', region: REGION }, async () => {
  const run = Date.now(); const date = phnomPenhDate(run);
  const open = (await db.collection('attendance').where('date', '==', date).where('outTs', '==', null).get()).docs;
  for (const d of open) {
    const a = d.data(); const out = autoOutTs(date, a.schedEnd, run);
    await d.ref.update({ outTs: out, autoOut: true });
    await db.doc(`attendancePresence/${date}_${a.userId}`).update({ outTs: out }).catch(() => {});
    await db.doc(`users/${a.userId}`).update({ signOutAfter: run }).catch((e) => console.error('signOutAfter failed', a.userId, String(e.message || e)));
  }
  console.log('attendanceAutoOut', date, open.length);
});


// Someone asks to arrive late: tell the owners' Telegram chat, with a link that opens the approval card in the app.
const APP_URL = 'https://mtheonereal.github.io/angkor-formal-pos/#/attendance';
const hm12 = (m) => `${(Math.floor(m / 60) % 12) || 12}:${String(m % 60).padStart(2, '0')} ${Math.floor(m / 60) % 24 >= 12 ? 'PM' : 'AM'}`;
export const lateAskNotify = onDocumentCreated({ document: 'lateAsks/{id}', region: REGION, secrets: [TELEGRAM_BOT_TOKEN] }, async (event) => {
  const x = event.data?.data(); if (!x || x.status !== 'pending') return;
  const cfg = (await db.doc('settings/telegram').get()).data() || {}; if (!cfg.chatId) return;
  const shop = (await db.doc(`stores/${x.storeId}`).get()).data()?.name || '';
  const text = `⏰ សុំមកយឺត / Asking to be late\n\n${x.userName}${shop ? ` · ${shop}` : ''}\nមកដល់ / Arrive: ${hm12(x.arriveMin)}\nមូលហេតុ / Reason: ${x.reason}\n\nអនុម័ត ឬបដិសេធនៅទីនេះ / Approve or reject here:\n${APP_URL}`;
  try { await sendTelegram(TELEGRAM_BOT_TOKEN.value(), cfg.chatId, text); } catch (e) { console.error('lateAskNotify', String(e.message || e)); }
});
