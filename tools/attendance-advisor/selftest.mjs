import assert from 'node:assert/strict';
import { statsFor, lastJson, ymd } from './lib.mjs';
const rows = [['2026-12-01', true, 12], ['2026-12-02', false, 0], ['2026-12-03', true, 5], ['2026-12-08', true, 9], ['2026-12-09', false, 0], ['2026-12-10', false, 0], ['2026-10-20', true, 30]]
  .map(([date, late, lateMin]) => ({ date, late, lateMin, feeCents: late ? 500 : 0 }));
const s = statsFor(rows, '2026-12-10');
assert.equal(s.last30.days, 6); assert.equal(s.last30.late_days, 3); assert.equal(s.last30.late_minutes, 26); assert.equal(s.last30.fee_cents, 1500);
assert.equal(s.last30.ontime_streak, 2); assert.equal(s.last30.avg_late_minutes, 9); assert.equal(s.previous30.late_days, 1);
assert.deepEqual(lastJson('noise {"a":1} more {"b":{"c":2}}'), { b: { c: 2 } });
assert.equal(ymd(Date.parse('2026-12-10T20:00:00Z')), '2026-12-11'); // Cambodia is UTC+7
console.log('selftest ok');
