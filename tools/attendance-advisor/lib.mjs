// Shared pieces of the attendance coach: Firebase, data, and asking Claude.
import { readFileSync, existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const HERE = dirname(fileURLToPath(import.meta.url));
const env = Object.fromEntries((existsSync(join(HERE, '.env')) ? readFileSync(join(HERE, '.env'), 'utf8') : '')
  .split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => [l.split('=')[0].trim(), l.slice(l.indexOf('=') + 1).trim()]));
export const CLAUDE_MODEL = env.CLAUDE_MODEL || 'opus';
export const SKILL = existsSync(join(HERE, 'skill.md')) ? readFileSync(join(HERE, 'skill.md'), 'utf8') : '';
const HOME = process.env.HOME || '';
const PATH = `/opt/homebrew/bin:/usr/local/bin:${HOME}/.local/bin:${HOME}/.npm-global/bin:${process.env.PATH || ''}`;

// Cambodia is UTC+7 all year
export const ppDate = (ms) => new Date(ms + 7 * 3600000);
export const ymd = (ms) => ppDate(ms).toISOString().slice(0, 10);
export const minutesOf = (ms) => { const d = ppDate(ms); return d.getUTCHours() * 60 + d.getUTCMinutes(); };

export async function connect() {
  if (process.env.COACH_FAKE_DB) return (await import(process.env.COACH_FAKE_DB)).default(); // used only by the tests
  const { default: admin } = await import('firebase-admin');
  admin.initializeApp({ credential: admin.credential.cert(JSON.parse(readFileSync(join(HERE, 'service-account.json'), 'utf8'))) });
  const db = admin.firestore(); db.settings({ preferRest: true });
  return { admin, db };
}

// Turn presence rows into the numbers the coach reads. Pure: easy to test.
export function statsFor(rows, today) {
  const day = (r) => r.date;
  const win = (from, to) => rows.filter((r) => day(r) >= from && day(r) < to).sort((a, b) => (a.date < b.date ? -1 : 1));
  const addDays = (d, n) => ymd(Date.parse(`${d}T00:00:00Z`) + n * 864e5);
  const tomorrow = addDays(today, 1), from30 = addDays(today, -29), from60 = addDays(today, -59);
  const cur = win(from30, tomorrow), prev = win(from60, from30);
  const lateOf = (rs) => rs.filter((r) => r.late);
  const l = lateOf(cur); const mins = l.reduce((a, r) => a + (r.lateMin || 0), 0);
  const wd = {}; for (const r of l) { const w = new Date(`${r.date}T00:00:00Z`).getUTCDay(); wd[w] = (wd[w] || 0) + 1; }
  const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const worst = Object.entries(wd).sort((a, b) => b[1] - a[1])[0];
  let streak = 0; for (let i = cur.length - 1; i >= 0 && !cur[i].late; i--) streak++;
  let run = 0, longest = 0; for (const r of cur) { run = r.late ? run + 1 : 0; longest = Math.max(longest, run); }
  return {
    last30: { days: cur.length, late_days: l.length, late_minutes: mins, avg_late_minutes: l.length ? Math.round(mins / l.length) : 0, fee_cents: cur.reduce((a, r) => a + (r.feeCents || 0), 0), worst_weekday: worst && worst[1] >= 2 ? names[worst[0]] : null, longest_late_streak: longest, ontime_streak: streak, left_early_days: cur.filter((r) => (r.leftEarlyMin || 0) > 0).length },
    previous30: { days: prev.length, late_days: lateOf(prev).length, late_minutes: lateOf(prev).reduce((a, r) => a + (r.lateMin || 0), 0) },
  };
}

export async function gather(db) {
  const today = ymd(Date.now());
  const from60 = ymd(Date.now() - 59 * 864e5);
  const setup = (await db.collection('setup').doc('state').get()).data() || {};
  const stores = Object.fromEntries((await db.collection('publicStores').get()).docs.map((d) => [Number(d.data().id ?? d.id), d.data().name]));
  const dir = (await db.collection('staffDirectory').get()).docs.map((d) => ({ id: d.id, ...d.data() }))
    .filter((r) => r.active !== false && r.id !== setup.firstOwner && (['manager', 'cashier'].includes(r.role) || (r.role === 'owner' && r.worksIn != null)));
  const pres = (await db.collection('attendancePresence').where('date', '>=', from60).get()).docs.map((d) => d.data()).filter((r) => !r.admin);
  const people = dir.map((r) => {
    const mine = pres.filter((p) => p.userId === r.id);
    const storeId = Number((r.storeIds || []).map(Number)[0] ?? r.worksIn ?? mine[mine.length - 1]?.storeId);
    return { id: r.id, name: r.name, role: r.role, storeId, shop: stores[storeId] || '', hours: { start_min: Number.isInteger(r.workStartMin) ? r.workStartMin : null, end_min: Number.isInteger(r.workEndMin) ? r.workEndMin : null, day_off: Number.isInteger(r.dayOff) ? r.dayOff : null }, stats: statsFor(mine, today) };
  });
  return { today, people, adminUid: setup.firstOwner || null };
}

// Ask Claude Code (signed in on this Mac) and return its plain text answer.
export function askClaude(prompt) {
  return new Promise((resolve, reject) => {
    const p = spawn('claude', ['--model', CLAUDE_MODEL, '-p', '--output-format', 'text'], { env: { ...process.env, PATH } });
    let out = '', err = '';
    const timer = setTimeout(() => { p.kill(); reject(new Error('claude timed out')); }, 8 * 60 * 1000);
    p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; });
    p.on('error', (e) => { clearTimeout(timer); reject(e); });
    p.on('close', (code) => { clearTimeout(timer); if (code !== 0) return reject(new Error(`claude exited ${code}: ${err.slice(0, 300)}`)); resolve(out.replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, '').replace(/\r/g, '').trim()); });
    p.stdin.end(prompt);
  });
}

// The last JSON object in a reply
export function lastJson(text) {
  const end = text.lastIndexOf('}');
  for (let i = text.lastIndexOf('{', end); i >= 0; i = text.lastIndexOf('{', i - 1)) { try { return JSON.parse(text.slice(i, end + 1)); } catch { /* keep looking */ } }
  return null;
}

// Team-wide numbers for the owner's leadership note (the owner may see names)
export function teamSummary(people) {
  const w = people.filter((p) => p.stats.last30.days);
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const days = w.reduce((a, p) => a + p.stats.last30.days, 0), late = w.reduce((a, p) => a + p.stats.last30.late_days, 0);
  const pdays = w.reduce((a, p) => a + p.stats.previous30.days, 0), plate = w.reduce((a, p) => a + p.stats.previous30.late_days, 0);
  const improving = w.filter((p) => p.stats.previous30.late_days > p.stats.last30.late_days).length;
  return {
    team: { people: people.length, days_worked: days, late_days: late, ontime_pct: pct(days - late, days), previous_ontime_pct: pct(pdays - plate, pdays), improving },
    staff: people.map((p) => ({ name: p.name, shop: p.shop, hours: p.hours, late_days: p.stats.last30.late_days, days: p.stats.last30.days, avg_late_min: p.stats.last30.avg_late_minutes, worst_weekday: p.stats.last30.worst_weekday, ontime_streak: p.stats.last30.ontime_streak, previous_late_days: p.stats.previous30.late_days, left_early_days: p.stats.last30.left_early_days })),
  };
}
