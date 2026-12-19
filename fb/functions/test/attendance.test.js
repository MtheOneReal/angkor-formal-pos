import test from 'node:test';
import assert from 'node:assert/strict';
import { autoOutTs } from '../logic.js';

test('auto leave uses the person finishing time, never later than now', () => {
  const run = Date.parse('2026-12-19T23:00:00+07:00');
  assert.equal(autoOutTs('2026-12-19', 18 * 60, run), Date.parse('2026-12-19T18:00:00+07:00'));
  assert.equal(autoOutTs('2026-12-19', null, run), run);
  assert.equal(autoOutTs('2026-12-19', 23 * 60 + 30, run), run);
});
