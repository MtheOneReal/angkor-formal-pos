// Pure helpers (no Firebase imports) so they can be tested on their own.

// Same rule the app uses to turn a cashier's PIN into their sign-in password.
export const tillPassword = (pin, storeCode) => `${pin}-${storeCode}-af`;

// Today's date in Phnom Penh (UTC+7), as YYYY-MM-DD.
export const phnomPenhDate = (now = Date.now()) => new Date(now + 7 * 3600 * 1000).toISOString().slice(0, 10);

const usd = (c) => `$${((c || 0) / 100).toFixed(2)}`;

// stores: [{id,name,active,kind}], stats: Map "storeId_date" -> dailyStats doc, expenses: [{storeId,date,amountCents}]
export function buildSummary({ date, stores, stats, expenses = [] }) {
  const shops = stores.filter((s) => s.active !== false && s.kind !== 'warehouse').sort((a, b) => a.id - b.id);
  let total = 0; let orders = 0; const lines = [];
  for (const st of shops) {
    const x = stats.get(`${st.id}_${date}`) || {}; const by = x.byMethod || {};
    const ex = expenses.filter((e) => Number(e.storeId) === st.id && e.date === date).reduce((n, e) => n + (e.amountCents || 0), 0);
    total += x.salesCents || 0; orders += x.orders || 0;
    lines.push(`${st.name}: ${usd(x.salesCents)} (${x.orders || 0} orders, cash ${usd(by.cash)}, KHQR ${usd(by.khqr)}${ex ? `, expenses ${usd(ex)}` : ''})`);
  }
  return [`Angkor Formal — ${date}`, ...lines, `Total: ${usd(total)} · ${orders} orders`].join('\n');
}

export function validPin(pin) { return /^\d{4,6}$/.test(String(pin || '')); }

// ---------- daily manager checklist ----------
// The tasks every manager ticks each day. The owner can change this list in Settings; this is the starting list.
export const DEFAULT_TASKS = [
  { id: 'open', en: 'Shop opened on time, floor swept, glass and mirrors wiped', km: 'ហាងបើកទាន់ពេល បោសសម្អាតឥដ្ឋ និងជូតកញ្ចក់' },
  { id: 'arrange', en: 'Clothes arranged neatly by size and colour, wrinkled items steamed', km: 'រៀបអាវឱ្យស្អាតតាមទំហំ និងពណ៌ ហើយអ៊ុតអាវដែលជ្រួញ' },
  { id: 'cash', en: 'Cash float counted and shift opened in the app', km: 'រាប់ប្រាក់ដើមថ្ងៃ ហើយបើកវេនក្នុងប្រព័ន្ធ' },
  { id: 'late', en: 'Check late alterations and call those customers', km: 'ពិនិត្យការកែដែលយឺត ហើយទូរស័ព្ទប្រាប់អតិថិជន' },
  { id: 'alter', en: 'Enter every alteration taken today in the app, send new ones to the tailor, collect and check finished ones', km: 'ចុះបញ្ជីការកែថ្ងៃនេះទាំងអស់ក្នុងប្រព័ន្ធ ផ្ញើទៅជាងកែ និងទទួលអាវដែលកែរួចមកពិនិត្យ' },
  { id: 'call', en: 'Call customers whose alteration is ready and update every status in the app', km: 'ទូរស័ព្ទប្រាប់អតិថិជនដែលអាវរួចរាល់ ហើយប្តូរស្ថានភាពក្នុងប្រព័ន្ធ' },
  { id: 'fitting', en: 'Fitting room tidy, displays refilled from storage, sold-out sizes noted', km: 'បន្ទប់ពាក់ស្អាត បំពេញទំនិញលើកន្លែងតាំងបង្ហាញ ហើយកត់ទំហំដែលអស់' },
  { id: 'cashclose', en: 'Cash counted and matches the day’s sales, sales posted to the Telegram group', km: 'រាប់ប្រាក់ឱ្យត្រូវនឹងការលក់ ហើយផ្ញើការលក់ទៅក្រុម Telegram' },
  { id: 'close', en: 'Shop cleaned, tomorrow’s pickups bagged, lights and AC off, door locked', km: 'សម្អាតហាង រៀបអាវសម្រាប់អតិថិជនមកយកថ្ងៃស្អែក បិទភ្លើង ម៉ាស៊ីនត្រជាក់ និងចាក់សោរទ្វារ' },
];

const dayNum = (iso) => Math.round(Date.parse(`${iso}T00:00:00Z`) / 86400000);

// jobs: alteration documents [{storeId,status,dueDate,customerName,receiptNo}]. Returns what needs attention for one shop.
export function jobBuckets(jobs, storeId, date) {
  const open = jobs.filter((j) => Number(j.storeId) === Number(storeId) && j.status !== 'collected');
  const late = open.filter((j) => j.dueDate && j.dueDate < date).map((j) => ({ ...j, daysLate: dayNum(date) - dayNum(j.dueDate) })).sort((a, b) => b.daysLate - a.daysLate);
  const today = open.filter((j) => j.dueDate === date);
  const ready = open.filter((j) => j.status === 'ready');
  return { open: open.length, late, today, ready };
}

const shopsOf = (stores) => stores.filter((s) => s.active !== false && s.kind !== 'warehouse').sort((a, b) => a.id - b.id);
const taskText = (t) => t.km || t.en;
const TICK_HELP = ['បើក POS ហើយចុចធីកការងារនីមួយៗពេលធ្វើរួច៖', 'https://mtheonereal.github.io/angkor-formal-pos/#/checklist'];

// Morning message for the managers' group: what is late in each shop, plus the day's task list.
export function buildChecklistMorning({ date, stores, jobs, tasks = DEFAULT_TASKS }) {
  const out = [`☀️ ការងារប្រចាំថ្ងៃ — ${date}`, ''];
  for (const st of shopsOf(stores)) {
    const b = jobBuckets(jobs, st.id, date);
    out.push(`🏬 ${st.name}`);
    if (!b.late.length && !b.today.length && !b.ready.length) out.push(b.open ? `✅ គ្មានការកែយឺត (កំពុងកែ ${b.open})` : '✅ គ្មានការកែយឺត');
    if (b.late.length) {
      out.push(`🔴 កែយឺត ${b.late.length}`);
      for (const j of b.late.slice(0, 6)) out.push(`   • ${j.customerName || '—'} · ${j.receiptNo || ''} · យឺត ${j.daysLate} ថ្ងៃ`);
      if (b.late.length > 6) out.push(`   … +${b.late.length - 6}`);
    }
    if (b.today.length) out.push(`🟡 ត្រូវយកថ្ងៃនេះ ${b.today.length}`);
    if (b.ready.length) out.push(`🟢 រួចរាល់ ទូរស័ព្ទប្រាប់អតិថិជន ${b.ready.length}`);
    out.push('');
  }
  out.push('📋 ការងារថ្ងៃនេះ');
  tasks.forEach((t, i) => out.push(`${i + 1}. ${taskText(t)}`));
  out.push('', ...TICK_HELP);
  return out.join('\n');
}

// Evening reminder: which shops have not finished. ticks: Map storeId -> { taskId: {...} }. Returns { text, allDone }.
export function buildChecklistEvening({ date, stores, ticks, tasks = DEFAULT_TASKS }) {
  const lines = []; let allDone = true;
  for (const st of shopsOf(stores)) {
    const t = ticks.get(Number(st.id)) || {}; const left = tasks.filter((k) => !t[k.id]);
    if (!left.length) { lines.push(`✅ ${st.name} — ${tasks.length}/${tasks.length}`); continue; }
    allDone = false; lines.push(`⏳ ${st.name} — ${tasks.length - left.length}/${tasks.length}`);
    for (const k of left.slice(0, 6)) lines.push(`   • ${taskText(k)}`);
  }
  const head = allDone ? `🎉 ការងារថ្ងៃនេះរួចរាល់ទាំងអស់ — ${date}` : `🔔 ការងារមិនទាន់ចប់ — ${date}`;
  return { allDone, text: [head, '', ...lines, ...(allDone ? [] : ['', ...TICK_HELP])].join('\n') };
}

// 11pm auto leave: the person's own finishing time that day if one is set (never later than now), else the moment it runs.
export function autoOutTs(date, schedEnd, runTs) {
  if (!Number.isInteger(schedEnd) || schedEnd < 0 || schedEnd > 1439) return runTs;
  return Math.min(Date.parse(`${date}T00:00:00+07:00`) + schedEnd * 60000, runTs);
}
