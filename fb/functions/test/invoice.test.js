import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decideInvoice, parseAiJson, pickPhotoSize, buildShopTotal, buildReminder, buildApprovalNotice } from '../invoice.js';

const read = (o) => ({ is_invoice: true, invoice: { total: 120, paid: null, balance: null, currency: 'USD', date: '2026-12-17', receipt_no: '000026' }, transfer: { amount: 120, currency: 'USD' }, unclear: [], ...o });

test('invoice and matching transfer: amount is read, no questions', () => {
  const d = decideInvoice(read(), '2026-12-17');
  assert.equal(d.amountCents, 12000); assert.deepEqual(d.questions, []); assert.deepEqual(d.warnings, []); assert.equal(d.date, '2026-12-17');
});
test('not an invoice: nothing is added', () => { assert.equal(decideInvoice({ is_invoice: false }, '2026-12-17').isInvoice, false); });
test('transfer differs from invoice: asks with tap options, defaults to the transfer', () => {
  const d = decideInvoice(read({ transfer: { amount: 125, currency: 'USD' } }), '2026-12-17');
  assert.equal(d.amountCents, 12500); assert.equal(d.questions.length, 1); assert.deepEqual(d.questions[0].options.map((o) => o.value), [125, 120]);
});
test('deposit with a transfer of the deposit: counts what was received, flags it, no question', () => {
  const d = decideInvoice(read({ invoice: { total: 125, paid: 25, currency: 'USD', date: '2026-12-16' }, transfer: { amount: 25, currency: 'USD' } }), '2026-12-17');
  assert.equal(d.amountCents, 2500); assert.equal(d.totalCents, 12500); assert.deepEqual(d.questions, []); assert.deepEqual(d.warnings.sort(), ['date_differs', 'deposit']);
});
test('deposit with no transfer: amount is the paid part', () => {
  const d = decideInvoice(read({ invoice: { total: 125, paid: 25, currency: 'USD', date: '2026-12-17' }, transfer: null }), '2026-12-17');
  assert.equal(d.amountCents, 2500); assert.ok(d.warnings.includes('deposit'));
});
test('invoice only (no screenshot): total; unreadable amount is left empty and flagged', () => {
  assert.equal(decideInvoice(read({ transfer: null }), '2026-12-17').amountCents, 12000);
  const d = decideInvoice(read({ invoice: { total: null, date: null }, transfer: null }), '2026-12-17');
  assert.equal(d.amountCents, 0); assert.ok(d.warnings.includes('no_amount')); assert.equal(d.date, '2026-12-17');
});
test('AI answer wrapped in a code fence still parses; garbage is an error', () => {
  assert.equal(parseAiJson('```json\n{"is_invoice":true}\n```').is_invoice, true); assert.throws(() => parseAiJson('sorry'));
});
test('photo size: biggest that fits, else the smallest', () => {
  assert.equal(pickPhotoSize([{ file_id: 'a', file_size: 1000 }, { file_id: 'b', file_size: 200000 }, { file_id: 'c', file_size: 900000 }]).file_id, 'b');
  assert.equal(pickPhotoSize([{ file_id: 'x', file_size: 900000 }, { file_id: 'y', file_size: 800000 }]).file_id, 'y');
});
test('messages: shop total, reminder (empty when nothing waits), approval notice', () => {
  assert.match(buildShopTotal({ shop: 'Wat Koh', date: '2026-12-17', count: 5, totalCents: 62000 }), /17\/12\/2026[\s\S]*Wat Koh[\s\S]*5[\s\S]*\$620\.00/);
  assert.equal(buildReminder([{ name: 'A', count: 0 }]), ''); assert.match(buildReminder([{ name: 'A', count: 3 }]), /A៖ 3/);
  assert.match(buildApprovalNotice({ shop: 'S', amountCents: 12000, date: '2026-12-17', questions: 1, warnings: ['dup'] }), /\$120\.00[\s\S]*❓[\s\S]*⚠️/);
});

import { salesOf } from '../invoice.js';
test('salesOf: one album can hold several sales', () => {
  assert.equal(salesOf(null).length, 0);
  assert.equal(salesOf({ is_invoice: true, invoice: { total: 49 } }).length, 1);
  assert.equal(salesOf({ sales: [{ is_invoice: true }, { is_invoice: true }, null] }).length, 2);
});
test('same invoice posted again later (re-post): the balance is the new income, deposit stays its own record', () => {
  const r = read({ invoice: { total: 370, paid: 100, balance: 270, currency: 'USD', date: '2026-12-17' }, transfer: null });
  const d = decideInvoice(r, '2026-12-19', { repost: true });
  assert.equal(d.amountCents, 27000); assert.ok(d.warnings.includes('balance'));
  const first = decideInvoice(r, '2026-12-17');
  assert.equal(first.amountCents, 10000); assert.ok(first.warnings.includes('deposit'));
});
test('re-post with a transfer of the balance: takes the transfer, no question', () => {
  const d = decideInvoice(read({ invoice: { total: 370, paid: 100, balance: 270, currency: 'USD', date: '2026-12-17' }, transfer: { amount: 270, currency: 'USD' } }), '2026-12-19', { repost: true });
  assert.equal(d.amountCents, 27000); assert.deepEqual(d.questions, []);
});

test('a misread invoice year files the sale under the day it was posted', () => {
  const r = decideInvoice({ is_invoice: true, invoice: { total: 120, date: '2022-12-19' }, transfer: { amount: 120 } }, '2026-12-19');
  assert.equal(r.date, '2026-12-19'); assert.ok(r.warnings.includes('date_differs'));
  const near = decideInvoice({ is_invoice: true, invoice: { total: 120, date: '2026-12-17' }, transfer: { amount: 120 } }, '2026-12-19');
  assert.equal(near.date, '2026-12-17');
});
