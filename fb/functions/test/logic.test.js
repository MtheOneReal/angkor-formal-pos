import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSummary, phnomPenhDate, tillPassword, validPin } from '../logic.js';

test('summary lists shops only, with totals and expenses', () => {
  const stores = [{ id: 1, name: 'A', active: true }, { id: 2, name: 'B', active: true }, { id: 3, name: 'WH', active: true, kind: 'warehouse' }, { id: 4, name: 'Off', active: false }];
  const stats = new Map([['1_2026-10-22', { salesCents: 10000, orders: 2, byMethod: { cash: 4000, khqr: 6000 } }], ['2_2026-10-22', { salesCents: 500, orders: 1, byMethod: { cash: 500 } }], ['3_2026-10-22', { salesCents: 999999, orders: 9 }]]);
  const t = buildSummary({ date: '2026-10-22', stores, stats, expenses: [{ storeId: 1, date: '2026-10-22', amountCents: 1250 }, { storeId: 1, date: '2026-10-21', amountCents: 9999 }] });
  assert.match(t, /A: \$100.00 \(2 orders, cash \$40.00, KHQR \$60.00, expenses \$12.50\)/);
  assert.match(t, /B: \$5.00 \(1 orders/);
  assert.match(t, /Total: \$105.00 · 3 orders/);
  assert.ok(!t.includes('WH') && !t.includes('Off'));
});
test('Phnom Penh date rolls over at 17:00 UTC', () => {
  assert.equal(phnomPenhDate(Date.parse('2026-10-22T16:59:00Z')), '2026-10-22');
  assert.equal(phnomPenhDate(Date.parse('2026-10-22T17:00:00Z')), '2026-10-23');
});
test('PIN rules and till password format', () => {
  assert.ok(validPin('1234') && validPin('123456') && !validPin('123') && !validPin('12345a'));
  assert.equal(tillPassword('1234', 'AF'), '1234-AF-af');
});

import { buildChecklistMorning, buildChecklistEvening, jobBuckets, DEFAULT_TASKS } from '../logic.js';
const CS = [{ id: 1, name: 'AF', active: true }, { id: 2, name: 'BW', active: true }, { id: 3, name: 'WH', active: true, kind: 'warehouse' }];
test('checklist morning: late, due today, ready per shop, plus the task list', () => {
  const jobs = [
    { storeId: 1, status: 'in_progress', dueDate: '2026-12-07', customerName: 'Sok', receiptNo: 'AF-1' },
    { storeId: 1, status: 'received', dueDate: '2026-12-10', customerName: 'Dara', receiptNo: 'AF-2' },
    { storeId: 1, status: 'ready', dueDate: '2026-12-12', customerName: 'Vy', receiptNo: 'AF-3' },
    { storeId: 1, status: 'collected', dueDate: '2026-12-01', customerName: 'Old', receiptNo: 'AF-0' },
    { storeId: 2, status: 'received', dueDate: '2026-12-20', customerName: 'Far', receiptNo: 'BW-1' },
  ];
  const b = jobBuckets(jobs, 1, '2026-12-10'); assert.equal(b.late.length, 1); assert.equal(b.late[0].daysLate, 3); assert.equal(b.today.length, 1); assert.equal(b.ready.length, 1);
  const t = buildChecklistMorning({ date: '2026-12-10', stores: CS, jobs });
  assert.match(t, /🏬 AF\n🔴 កែយឺត 1\n   • Sok · AF-1 · យឺត 3 ថ្ងៃ/); assert.match(t, /ត្រូវយកថ្ងៃនេះ 1/); assert.match(t, /រួចរាល់ ទូរស័ព្ទប្រាប់អតិថិជន 1/);
  assert.match(t, /🏬 BW\n✅ គ្មានការកែយឺត/); assert.ok(!t.includes('WH') && !t.includes('Old'));
  assert.match(t, new RegExp(`9\\. ${DEFAULT_TASKS[8].km}`));
});
test('checklist evening: lists what each shop still has to do, and says when all are done', () => {
  const ticks = new Map([[1, Object.fromEntries(DEFAULT_TASKS.map((k) => [k.id, { ts: 1 }]))], [2, { late: { ts: 1 } }]]);
  const r = buildChecklistEvening({ date: '2026-12-10', stores: CS, ticks }); assert.equal(r.allDone, false);
  assert.match(r.text, /✅ AF — 9\/9/); assert.match(r.text, /⏳ BW — 1\/9/); assert.ok(!r.text.includes(DEFAULT_TASKS[3].km)); assert.ok(r.text.includes(DEFAULT_TASKS[0].km));
  const all = new Map([[1, Object.fromEntries(DEFAULT_TASKS.map((k) => [k.id, { ts: 1 }]))], [2, Object.fromEntries(DEFAULT_TASKS.map((k) => [k.id, { ts: 1 }]))]]);
  assert.equal(buildChecklistEvening({ date: '2026-12-10', stores: CS, ticks: all }).allDone, true);
});
