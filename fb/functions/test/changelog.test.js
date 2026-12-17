import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeChange, diffFields, summarize } from '../changelog.js';

test('edit: lists each changed field with before and after', () => {
  const e = describeChange({ col: 'expenses', id: 'x1', before: { category: 'Water', amountCents: 1500, storeId: 1 }, after: { category: 'Water', amountCents: 500, storeId: 1 }, authId: 'u1', authType: 'api_key', ts: 5 });
  assert.equal(e.action, 'update'); assert.deepEqual(e.changes, [{ f: 'amountCents', b: '1500', a: '500' }]); assert.equal(e.userId, 'u1'); assert.equal(e.storeId, 1); assert.match(e.summary, /Water · \$5\.00/);
});
test('delete keeps what was deleted; create is logged', () => {
  const d = describeChange({ col: 'income', id: 'i1', before: { amountCents: 12000, date: '2026-12-17', storeId: 2 }, after: null, authId: 'u2', ts: 1 });
  assert.equal(d.action, 'delete'); assert.match(d.summary, /\$120\.00 · 2026-12-17/);
  assert.equal(describeChange({ col: 'income', id: 'i2', before: null, after: { amountCents: 100 }, authId: 'u2', ts: 1 }).action, 'create');
});
test('nothing changed, or the bot creating a waiting invoice: not logged', () => {
  assert.equal(describeChange({ col: 'sales', id: 's', before: { a: 1 }, after: { a: 1 }, ts: 1 }), null);
  assert.equal(describeChange({ col: 'incomePending', id: 'p', before: null, after: { amountCents: 1 }, ts: 1 }), null);
  assert.equal(describeChange({ col: 'incomePending', id: 'p', before: { status: 'pending' }, after: { status: 'approved' }, authId: 'u', ts: 1 }).action, 'update');
});
test('secrets and photos are never written into the log', () => {
  assert.deepEqual(diffFields({ secret: 'abc', photo: 'data:x' }, { secret: 'def', photo: 'data:y' }), [{ f: 'secret', b: '[hidden]', a: '[hidden]' }, { f: 'photo', b: '[hidden]', a: '[hidden]' }]);
  assert.equal(summarize('x', null), 'x');
});
