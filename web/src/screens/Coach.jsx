import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useApp, Ic } from '../ui.jsx';
import { usd } from '../format.js';

// The attendance coach: Claude's morning note for this person, a small chat, and (for managers) the team's notes.
export default function Coach() {
  const { me, lang } = useApp(); const km = lang === 'km'; const L = (en, kmt) => (km ? kmt : en);
  const [d, setD] = useState(null); const [q, setQ] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [showTeam, setShowTeam] = useState(false);
  const [chatOpen, setChatOpen] = useState(() => { try { return localStorage.getItem('coachChat') !== '0'; } catch { return true; } });
  const toggleChat = () => setChatOpen((v) => { try { localStorage.setItem('coachChat', v ? '0' : '1'); } catch { /* ignore */ } return !v; });
  const load = () => api.get('/attendance/advice').then(setD).catch(() => {});
  useEffect(() => { load(); }, []);
  useEffect(() => { const id = setInterval(load, d?.waiting ? 8000 : 90000); return () => clearInterval(id); }, [d?.waiting]);
  if (!d) return null;
  const pick = (o) => (o && (km ? o.km || o.en : o.en || o.km)) || '';
  const m = d.mine; const st = m?.stats || {};
  const send = async (e) => {
    e.preventDefault(); const text = q.trim(); if (text.length < 2 || busy) return; setBusy(true); setErr('');
    try { await api.post('/attendance/advice/chat', { text, lang }); setQ(''); await load(); } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  const chips = (s, kind) => kind === 'leader' ? [
    [L('Team on time', 'ក្រុមទាន់ម៉ោង'), `${s.ontime_pct ?? 0}%`, (s.ontime_pct || 0) >= 90 ? 'ok' : 'late'],
    [L('Late days', 'ថ្ងៃយឺត'), s.late_days ?? 0, (s.late_days || 0) > 0 ? 'late' : 'ok'],
    [L('Improving', 'កំពុងប្រសើរ'), s.improving ?? 0, 'ok'],
  ] : [
    [L('Late days', 'ថ្ងៃយឺត'), s.late_days ?? 0, (s.late_days || 0) > 0 ? 'late' : 'ok'],
    [L('On-time streak', 'ទាន់ម៉ោងជាប់គ្នា'), `${s.streak ?? 0} ${L('days', 'ថ្ងៃ')}`, 'ok'],
    ...((s.fee_cents || 0) > 0 ? [[L('Late fees', 'ថ្លៃយឺត'), usd(s.fee_cents), 'late']] : []),
  ];
  return (
    <div className="card atb coach">
      <div className="atb-ph"><span><Ic k="spark" h={25} s={20} />{me.is_super ? L('Leadership coach', 'គ្រូណែនាំភាពជាអ្នកដឹកនាំ') : L('Your coach', 'គ្រូណែនាំរបស់អ្នក')} <span className="muted small">· Claude</span></span></div>
      {<div className={`coach-note ${m?.kind || 'welcome'}`}>
        {m ? <>
          <b className="coach-head">{pick(m.headline)}</b>
          <p>{pick(m.text)}</p>
          <div className="coach-chips">{chips(st, m.kind).map(([k, v, c]) => <span key={k} className={`coach-chip ${c}`}>{k}: <b>{v}</b></span>)}<span className="muted small">{L('last 30 days', '៣០ថ្ងៃចុងក្រោយ')}</span></div>
        </> : <p className="muted">{L('Your coach is getting to know you. Your first note arrives tomorrow morning.', 'គ្រូរបស់អ្នកកំពុងស្គាល់អ្នក។ កំណត់ត្រាដំបូងនឹងមកដល់ព្រឹកស្អែក។')}</p>}
      </div>}
      <button type="button" className="coach-tog coach-chat-tog" onClick={toggleChat} aria-expanded={chatOpen}>
        <span>{L('Chat with Claude', 'ជជែកជាមួយ Claude')}{!chatOpen && d.waiting && <span className="badge">{L('thinking…', 'កំពុងគិត…')}</span>}</span>
        <svg className={`coach-chev${chatOpen ? ' open' : ''}`} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {chatOpen && <div className="coach-chat">
        {d.messages.slice(-6).map((x) => <div key={x.id} className={`coach-msg ${x.role}`}>{x.text}</div>)}
        {d.waiting && <div className="coach-msg claude muted">{L('Claude is thinking…', 'Claude កំពុងគិត…')}</div>}
        <form onSubmit={send} className="coach-form">
          <input value={q} onChange={(e) => setQ(e.target.value)} maxLength={600} placeholder={L('Ask your coach, or tell him what is making mornings hard', 'សួរគ្រូ ឬប្រាប់អ្វីដែលធ្វើឲ្យពេលព្រឹកពិបាក')} />
          <button className="btn primary coach-send" disabled={busy || q.trim().length < 2} aria-label={L('Send', 'ផ្ញើ')}><Ic k="send" h={25} s={18} /></button>
        </form>
        {err && <div className="error small">{err}</div>}
      </div>}
      {d.team.length > 0 && <div className="coach-team">
        <button type="button" className="coach-tog" onClick={() => setShowTeam((v) => !v)}><span>{L('What Claude told the team', 'អ្វីដែល Claude ប្រាប់ក្រុម')} <span className="badge">{d.team.length}</span></span><span className="muted small">{showTeam ? L('Hide', 'លាក់') : L('Show', 'បង្ហាញ')}</span></button>
        {showTeam && d.team.map((t) => (
          <div key={t.id} className="atb-pr col"><span className="atb-split"><b>{t.name}</b><span className="muted small">{t.shop}</span></span>
            <span className="small">{pick(t.headline)}</span>
            <span className="coach-chips">{chips(t.stats).map(([k, v, c]) => <span key={k} className={`coach-chip ${c}`}>{k}: <b>{v}</b></span>)}</span></div>))}
      </div>}
    </div>
  );
}
