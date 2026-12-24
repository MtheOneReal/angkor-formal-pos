import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useApp, useToast, Choice, Ic, shortDate } from '../ui.jsx';

// Leave: staff ask for days off and see their balance; managers decide and see the leave plan.
const TYPES = [['annual', 'Annual leave', 'ច្បាប់ប្រចាំឆ្នាំ'], ['sick', 'Sick', 'ឈឺ'], ['other', 'Other', 'ផ្សេងៗ']];
const range = (a, b) => (a === b ? shortDate(a) : `${shortDate(a)} – ${shortDate(b)}`);

export default function Leave() {
  const { me, lang } = useApp(); const km = lang === 'km'; const L = (en, kmt) => (km ? kmt : en);
  const [toast, show] = useToast();
  const admin = !!me.is_super && !me.preview; const manager = me.perms.includes('attendance.manage');
  const [d, setD] = useState(null); const [err, setErr] = useState(''); const [busy, setBusy] = useState('');
  const [f, setF] = useState({ type: 'annual', from: '', to: '', reason: '' });
  const [g, setG] = useState({ user_id: '', type: 'annual', from: '', to: '', reason: '' });
  const load = () => api.get('/leave').then(setD).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  if (!d) return <div className="muted" style={{ padding: 16 }}>{err || '…'}</div>;
  const typeName = (t) => { const x = TYPES.find((y) => y[0] === t) || TYPES[2]; return L(x[1], x[2]); };
  const statusBadge = (x) => ({ pending: <span className="badge low">{L('Pending', 'រង់ចាំ')}</span>, approved: <span className="badge ok">{L('Approved', 'អនុម័ត')}</span>, rejected: <span className="badge late">{L('Not approved', 'មិនអនុម័ត')}</span>, cancelled: <span className="badge">{L('Cancelled', 'បានលុប')}</span> }[x.status]);
  const act = async (key, fn, okMsg) => { setBusy(key); setErr(''); try { await fn(); show(okMsg); await load(); } catch (e) { setErr(e.message); } finally { setBusy(''); } };
  const send = (e) => { e.preventDefault(); if (!f.from) { setErr(L('Choose the first day.', 'ជ្រើសថ្ងៃចាប់ផ្តើម។')); return; } act('send', async () => { await api.post('/leave', { ...f, to: f.to || f.from }); setF({ type: f.type, from: '', to: '', reason: '' }); }, L('Request sent to your manager', 'បានផ្ញើសំណើទៅអ្នកគ្រប់គ្រង')); };
  const record = (e) => { e.preventDefault(); if (!g.user_id) { setErr(L('Choose the person.', 'ជ្រើសបុគ្គលិក។')); return; } if (!g.from) { setErr(L('Choose the first day.', 'ជ្រើសថ្ងៃចាប់ផ្តើម។')); return; } act('rec', async () => { await api.post('/leave', { ...g, to: g.to || g.from }); setG({ user_id: g.user_id, type: g.type, from: '', to: '', reason: '' }); }, L('Leave recorded', 'បានកត់ត្រាច្បាប់')); };
  const left = Math.max(0, d.allowance - d.used - d.pending_days); const pct = d.allowance ? Math.min(100, Math.round((d.used / d.allowance) * 100)) : 0; const pctP = d.allowance ? Math.min(100 - pct, Math.round((d.pending_days / d.allowance) * 100)) : 0;
  const today = d.today;

  const Balance = () => (
    <div className="card atb"><div className="atb-ph"><span><Ic k="leave" h={210} s={20} /> {L('Your leave this year', 'ច្បាប់របស់អ្នកឆ្នាំនេះ')}</span></div>
      <div className="lv-bal"><div className="lv-big"><b>{left}</b> <span className="muted">{L(`of ${d.allowance} days left`, `នៅសល់ ក្នុងចំណោម ${d.allowance} ថ្ងៃ`)}</span></div>
        <div className="lv-bar"><i style={{ width: `${pct}%` }} /><i className="p" style={{ width: `${pctP}%` }} /></div>
        <div className="muted small">{L(`${d.used} used`, `បានប្រើ ${d.used}`)}{d.pending_days > 0 && ` · ${L(`${d.pending_days} waiting for approval`, `${d.pending_days} រង់ចាំអនុម័ត`)}`} · {L('Sick leave is not counted', 'ច្បាប់ឈឺមិនកាត់ចេញទេ')}</div></div></div>);
  const Ask = () => (
    <form className="card atb" onSubmit={send}><div className="atb-ph"><span><Ic k="plus" h={150} s={20} /> {L('Ask for leave', 'ស្នើសុំច្បាប់')}</span></div>
      <div className="lv-form">
        <Choice value={f.type} onChange={(v) => setF({ ...f, type: v })} options={TYPES.map((t) => ({ value: t[0], label: L(t[1], t[2]) }))} label={L('Type', 'ប្រភេទ')} />
        <div className="lv-dates"><label>{L('First day', 'ថ្ងៃដំបូង')}<input type="date" min={today} value={f.from} onChange={(e) => setF({ ...f, from: e.target.value, to: f.to && f.to < e.target.value ? e.target.value : f.to })} /></label>
          <label>{L('Last day', 'ថ្ងៃចុងក្រោយ')}<input type="date" min={f.from || today} value={f.to} placeholder={f.from} onChange={(e) => setF({ ...f, to: e.target.value })} /></label></div>
        <label>{f.type === 'other' ? L('Reason', 'មូលហេតុ') : L('Reason (optional)', 'មូលហេតុ (ស្រេចចិត្ត)')}<input value={f.reason} maxLength={200} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder={L('e.g. family event in the province', 'ឧ. កិច្ចការគ្រួសារនៅខេត្ត')} /></label>
        <div className="muted small">{L('Your day off is not counted. If you leave one day blank, it is a single day.', 'ថ្ងៃឈប់សម្រាកមិនរាប់ទេ។ បើមិនជ្រើសថ្ងៃចុងក្រោយ គឺមួយថ្ងៃ។')}</div>
        <button className="btn primary" disabled={busy === 'send'}>{L('Send request', 'ផ្ញើសំណើ')}</button>
      </div></form>);
  const Record = () => (
    <form className="card atb" onSubmit={record}><div className="atb-ph"><span><Ic k="plus" h={150} s={20} /> {L('Record leave for someone', 'កត់ត្រាច្បាប់ជំនួសបុគ្គលិក')}</span></div>
      <div className="lv-form">
        <div className="muted small">{L('When someone tells you by phone or message. It is approved straight away.', 'ពេលបុគ្គលិកប្រាប់តាមទូរស័ព្ទ ឬសារ។ អនុម័តភ្លាមៗ។')}</div>
        <Choice value={g.user_id} onChange={(v) => setG({ ...g, user_id: v })} options={d.team.people.map((x) => ({ value: x.id, label: x.name }))} label={L('Person', 'បុគ្គលិក')} />
        <Choice value={g.type} onChange={(v) => setG({ ...g, type: v })} options={TYPES.map((t) => ({ value: t[0], label: L(t[1], t[2]) }))} label={L('Type', 'ប្រភេទ')} />
        <div className="lv-dates"><label>{L('First day', 'ថ្ងៃដំបូង')}<input type="date" min={today} value={g.from} onChange={(e) => setG({ ...g, from: e.target.value, to: g.to && g.to < e.target.value ? e.target.value : g.to })} /></label>
          <label>{L('Last day', 'ថ្ងៃចុងក្រោយ')}<input type="date" min={g.from || today} value={g.to} onChange={(e) => setG({ ...g, to: e.target.value })} /></label></div>
        <label>{g.type === 'other' ? L('Reason', 'មូលហេតុ') : L('Reason (optional)', 'មូលហេតុ (ស្រេចចិត្ត)')}<input value={g.reason} maxLength={200} onChange={(e) => setG({ ...g, reason: e.target.value })} /></label>
        <button className="btn primary" disabled={busy === 'rec'}>{L('Record leave', 'កត់ត្រាច្បាប់')}</button>
      </div></form>);
  const Mine = () => (
    <div className="card atb"><div className="atb-ph"><span>{L('My leave', 'ច្បាប់របស់ខ្ញុំ')}</span></div>
      {d.mine.length === 0 && <div className="atb-pr muted">{L('No leave yet. Plan ahead and ask early.', 'មិនទាន់មានច្បាប់ទេ។ សូមស្នើជាមុន។')}</div>}
      {d.mine.map((x) => (<div key={x.id} className="atb-pr col"><span className="atb-split"><b>{range(x.from, x.to)} <span className="muted small">· {x.days} {L(x.days === 1 ? 'day' : 'days', 'ថ្ងៃ')} · {typeName(x.type)}</span></b>{statusBadge(x)}</span>
        {x.reason && <span className="small muted">{x.reason}</span>}
        {x.status === 'rejected' && <span className="small">{L('Not approved by', 'មិនអនុម័តដោយ')} {x.decided_by}{x.note ? ` — ${x.note}` : ''}</span>}
        {x.status === 'approved' && x.decided_by && <span className="small muted">{L('Approved by', 'អនុម័តដោយ')} {x.decided_by}</span>}
        {(x.status === 'pending' || (x.status === 'approved' && x.from > today)) && <span><button type="button" className="btn small" disabled={busy === x.id} onClick={() => act(x.id, () => api.post(`/leave/${x.id}/cancel`, {}), L('Cancelled', 'បានលុប'))}>{L('Cancel request', 'លុបសំណើ')}</button></span>}
      </div>))}</div>);
  const Waiting = () => (
    <div className="card atb"><div className="atb-ph"><span>{L('Waiting for your decision', 'រង់ចាំការសម្រេចរបស់អ្នក')}</span><span className="badge">{d.team.pending.length}</span></div>
      {d.team.pending.length === 0 && <div className="atb-pr muted">{L('Nothing waiting.', 'គ្មានអ្វីរង់ចាំទេ។')}</div>}
      {d.team.pending.map((x) => (<div key={x.id} className="atb-pr col"><span className="atb-split"><b>{x.name}</b><span className="muted small">{x.shop}</span></span>
        <span>{range(x.from, x.to)} <span className="muted small">· {x.days} {L(x.days === 1 ? 'day' : 'days', 'ថ្ងៃ')} · {typeName(x.type)}</span></span>
        {x.reason && <span className="small muted">{x.reason}</span>}
        {x.clash.length > 0 && <span className="small lv-clash">{L('Also off then: ', 'ឈប់ដូចគ្នា៖ ')}{x.clash.join(', ')}</span>}
        <span className="lv-act"><button type="button" className="btn primary small" disabled={busy === x.id} onClick={() => act(x.id, () => api.post(`/leave/${x.id}/decide`, { ok: true }), L('Approved', 'បានអនុម័ត'))}>{L('Approve', 'អនុម័ត')}</button>
          <button type="button" className="btn small" disabled={busy === x.id} onClick={() => act(x.id, () => api.post(`/leave/${x.id}/decide`, { ok: false }), L('Not approved', 'មិនអនុម័ត'))}>{L('Reject', 'បដិសេធ')}</button></span>
      </div>))}</div>);
  const Plan = () => (
    <div className="card atb"><div className="atb-ph"><span><Ic k="leave" h={25} s={20} /> {L('Leave plan', 'ផែនការច្បាប់')}</span><span className="muted small">{L('approved, coming up', 'បានអនុម័ត ខាងមុខ')}</span></div>
      {d.team.plan.length === 0 && <div className="atb-pr muted">{L('No one is booked off.', 'គ្មានអ្នកឈប់ទេ។')}</div>}
      {d.team.plan.map((x) => (<div key={x.id} className="atb-pr"><span><b>{x.name}</b> <span className="muted small">· {x.shop}</span></span><span className="lv-when">{x.from <= today && x.to >= today && <span className="badge ok">{L('Off now', 'ឈប់ឥឡូវ')}</span>} {range(x.from, x.to)} <span className="muted small">· {x.days}{L('d', 'ថ្ងៃ')}</span></span></div>))}</div>);

  return (<div className="lv">{toast}{err && <div className="error small" style={{ marginBottom: 8 }}>{err}</div>}
    <div className="atb-grid">
      <div className="lv-col">{manager ? <><Waiting /><Plan /></> : <><Balance /><Ask /></>}</div>
      <div className="lv-col">{admin ? <Record /> : manager ? <><Record /><Balance /><Ask /><Mine /></> : <Mine />}</div>
    </div></div>);
}
