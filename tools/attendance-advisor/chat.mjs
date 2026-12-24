// Attendance coach chat (always running on the Mac mini): answers the questions staff type under their note.
import { connect, gather, askClaude, teamSummary, SKILL } from './lib.mjs';

const { db } = await connect();
let cache = { at: 0, data: null, admin: null };
const people = async () => { if (!cache.data || Date.now() - cache.at > 10 * 60 * 1000) { const g = await gather(db); cache = { at: Date.now(), data: g.people, admin: g.adminUid }; } return cache.data; };

async function answer(m) {
  const all = await people();
  const p = all.find((x) => x.id === m.uid);
  const note = (await db.collection('attendanceAdvice').doc(m.uid).get()).data();
  const history = (await db.collection('advisorChat').where('uid', '==', m.uid).get()).docs.map((d) => d.data()).sort((a, b) => a.createdAt - b.createdAt).slice(-12);
  const convo = history.map((h) => `${h.role === 'user' ? (p?.name || 'Staff') : 'Claude'}: ${h.text}`).join('\n');
  if (cache.admin && m.uid === cache.admin) {
    return askClaude(`${SKILL}\n\n---\nYou are chatting with the owner. mode: owner. Chat reply.\nTeam data: ${JSON.stringify(teamSummary(all))}\nYour note to him today: ${note ? note.text?.en : '(none yet)'}\nlang: ${m.lang || 'en'}\n\nConversation so far:\n${history.map((h) => `${h.role === 'user' ? 'Owner' : 'Claude'}: ${h.text}`).join('\n')}\n\nReply to his last message now. Plain text only.`);
  }
  const prompt = `${SKILL}\n\n---\nYou are chatting with ${p?.name || m.name}${p?.shop ? ` of ${p.shop}` : ''}. This is a chat reply.\nTheir numbers: ${JSON.stringify(p ? { hours: p.hours, stats: p.stats } : {})}\nYour note to them today: ${note ? note.text?.en : '(none yet)'}\nlang: ${m.lang || 'en'}\n\nConversation so far:\n${convo}\n\nReply to their last message now. Plain text only.`;
  return askClaude(prompt);
}

console.log('attendance coach chat is listening');
for (;;) {
  try {
    const snap = await db.collection('advisorChat').where('status', '==', 'new').get();
    for (const d of snap.docs) {
      const m = d.data();
      await d.ref.update({ status: 'working' });
      try {
        const text = (await answer(m)).slice(0, 900);
        await db.collection('advisorChat').add({ uid: m.uid, role: 'claude', text, status: 'done', createdAt: Date.now() });
        await d.ref.update({ status: 'done' });
      } catch (e) { console.error(`${m.name}: ${e.message}`); await d.ref.update({ status: 'new' }); await new Promise((r) => setTimeout(r, 30000)); }
    }
  } catch (e) { console.error(e.message); }
  await new Promise((r) => setTimeout(r, 10000));
}
