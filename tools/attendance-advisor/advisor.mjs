// Attendance coach, morning run (Mac mini): writes one private note per staff member.
// Run by hand:  node advisor.mjs        Try without saving:  node advisor.mjs --dry
import { connect, gather, askClaude, lastJson, teamSummary, SKILL } from './lib.mjs';

const DRY = process.argv.includes('--dry');
const { admin, db } = await connect();
const { today, people, adminUid } = await gather(db);
console.log(`${today}: ${people.length} people`);
const ok = (t) => typeof t === 'string' && t.trim().length > 8 && t.trim().length < 900;
const WELCOME = {
  headline: { en: 'Welcome to the team', km: 'សូមស្វាគមន៍មកកាន់ក្រុម' },
  text: { en: 'Glad to have you. Being on time is how this team says "you matter" to each other and to our customers. Your coach is here to help, never to judge. Ask me anything, any time.', km: 'រីករាយដែលមានអ្នកក្នុងក្រុម។ ការមកទាន់ម៉ោងជារបៀបដែលក្រុមនេះប្រាប់គ្នាថា «អ្នកសំខាន់» ចំពោះគ្នា និងអតិថិជន។ គ្រូនៅទីនេះដើម្បីជួយ មិនមែនវិនិច្ឆ័យទេ។ សួរបានគ្រប់ពេល។' },
};

for (const p of people) {
  const prev = (await db.collection('attendanceAdvice').doc(p.id).get()).data();
  let note;
  if (!p.stats.last30.days) note = { kind: 'welcome', ...WELCOME };
  else {
    const prompt = `${SKILL}\n\n---\nWrite today's note for this person.\n${JSON.stringify({ today, name: p.name, shop: p.shop, hours: p.hours, stats: p.stats, earlier: prev ? [prev.headline?.en, prev.text?.en].filter(Boolean) : [] })}\n\nReply with ONLY the JSON object.`;
    try {
      const j = lastJson(await askClaude(prompt));
      if (!j || !ok(j.text?.en) || !ok(j.headline?.en)) throw new Error('no usable note');
      note = { kind: p.stats.last30.late_days === 0 ? 'praise' : 'coach', headline: { en: j.headline.en.trim(), km: ok(j.headline.km) ? j.headline.km.trim() : null }, text: { en: j.text.en.trim(), km: ok(j.text.km) ? j.text.km.trim() : null } };
    } catch (e) { console.error(`${p.name}: ${e.message}`); continue; }
  }
  console.log(`- ${p.name} [${note.kind}] ${note.headline.en}${DRY ? `\n    ${note.text.en}\n    ${note.text.km || ''}` : ''}`);
  if (DRY) continue;
  await db.collection('attendanceAdvice').doc(p.id).set({ userId: p.id, storeId: p.storeId, name: p.name, shop: p.shop, kind: note.kind, headline: note.headline, text: note.text, stats: { late_days: p.stats.last30.late_days, late_minutes: p.stats.last30.late_minutes, streak: p.stats.last30.ontime_streak, fee_cents: p.stats.last30.fee_cents, days: p.stats.last30.days }, forDate: today, updatedAt: Date.now() });
}

// The owner's own leadership note
if (adminUid && people.some((p) => p.stats.last30.days)) {
  const sum = teamSummary(people);
  const prev = (await db.collection('attendanceAdvice').doc(adminUid).get()).data();
  try {
    const j = lastJson(await askClaude(`${SKILL}\n\n---\nWrite today's leadership note.\n${JSON.stringify({ mode: 'owner', today, ...sum, earlier: prev ? [prev.headline?.en, prev.text?.en].filter(Boolean) : [] })}\n\nReply with ONLY the JSON object.`));
    if (!j || !ok(j.text?.en) || !ok(j.headline?.en)) throw new Error('no usable note');
    const n = { kind: 'leader', headline: { en: j.headline.en.trim(), km: ok(j.headline.km) ? j.headline.km.trim() : null }, text: { en: j.text.en.trim(), km: ok(j.text.km) ? j.text.km.trim() : null } };
    console.log(`- OWNER [leader] ${n.headline.en}${DRY ? `\n    ${n.text.en}\n    ${n.text.km || ''}` : ''}`);
    if (!DRY) await db.collection('attendanceAdvice').doc(adminUid).set({ userId: adminUid, storeId: 0, name: 'Owner', shop: '', ...n, stats: { ontime_pct: sum.team.ontime_pct, late_days: sum.team.late_days, improving: sum.team.improving }, forDate: today, updatedAt: Date.now() });
  } catch (e) { console.error(`owner: ${e.message}`); }
}
process.exit(0);
