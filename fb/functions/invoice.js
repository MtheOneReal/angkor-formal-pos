// Pure helpers for the Telegram invoice reader (no Firebase imports, so they can be tested on their own).

export const APP_URL = 'https://mtheonereal.github.io/angkor-formal-pos/#/income';

// What the AI is asked. The answer must be JSON only.
export const INVOICE_PROMPT = `You read photos posted in a men's-suit shop's Telegram sales-report group. The photos may belong to ONE sale or to SEVERAL sales posted together in one album.
Typical sale: a photo of a handwritten Khmer paper invoice (blue "BOT INVOICE" booklet, amounts in USD with $) and, often, a second photo of a phone showing a bank-transfer screenshot (ABA, ACLEDA, Wing, etc.) or a card-machine receipt.
Reply with JSON only, no other text:
{"sales": [ {"is_invoice": boolean, "invoice": {"total": number|null, "paid": number|null, "balance": number|null, "currency": "USD"|"KHR"|null, "date": "YYYY-MM-DD"|null, "receipt_no": string|null}, "transfer": {"amount": number|null, "currency": "USD"|"KHR"|null, "date": "YYYY-MM-DD"|null}|null, "unclear": [string]} ]}
Rules:
- Give ONE entry in "sales" for each separate sale. Two different invoice numbers, or two different paper invoices, or two different transfers for two different invoices are TWO sales: never merge them into one entry and never add their amounts together. Match each transfer screenshot to its own invoice (by amount, time and photo order). If there is only one sale, "sales" has one entry.
- is_invoice is true only when the entry has a paper sales invoice or receipt of a sale. Anything else (selfies, products, chat screenshots, random photos) is false; then leave the other fields null.
- invoice.total is the grand total written on the invoice (the line near "សរុប"). invoice.paid is the amount already paid if the invoice shows a deposit or "paid" line, otherwise null. invoice.balance is the remaining amount if shown.
- The invoice date is handwritten in Khmer as "ថ្ងៃទី <day> ខែ <month> ឆ្នាំ <year>". Convert it to a Gregorian date YYYY-MM-DD. If you cannot read it, null.
- receipt_no is the printed number after "No." if clearly readable, else null. It is only a note and is not important.
- transfer.amount is the amount sent in the bank-transfer or card screenshot (ignore the minus sign). null when there is no such screenshot for that sale.
- Never guess a digit you cannot read: use null and add a short English note to "unclear" instead.`;

// The reader may answer with one sale (old shape) or several ({"sales": [...]}). Always return a list.
export function salesOf(read) {
  if (!read) return [];
  if (Array.isArray(read.sales)) return read.sales.filter(Boolean);
  return [read];
}

export function parseAiJson(text) {
  const t = String(text || '').trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const a = t.indexOf('{'); const b = t.lastIndexOf('}'); if (a < 0 || b <= a) throw new Error('The AI did not return JSON');
  return JSON.parse(t.slice(a, b + 1));
}

const num = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : null; };
const cents = (v) => { const n = num(v); return n === null ? 0 : Math.round(n * 100); };
const dayDiff = (a, b) => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400000;
const usd = (c) => `$${((c || 0) / 100).toFixed(2)}`;
export { usd as usdText };

// Turn what the AI read into a card for the approvers: the amount, the date, warnings, and tap-button questions when unsure.
export function decideInvoice(read, msgDate, opts = {}) {
  const inv = (read && read.invoice) || {}; const tr = read && read.transfer; const out = { isInvoice: !!(read && read.is_invoice), amountCents: 0, totalCents: 0, paidCents: 0, transferCents: 0, date: msgDate, receiptNoRead: '', note: '', questions: [], warnings: [] };
  if (!out.isInvoice) return out;
  const usdInv = !inv.currency || inv.currency === 'USD'; const usdTr = tr && (!tr.currency || tr.currency === 'USD');
  const T = usdInv ? cents(inv.total) : 0; const P = usdInv ? cents(inv.paid) : 0; const X = usdTr ? cents(tr && tr.amount) : 0;
  out.totalCents = T; out.paidCents = P && P < T ? P : 0; out.transferCents = X; out.receiptNoRead = String(inv.receipt_no || '').slice(0, 30);
  const d = /^\d{4}-\d{2}-\d{2}$/.test(String(inv.date || '')) ? inv.date : null; out.date = d || msgDate;
  if (d && msgDate && dayDiff(d, msgDate) >= 1) out.warnings.push('date_differs');
  // A handwritten date far from the day it was posted is almost always a misread (e.g. the wrong year): file it under the day it was posted.
  if (d && msgDate && dayDiff(d, msgDate) > 7) out.date = msgDate;
  const deposit = out.paidCents > 0;
  if (opts.repost && deposit) { // the same invoice posted again later = the balance was paid now; the deposit was already recorded by its own card
    const B = usdInv && cents(inv.balance) ? cents(inv.balance) : T - P; out.amountCents = X || B; out.warnings.push('balance');
    if (X && B && Math.abs(X - B) > 1) out.questions.push({ field: 'amount', text_en: 'Balance payment: the transfer and the invoice balance differ. Which amount was received?', text_km: 'ការទូទាត់ប្រាក់នៅសល់៖ ចំនួនផ្ទេរប្រាក់ និងចំនួនសល់លើវិក្កយបត្រខុសគ្នា។ តើទទួលបានចំនួនប៉ុន្មាន?', options: [{ label: `${usd(X)} · transfer`, value: X / 100 }, { label: `${usd(B)} · invoice balance`, value: B / 100 }] });
  } else if (X) {
    out.amountCents = X;
    const known = [X, T, deposit ? P : 0].filter(Boolean); const mismatch = known.some((k) => Math.abs(k - X) > 1);
    if (mismatch && !(deposit && Math.abs(P - X) <= 1)) {
      const opts = [{ label: `${usd(X)} · ${'transfer'}`, value: X / 100 }]; if (T && Math.abs(T - X) > 1) opts.push({ label: `${usd(T)} · invoice total`, value: T / 100 }); if (deposit && Math.abs(P - X) > 1 && P !== T) opts.push({ label: `${usd(P)} · invoice paid`, value: P / 100 });
      out.questions.push({ field: 'amount', text_en: `Invoice and transfer amounts differ. Which amount was received?`, text_km: 'ចំនួនលើវិក្កយបត្រ និងការផ្ទេរប្រាក់ខុសគ្នា។ តើទទួលបានចំនួនប៉ុន្មាន?', options: opts });
    }
    if (deposit && Math.abs(P - X) <= 1) out.warnings.push('deposit');
  } else if (deposit) { out.amountCents = P; out.warnings.push('deposit'); } else if (T) { out.amountCents = T; } else { out.warnings.push('no_amount'); }
  if (!usdInv && inv.total) out.note = `Invoice in riel: ${Math.round(Number(inv.total))} ៛`;
  if (Array.isArray(read.unclear) && read.unclear.length) out.note = [out.note, `AI unsure: ${read.unclear.slice(0, 3).join('; ')}`].filter(Boolean).join(' · ').slice(0, 200);
  return out;
}

// Telegram sends several sizes of each photo. Take the biggest one that still fits in a Firestore document.
export function pickPhotoSize(sizes, maxBytes = 330000) {
  const list = (sizes || []).filter((s) => s && s.file_id).sort((a, b) => (a.file_size || (a.width * a.height)) - (b.file_size || (b.width * b.height)));
  let best = list[0]; for (const s of list) if ((s.file_size || 0) <= maxBytes) best = s; return best || null;
}

const kmDate = (d) => { const [y, m, dd] = String(d).split('-'); return `${dd}/${m}/${y}`; };

export function buildApprovalNotice({ shop, amountCents, date, questions = 0, warnings = [] }) {
  const flags = [questions ? '❓ មានសំណួរត្រូវឆ្លើយ' : '', warnings.includes('dup') ? '⚠️ ហាក់ដូចជាបានបន្ថែមរួចហើយ' : '', warnings.includes('no_amount') ? '⚠️ មិនអាចអានចំនួនទឹកប្រាក់បាន' : '', warnings.includes('deposit') ? 'ℹ️ ប្រាក់កក់' : ''].filter(Boolean);
  return [`🧾 វិក្កយបត្រថ្មីរង់ចាំអនុម័ត`, `🏬 ${shop}`, `💵 ${amountCents ? usd(amountCents) : '—'}`, `📅 ${kmDate(date)}`, ...flags, `បើកកម្មវិធី៖ ${APP_URL}`].join('\n');
}

// rows: [{name, count}]
export function buildReminder(rows) {
  const list = rows.filter((r) => r.count > 0); if (!list.length) return '';
  return ['⏰ មានវិក្កយបត្ររង់ចាំអនុម័ត', ...list.map((r) => `• ${r.name}៖ ${r.count}`), 'សូមអនុម័តមុនម៉ោង ១០ យប់ ដើម្បីឱ្យសរុបការលក់ត្រឹមត្រូវ។', APP_URL].join('\n');
}

// Owner team group: one message, the date once, a line per shop and the grand total.
export function buildOwnerTotal({ date, rows }) {
  const lines = rows.map((r) => `🏬 ${r.shop}\n🧾 ${r.count} · 💵 ${usd(r.totalCents)}`);
  const count = rows.reduce((n, r) => n + r.count, 0); const total = rows.reduce((n, r) => n + r.totalCents, 0);
  return [`📊 សរុបការលក់ថ្ងៃទី ${kmDate(date)}`, '', lines.join('\n\n'), '', `━━━━━━━━`, `🧾 ចំនួនការលក់សរុប៖ ${count}`, `💵 សរុបទាំងអស់៖ ${usd(total)}`].join('\n');
}
export function buildShopTotal({ shop, date, count, totalCents }) {
  return [`📊 សរុបការលក់ថ្ងៃទី ${kmDate(date)}`, `🏬 ${shop}`, `🧾 ចំនួនការលក់៖ ${count}`, `💵 សរុប៖ ${usd(totalCents)}`].join('\n');
}

// Tuesday night, owner team group: who still has unfinished Weekly tasks before the Wednesday meeting.
export function buildTasksNudge({ rows }) {
  if (!rows.length) return '';
  const open = rows.filter((r) => r.open > 0); const lines = (open.length ? open : rows).map((r) => (r.open > 0 ? `• ${r.name}៖ នៅសល់ ${r.open} / ${r.total}` : `• ${r.name}៖ ចប់ទាំងអស់ ✅ (${r.total})`));
  return [`📋 ការងារប្រចាំសប្តាហ៍ — ថ្ងៃស្អែកជាថ្ងៃប្រជុំ`, '', open.length ? 'ការងារមិនទាន់ចប់៖' : 'ការងារទាំងអស់ចប់ហើយ 🎉', ...lines].join('\n');
}
