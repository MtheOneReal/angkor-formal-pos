import React, { useEffect, useState } from 'react';
import { api, qs } from '../api.js';
import { useApp, useT, useToast, Modal, Choice, BI, Ic } from '../ui.jsx';
import { todayISO, usd } from '../format.js';
import { ClockInFlow } from './AttendanceScan.jsx';
import PhoneDrop from './PhoneDrop.jsx';
import Coach from './Coach.jsx';
import Leave from './Leave.jsx';
import { Hero, Stats, Ranking, PotRing, hueOf } from './StyleKit.jsx';

const tillD = (iso) => { const d = new Date(`${iso}T00:00:00Z`); return d.toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' }); };
const hhmm = (mins) => `${(Math.floor(mins / 60) % 12) || 12}:${String(mins % 60).padStart(2, '0')} ${Math.floor(mins / 60) % 24 >= 12 ? 'PM' : 'AM'}`;
const clock = (ts) => (ts ? new Date(ts).toLocaleTimeString('en-US', { timeZone: 'Asia/Phnom_Penh', hour: 'numeric', minute: '2-digit', hour12: true }) : '—');

const RANKS = [
  ['late', 'Late the most', 'យឺតច្រើនជាងគេ', 'out'],
  ['early', 'Arrive early the most', 'មកមុនម៉ោងច្រើនជាងគេ', 'ok'],
  ['fines', 'Most money lost on late', 'ខាតលុយលើការយឺតច្រើនជាងគេ', 'out'],
  ['left_early', 'Leave early the most', 'ចេញមុនម៉ោងច្រើនជាងគេ', 'low'],
];
function Ranks({ period, L }) {
  const [d, setD] = useState(null);
  useEffect(() => { setD(null); api.get(`/attendance/ranks${qs({ period })}`).then(setD).catch(() => setD({})); }, [period]);
  if (!d) return <p className="muted small">…</p>;
  if (d.locked || !d.late) return null;
  const dd = (n) => `${n} ${L(n === 1 ? 'day' : 'days', 'ថ្ងៃ')}`;
  const rowsOf = (k) => d[k].map((p) => ({ id: p.id, name: p.name, sub: p.shop, right: k === 'fines' ? usd(p.cents) : `${dd(p.days)} · ${p.minutes} ${L('min', 'នាទី')}`, value: k === 'fines' ? p.cents : p.days }));
  const top = d.late[0]; const sum = (k, f) => d[k].reduce((a, p) => a + f(p), 0);
  return (
    <>
      {top && <Hero tag={L('Late the most', 'យឺតច្រើនជាងគេ')} big={top.days} unit={L(top.days === 1 ? 'day' : 'days', 'ថ្ងៃ')} name={top.name} sub={`${top.minutes} ${L('min late in total', 'នាទីយឺតសរុប')} · ${top.shop}`} hue={hueOf(top.name)} />}
      <Stats items={[
        { icon: 'attendance', hue: 265, label: L('Late days', 'ថ្ងៃយឺត'), value: sum('late', (p) => p.days) },
        { icon: 'hourglass', hue: 25, label: L('Late minutes', 'នាទីយឺត'), value: sum('late', (p) => p.minutes) },
        { icon: 'cash', hue: 150, label: L('Late fees', 'ថ្លៃយឺត'), value: usd(sum('fines', (p) => p.cents)) },
      ]} />
      {RANKS.map(([k, en, kmt]) => <Ranking key={k} title={L(en, kmt)} rows={rowsOf(k)} empty={L('Nobody yet.', 'មិនទាន់មាន។')} />)}
    </>
  );
}

function MonthPanel({ L }) {
  const [d, setD] = useState(null);
  useEffect(() => { api.get(`/attendance/ranks${qs({ period: 'month' })}`).then(setD).catch(() => setD({})); }, []);
  if (!d || d.locked || !d.late) return null;
  const top = (k) => (d[k] || []).slice(0, 3); const pot = (d.fines || []).reduce((a, p) => a + p.cents, 0);
  const blocks = [['late', L('Most late this month', 'យឺតច្រើនជាងគេខែនេះ'), L(`Pot ${usd(pot)}`, `ប្រាក់ ${usd(pot)}`)], ['left_early', L('Leave early most this month', 'ចេញមុនច្រើនជាងគេខែនេះ'), '']];
  return (<div className="card atb">
    <div className="atb-ph"><span>{L('This month', 'ខែនេះ')}</span></div>
    {blocks.map(([k, title, extra]) => (<div key={k} className="atb-pr col"><span className="atb-split"><b>{title}</b><span className="muted small">{extra}</span></span>
      {top(k).length === 0 ? <span className="muted small">{L('Nobody yet.', 'មិនទាន់មាន។')}</span> : top(k).map((p, i) => <span key={p.id} className="atb-split"><span>{i + 1} · {p.name}</span><span className="muted small">{p.days} {L(p.days === 1 ? 'day' : 'days', 'ថ្ងៃ')} · {p.minutes} {L('min', 'នាទី')}</span></span>)}</div>))}
  </div>);
}

function ExcuseSheet({ w, onClose, onSaved }) {
  const { lang } = useApp(); const L = (en, k) => (lang === 'km' ? k : en); const [why, setWhy] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const go = async (excused) => { if (excused && !why.trim()) { setErr(L('Please write the reason.', 'សូមសរសេរមូលហេតុ។')); return; } setBusy(true); setErr(''); try { await api.post(`/attendance/${w.rec}/excuse`, { excused, reason: why }); onSaved(); } catch (e) { setErr(e.message); setBusy(false); } };
  return (<Modal title={w.name} onClose={onClose}>
    <div className="mv-pop">
      <span className="ci-pastel"><Ic k={w.excused ? 'check' : 'warn'} h={w.excused ? 175 : 25} s={46} /></span>
      {w.late > 0 ? <p><b>{L(`Late ${w.late} min today`, `យឺត ${w.late} នាទីថ្ងៃនេះ`)}</b>{w.fee > 0 && !w.excused ? <span className="muted"> · {L('fine', 'ពិន័យ')} {usd(w.fee)}</span> : null}</p> : <p><b>{L('Not late today', 'មិនយឺតថ្ងៃនេះ')}</b></p>}
      {w.excused ? <><p className="muted">{L('Excused', 'បានលើកលែង')}{w.by ? ` · ${w.by}` : ''}{w.reason ? ` — ${w.reason}` : ''}</p>
        {w.can && <button type="button" className="btn" disabled={busy} onClick={() => go(false)}>{L('Remove excuse', 'ដកការលើកលែង')}</button>}</>
        : w.late > 0 && w.can ? <div style={{ display: 'grid', gap: 8, width: '100%' }}><input value={why} maxLength={200} autoFocus placeholder={L('Reason for the excuse', 'មូលហេតុនៃការលើកលែង')} onChange={(e) => setWhy(e.target.value)} />
          <button type="button" className="btn primary" disabled={busy || !why.trim()} onClick={() => go(true)}>{L('Excuse, no fine', 'លើកលែង មិនពិន័យ')}</button></div>
        : <p className="muted">{w.late > 0 ? L('You cannot excuse your own late arrival.', 'អ្នកមិនអាចលើកលែងការយឺតរបស់ខ្លួនឯងបានទេ។') : L('Nothing to excuse.', 'គ្មានអ្វីត្រូវលើកលែងទេ។')}</p>}
      {err && <div className="error small">{err}</div>}
    </div></Modal>);
}

function Board() {
  const me0 = useApp().me; const [leaveErr, setLeaveErr] = useState(''); const [ex, setEx] = useState(null); const canEx = me0.perms.includes('attendance.manage');
  const [b, setB] = useState(null); const tab = 'today'; const km = useApp().lang === 'km'; const L = (en, kmt) => (km ? kmt : en);
  useEffect(() => { api.get('/attendance/board').then(setB).catch(() => {}); const id = setInterval(() => api.get('/attendance/board').then(setB).catch(() => {}), 60000); return () => clearInterval(id); }, []);
  if (!b || b.locked || !b.shops) return null;
  const tag = (p) => (p.state === 'in' || p.state === 'left' ? (p.late ? <span className="badge late">{L(`Late ${p.late_minutes} min`, `យឺត ${p.late_minutes} នាទី`)}</span> : <span className="badge ontime">{L('On time', 'ទាន់ម៉ោង')}</span>) : null);
  // Each person's default hours (their own, or the shop's start time when none is set).
  const hs = (m) => hhmm(m).replace(':00 ', ' ');
  const sched = (p) => (p.state === 'off' ? '' : p.sched_end != null ? <><span className="sch-full">{hhmm(p.sched_start)} – {hhmm(p.sched_end)}</span><span className="sch-short">{hs(p.sched_start)} – {hs(p.sched_end)}</span></> : p.sched_start != null ? `${L('From', 'ចាប់ពី')} ${hhmm(p.sched_start)}` : '');
  const decide = async (p, ok) => { setLeaveErr(''); try { await api.post(`/attendance/${p.att_id}/leave-ok`, { ok }); setB(await api.get('/attendance/board')); } catch (e) { setLeaveErr(e.message); } };
  return (
    <div style={{ marginTop: 14 }}>
      {ex && <ExcuseSheet w={ex} onClose={() => setEx(null)} onSaved={async () => { setEx(null); setB(await api.get('/attendance/board')); }} />}
      {leaveErr && <div className="error">{leaveErr}</div>}
      {tab === 'today' && (() => {
        const all = b.shops.flatMap((sh) => sh.people); const n = (f) => all.filter(f).length;
        const sums = [['ok', L('Working', 'កំពុងធ្វើការ'), n((p) => p.state === 'in')], ['late', L('Late', 'យឺត'), n((p) => (p.state === 'in' || p.state === 'left') && p.late)], ['early', L('Left early', 'ចេញមុន'), n((p) => p.early_minutes > 0)], ['left', L('Left', 'បានចេញ'), n((p) => p.state === 'left')], ['idle', L('Not in yet', 'មិនទាន់ចូល'), n((p) => p.state === 'not_in')], ['off', L('Day off', 'ឈប់សម្រាក'), n((p) => p.state === 'off')]];
        const dur = (m) => (m < 60 ? `${m} ${L('min', 'នាទី')}` : `${Math.floor(m / 60)} ${L('h', 'ម៉ោង')}${m % 60 ? ` ${String(m % 60).padStart(2, '0')} ${L('min', 'នាទី')}` : ''}`);
        const mod = (ts) => { const d = new Date(ts + 7 * 3600000); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
        const nowMin = mod(Date.now());
        const required = (p) => (p.state !== 'off' && p.sched_end != null && p.sched_start != null && p.sched_end > p.sched_start ? p.sched_end - p.sched_start : null);
        const actual = (p) => (p.state === 'in' ? Math.max(0, Math.floor((Date.now() - p.in_ts) / 60000)) : p.state === 'left' && p.out_ts ? Math.max(0, Math.floor((p.out_ts - p.in_ts) / 60000)) : null);
        const over = (p) => p.state === 'not_in' && !p.on_leave && p.sched_end != null && nowMin >= p.sched_end;
        const waiting = (p) => (p.state === 'not_in' && !p.on_leave && p.sched_start != null && nowMin > p.sched_start && !over(p) ? nowMin - p.sched_start : 0);
        const arrive = (p) => { const e = p.sched_start != null ? p.sched_start - mod(p.in_ts) : 0; return e >= 5 ? e : 0; };
        const heads = [L('Staff', 'បុគ្គលិក'), L('Clock in', 'ចូល'), L('Clock out', 'ចេញ'), L('Penalty', 'ពិន័យ')];
        const pend = all.filter((p) => p.early_minutes > 0 && p.att_id && !p.leave_ok);
        const wait = all.filter((p) => waiting(p) > 0);
        const cov = b.shops.map((sh) => { const exp = sh.people.filter((p) => p.state !== 'off'); return { id: sh.id, name: sh.name, inn: exp.filter((p) => p.state === 'in').length, exp: exp.length }; });
        return (<div className="atb-grid">
        <div className="card atb atb-board">
          <div className="atb-sum">{sums.map(([k, label, c]) => <span key={k} className="atb-chip"><span className={`atb-dot ${k}`} /><b>{c}</b> {label}</span>)}</div>
          <div className="atb-head">{heads.map((h) => <span key={h}>{h}</span>)}</div>
          {b.shops.map((sh) => (
            <div key={sh.id}>
              <div className="atb-shop"><b>{sh.name}</b><span className="muted small">{L(`${sh.people.filter((p) => p.state === 'in' || p.state === 'left').length} of ${sh.people.length} in`, `ចូល ${sh.people.filter((p) => p.state === 'in' || p.state === 'left').length} / ${sh.people.length}`)}</span></div>
              {sh.people.map((p) => { const here = p.state === 'in' || p.state === 'left'; const rq = required(p); const ac = actual(p); const w = waiting(p); const ea = here ? arrive(p) : 0;
                return (<div key={p.id} className={`atb-row${here ? '' : ' away'}${p.on_leave ? ' onlv' : ''}`}>
                  <span className="atb-who">
                    <span className={`att-av ${here ? (p.late ? 'late' : 'ok') : 'idle'}`}>{(b.photos || {})[p.id] ? <img src={b.photos[p.id]} alt="" /> : Array.from(p.name || '?')[0].toUpperCase()}</span>
                    <span className={`atb-name${canEx && p.rec_id ? ' tap' : ''}`} {...(canEx && p.rec_id ? { role: 'button', tabIndex: 0, onClick: () => setEx({ rec: p.rec_id, name: p.name, late: p.late_minutes, fee: p.fee_cents, excused: p.excused && p.late_minutes > 0, reason: p.excuse_reason, by: p.excused_by, can: p.id !== me0.id || me0.role === 'owner' }), onKeyDown: (e) => { if (e.key === 'Enter') e.currentTarget.click(); } } : {})}><b>{p.name}</b>{sched(p) && <span className="muted small">{sched(p)}</span>}{p.half_leave === 'pm' && <span className="half-off"><b>{L('On leave this afternoon', 'ឈប់រសៀលនេះ')}</b><span>{L('Back tomorrow', 'មកវិញថ្ងៃស្អែក')}</span></span>}</span>
                  </span>
                  <span className="atb-c ci" data-l={L('Clock in', 'ចូល')}>
                    {here ? (p.late ? <span className="badge late">{L(`Late ${p.late_minutes} min`, `យឺត ${p.late_minutes} នាទី`)}</span> : ea ? <span className="badge early-in">{L(`Early ${ea} min`, `មុន ${ea} នាទី`)}</span> : <span className="badge ontime">{L('On time', 'ទាន់ម៉ោង')}</span>)
                      : w ? <span className="badge wait">{L(`Waiting · ${dur(w)}`, `រង់ចាំ · ${dur(w)}`)}</span> : over(p) ? <span className="badge late">{L('Absent', 'អវត្តមាន')}</span> : <span className={`badge${p.on_leave || p.half_leave || p.state === 'off' ? ' off-lv' : ''}`}>{p.on_leave ? (p.leave_to && p.leave_to > b.date ? <>{L('On leave', 'ឈប់ច្បាប់')} · {L('till', 'ដល់')} {tillD(p.leave_to)}</> : L('On leave today', 'ឈប់ច្បាប់ថ្ងៃនេះ')) : p.half_leave === 'am' ? L('On leave this morning', 'ឈប់ច្បាប់ព្រឹកនេះ') : p.state === 'off' ? L('Day off', 'ឈប់សម្រាក') : L('Not in yet', 'មិនទាន់ចូល')}</span>}
                    {here ? <span className="atb-t small">{clock(p.in_ts)}</span> : p.on_leave ? <span className="atb-t muted small leave-why">{[p.leave_why || (p.leave_type === 'sick' ? L('Sick leave', 'ច្បាប់ឈឺ') : ''), !(p.leave_to && p.leave_to > b.date) ? L('Back tomorrow', 'មកវិញថ្ងៃស្អែក') : ''].filter(Boolean).join(' · ')}</span> : p.half_leave === 'am' && p.state === 'not_in' ? <span className="atb-t muted small">{L('Back this afternoon', 'មកវិញរសៀលនេះ')}</span>: p.state === 'not_in' && p.sched_start != null ? <span className="atb-t muted small">{L('Due', 'ត្រូវចូល')} {hhmm(p.sched_start)}</span> : p.state === 'not_in' || p.state === 'off' ? null : <span className="atb-t muted">—</span>}
                  </span>
                  <span className="atb-c" data-l={L('Clock out', 'ចេញ')}>
                    {p.state === 'in' ? <span className="badge working" title={rq != null ? `${dur(ac)} ${L('of', 'ក្នុង')} ${dur(rq)}` : undefined}>{L('Working', 'កំពុងធ្វើការ')}{ac != null && <> · {dur(ac)}</>}</span> : p.state === 'left' ? (p.early_minutes > 0 ? <span className="badge lfe">{L('Left early', 'ចេញមុន')}{ac != null && <> · {dur(ac)}</>}</span> : <span className="badge">{L('Left', 'បានចេញ')}{ac != null && <> · {dur(ac)}</>}</span>) : null}
                    {p.out_ts ? <span className="atb-t small">{p.early_minutes > 0 ? <b className="early">{clock(p.out_ts)}</b> : clock(p.out_ts)}{p.early_minutes > 0 && <span className="muted small"> · {p.early_minutes} {L('min', 'នាទី')}</span>}</span> : p.state === 'in' ? (p.sched_end != null ? <span className="atb-t muted small">{L('Ends', 'ចប់ម៉ោង')} {hhmm(p.sched_end)}</span> : null) : <span className="atb-t muted">—</span>}
                  </span>
                  <span className={`atb-c pen${p.fee_cents > 0 ? '' : ' none'}`} data-l={L('Penalty', 'ពិន័យ')}>{p.fee_cents > 0 ? <><span className="badge late"><span className="fine-w">{L('Fined', 'ពិន័យ')} </span>{usd(p.fee_cents)}</span><span className="atb-t muted small">{L('Late fee', 'ប្រាក់ពិន័យយឺត')}</span></> : p.excused && p.late ? <><span className="badge ok">{L('Excused', 'លើកលែង')}</span><span className="atb-t muted small">{L('No fine', 'មិនពិន័យ')}</span></> : null}</span>
                  {p.early_minutes > 0 && p.att_id && <span className="att-leave">
                    <span className="att-why"><Ic k="warn" h={38} s={18} /><span><b>{L('Reason', 'មូលហេតុ')}:</b> {p.leave_reason || '—'}</span></span>
                    {p.leave_ok ? <span className="att-ok"><span className={`badge ${p.leave_ok === 'approved' ? 'ok' : 'out'}`}>{p.leave_ok === 'approved' ? L('Approved', 'អនុម័ត') : L('Rejected', 'បដិសេធ')}</span><span className="muted small">{L('by', 'ដោយ')} {p.leave_by_name}</span>{(p.id !== me0.id || me0.role === 'owner') && <button className="btn" onClick={() => decide(p, null)}>{L('Change', 'កែ')}</button>}</span>
                      : <span className="att-ok"><span className="badge wait">{L('Waiting for approval', 'រង់ចាំការអនុម័ត')}</span>{(p.id !== me0.id || me0.role === 'owner') && <><button className="btn primary" onClick={() => decide(p, true)}>{L('Approve', 'អនុម័ត')}</button><button className="btn" onClick={() => decide(p, false)}>{L('Reject', 'បដិសេធ')}</button></>}</span>}
                  </span>}
                </div>); })}
            </div>
          ))}
        </div>
        <div className="atb-side">
          <Coach />
          <div className="card atb">
            <div className="atb-ph"><span><Ic k="warn" h={38} s={18} />{L('Needs your attention', 'ត្រូវការការយកចិត្តទុកដាក់')}</span>{pend.length + wait.length > 0 && <span className="badge low">{pend.length + wait.length}</span>}</div>
            {pend.length + wait.length === 0 && <div className="atb-pr muted">{L('All clear right now.', 'គ្មានអ្វីត្រូវធ្វើទេ។')}</div>}
            {pend.map((p) => <div key={`a${p.id}`} className="atb-pr"><span><b>{p.name}</b> {L(`left ${p.early_minutes} min early`, `ចេញមុន ${p.early_minutes} នាទី`)}<span className="muted small atb-blk">{p.leave_reason || '—'}</span></span>{(p.id !== me0.id || me0.role === 'owner') && <span className="att-ok"><button className="btn primary" onClick={() => decide(p, true)}>{L('Approve', 'អនុម័ត')}</button><button className="btn" onClick={() => decide(p, false)}>{L('Reject', 'បដិសេធ')}</button></span>}</div>)}
            {wait.slice(0, 6).map((p) => <div key={`w${p.id}`} className="atb-pr"><span><b>{p.name}</b> {L(`not in, ${dur(waiting(p))} past start`, `មិនទាន់ចូល ${dur(waiting(p))} ហួសម៉ោង`)}<span className="muted small atb-blk">{b.shops.find((sh) => sh.people.includes(p))?.name} · {L('due', 'ត្រូវចូល')} {hhmm(p.sched_start)}</span></span></div>)}
            {wait.length > 6 && <div className="atb-pr muted small">{L(`+ ${wait.length - 6} more not in`, `មាន ${wait.length - 6} នាក់ទៀតមិនទាន់ចូល`)}</div>}
          </div>
          <div className="card atb">
            <div className="atb-ph"><span>{L('Shop coverage now', 'ការចូលធ្វើការតាមហាង')}</span></div>
            {cov.map((c) => <div key={c.id} className="atb-pr col"><span className="atb-split"><span>{c.name}</span><b>{c.inn} {L('of', 'ក្នុង')} {c.exp}</b></span><span className="atb-bar"><i className={c.exp && c.inn < c.exp / 2 ? 'warn' : ''} style={{ width: `${c.exp ? Math.round((c.inn / c.exp) * 100) : 0}%` }} /></span></div>)}
          </div>
        </div>
        </div>);
      })()}
    </div>
  );
}

// Staff: ask the manager for permission to arrive late (only before their work starts). Managers: decide on today's requests.
const toMin = (t) => { const m = /^(\d{1,2}):(\d{2})$/.exec(t || ''); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
function AskLate({ m, sid, onDone, L }) {
  const la = m.late_ask; const [open, setOpen] = useState(false); const [t, setT] = useState(''); const [why, setWhy] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const send = async () => { setBusy(true); setErr(''); try { await api.post('/attendance/late-ask', { store_id: sid, arrive: t, reason: why.trim() }); setOpen(false); onDone(); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  const mine = la.mine;
  return (<>
    {mine && <div className={`att-ask ${mine.status}`}><Ic k={mine.status === 'approved' ? 'check' : mine.status === 'rejected' ? 'warn' : 'attendance'} h={mine.status === 'approved' ? 140 : mine.status === 'rejected' ? 20 : 265} s={22} />
      <span className="small">{mine.status === 'pending' ? `${L('Waiting for your manager: arrive at', 'កំពុងរង់ចាំអ្នកគ្រប់គ្រង៖ មកដល់នៅម៉ោង')} ${hhmm(mine.arrive_minutes)}` : mine.status === 'approved' ? `${L('Approved: you can arrive at', 'បានអនុម័ត៖ អ្នកអាចមកដល់នៅម៉ោង')} ${hhmm(mine.arrive_minutes)}` : L('Not approved. Arriving after your start time counts as late.', 'មិនបានអនុម័ត។ ការមកក្រោយម៉ោងចូលធ្វើការនឹងរាប់ជាយឺត។')}</span></div>}
    {la.can_ask && <button type="button" className="btn att-btn" onClick={() => { setOpen(true); setT(''); setWhy(''); setErr(''); }}><Ic k="attendance" h={265} s={20} /> {L('Ask to be late', 'សុំមកយឺត')}</button>}
    {open && <Modal title={L('Ask to be late', 'សុំមកយឺត')} onClose={() => setOpen(false)}>
      <p className="muted small" style={{ margin: '0 0 8px' }}>{L('Your work starts at', 'ម៉ោងចូលធ្វើការរបស់អ្នកគឺ')} <b>{hhmm(la.start_minutes)}</b>. {L('If your manager does not approve, you will be counted late.', 'ប្រសិនបើអ្នកគ្រប់គ្រងមិនអនុម័ត អ្នកនឹងត្រូវរាប់ជាយឺត។')}</p>
      <label>{L('I will arrive at', 'ខ្ញុំនឹងមកដល់នៅម៉ោង')}</label><input type="time" value={t} onChange={(e) => setT(e.target.value)} style={{ width: 'auto' }} />
      <label>{L('Reason', 'មូលហេតុ')}</label><textarea rows={3} value={why} onChange={(e) => setWhy(e.target.value)} style={{ width: '100%' }} />
      {err && <div className="error">{err}</div>}
      <div className="row" style={{ gap: 8, marginTop: 10 }}><button className="btn primary" disabled={busy || toMin(t) == null || why.trim().length < 2} onClick={send}>{L('Send to manager', 'ផ្ញើទៅអ្នកគ្រប់គ្រង')}</button><button className="btn" onClick={() => setOpen(false)}>{L('Cancel', 'បោះបង់')}</button></div>
    </Modal>}
  </>);
}
function LateAsks() {
  const { lang } = useApp(); const L = (en, k) => (lang === 'km' ? k : en); const [d, setD] = useState(null); const [err, setErr] = useState('');
  const load = () => api.get('/attendance/late-asks').then(setD).catch(() => setD({ items: [] }));
  useEffect(() => { load(); }, []);
  const decide = async (x, approve) => { setErr(''); try { await api.post(`/attendance/late-ask/${x.id}/decide`, { approve }); load(); } catch (e) { setErr(e.message); } };
  const items = (d?.items || []).filter((x) => x.status === 'pending');
  if (!items.length) return null;
  return (<div className="card atb" style={{ marginBottom: 12 }}><div className="atb-ph"><span><Ic k="attendance" h={265} s={20} /> {L('Asking to be late today', 'សុំមកយឺតថ្ងៃនេះ')}</span><span className="badge low">{items.length}</span></div>
    {items.map((x) => <div key={x.id} className="atb-pr"><span><b>{x.user_name}</b> <span className="small muted">{x.store_name} · {L('arrive at', 'មកដល់ម៉ោង')} {hhmm(x.arrive_minutes)}</span><div className="small">{x.reason}</div></span>
      {!x.mine && <span className="row" style={{ gap: 6 }}><button className="btn primary" onClick={() => decide(x, true)}>{L('Approve', 'អនុម័ត')}</button><button className="btn" onClick={() => decide(x, false)}>{L('Reject', 'បដិសេធ')}</button></span>}</div>)}
    {err && <div className="error" style={{ margin: '0 18px 10px' }}>{err}</div>}</div>);
}

function Mine({ onIn }) {
  const { me, lang } = useApp(); const L = (en, k) => (lang === 'km' ? k : en); const admin = !!me.is_super && !me.preview; const sid = me.works_in || me.store_id; const [m, setM] = useState(null); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [scan, setScan] = useState(false); const [why, setWhy] = useState(null);
  const load = () => api.get(`/attendance/me${qs({ store_id: sid })}`).then(setM).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, [sid]);
  // Clocking out needs the phone's location too (no selfie), so nobody can clock out from home.
  const here = () => new Promise((res, rej) => {
    if (!navigator.geolocation) return rej(new Error(L('This phone cannot share its location.', 'ទូរស័ព្ទនេះមិនអាចចែករំលែកទីតាំងបានទេ។')));
    navigator.geolocation.getCurrentPosition((p) => res({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }),
      (e) => rej(new Error(e && e.code === 1 ? L('To clock out, allow Location for this website in your phone settings, then tap Clock out again.', 'ដើម្បីចេញពីការងារ សូមបើកការអនុញ្ញាតទីតាំងសម្រាប់គេហទំព័រនេះក្នុងការកំណត់ទូរស័ព្ទ រួចចុច ចេញពីការងារ ម្តងទៀត។') : L('Could not find your location. Turn on Location, then tap Clock out again.', 'រកមិនឃើញទីតាំងរបស់អ្នកទេ។ សូមបើកទីតាំង រួចចុច ចេញពីការងារ ម្តងទៀត។'))), { enableHighAccuracy: true, timeout: 20000, maximumAge: 10000 });
  });
  const act = async (what, reason) => { setBusy(true); setErr(''); try { const geo = what === 'clock-out' && !admin && m?.checks?.geo ? await here() : {}; setM(await api.post(`/attendance/${what}`, { store_id: sid, ...geo, ...(reason ? { reason } : {}) })); setWhy(null); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  useEffect(() => { if (m) onIn(!!m.record); }, [m]); // eslint-disable-line react-hooks/exhaustive-deps
  // After finishing time, if the app is open and the phone is away from the shop, clock out automatically (the server re-checks everything).
  useEffect(() => {
    if (admin || !m || !m.record || m.record.out_ts || m.my_end_minutes == null || !m.checks?.geo || !navigator.geolocation) return undefined;
    let stop = false; let ask = false;
    const mins = () => { const x = new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Phnom_Penh', hour: '2-digit', minute: '2-digit' }).split(':'); return Number(x[0]) * 60 + Number(x[1]); };
    const check = async () => {
      if (stop || ask || document.visibilityState !== 'visible' || mins() < m.my_end_minutes) return;
      try { const pr = navigator.permissions && (await navigator.permissions.query({ name: 'geolocation' })); if (pr && pr.state !== 'granted') return; } catch { /* ignore */ }
      ask = true;
      navigator.geolocation.getCurrentPosition(async (p) => { try { const r = await api.post('/attendance/away-out', { store_id: sid, lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }); if (r.out) load(); } catch { /* ignore */ } ask = false; }, () => { ask = false; }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
    };
    check(); const t = setInterval(check, 5 * 60000); document.addEventListener('visibilitychange', check);
    return () => { stop = true; clearInterval(t); document.removeEventListener('visibilitychange', check); };
  }, [m?.record?.out_ts, m?.my_end_minutes, m?.checks?.geo]); // eslint-disable-line react-hooks/exhaustive-deps
  const [seen, setSeen] = useState(() => { try { return localStorage.getItem('forgotSeen') || ''; } catch { return ''; } });
  if (!m) return null;
  const r = m.record; const lateB = (x) => x.late_minutes > 0 && <span className={`badge ${x.excused ? 'ok' : 'out'}`}>{x.excused ? L('late (excused)', 'យឺត (លើកលែង)') : `${L('late', 'យឺត')} ${x.late_minutes} ${L('min', 'នាទី')}`}</span>;
  return (
    <>
      {m.forgot && m.forgot.date !== seen && <div className="card att-forgot"><span className="ci-pastel"><Ic k="warn" h={40} s={36} /></span><div className="grow"><b>{L('You did not clock out yesterday', 'ម្សិលមិញអ្នកភ្លេចចេញពីការងារ')}</b><span className="muted small">{m.forgot.out_ts ? `${L('The app clocked you out at', 'កម្មវិធីបានចេញពីការងារឱ្យអ្នកនៅម៉ោង')} ${clock(m.forgot.out_ts)}។ ` : ''}{L('Please remember to press Clock out when you leave.', 'សូមចងចាំចុច ចេញពីការងារ ពេលអ្នកចេញ។')}</span></div><button type="button" className="btn small" onClick={() => { setSeen(m.forgot.date); try { localStorage.setItem('forgotSeen', m.forgot.date); } catch { /* ignore */ } }}>{L('Got it', 'យល់ហើយ')}</button></div>}
      <div className={`card att-clock att-hero ${!r ? 'idle' : r.out_ts ? 'done' : 'work'}`}>
        <span className="att-ico"><Ic k="attendance" h={!r ? 210 : r.out_ts ? 265 : 150} s={52} /></span>
        <div className="att-info">
          {!r && <><b className="att-t">{L('Not clocked in', 'មិនទាន់ចូលធ្វើការ')}</b><span className="muted">{m.my_end_minutes != null ? `${L('Your day ends at', 'ថ្ងៃធ្វើការរបស់អ្នកបញ្ចប់នៅម៉ោង')} ${hhmm(m.my_end_minutes)}` : L('Tap Clock in to start your day', 'ចុច ចូលធ្វើការ ដើម្បីចាប់ផ្តើមថ្ងៃរបស់អ្នក')}</span></>}
          {r && !r.out_ts && <><b className="att-t">{L('Working', 'កំពុងធ្វើការ')}</b><span className="muted">{L('Arrived at', 'មកដល់នៅម៉ោង')} <b>{clock(r.in_ts)}</b> {lateB(r)}</span></>}
          {r && r.out_ts && <><b className="att-t">{L('Done for today', 'រួចរាល់សម្រាប់ថ្ងៃនេះ')}</b><span className="muted">{L('Arrived', 'មកដល់')} <b>{clock(r.in_ts)}</b> {lateB(r)} · {L('Left', 'ចេញ')} <b>{clock(r.out_ts)}</b> {r.auto_out && <span className="small">({L('automatic', 'ស្វ័យប្រវត្តិ')})</span>} {r.left_early_minutes > 0 && <span className="badge low">{L('left', 'ចេញមុន')} {r.left_early_minutes} {L('min early', 'នាទី')}</span>}</span></>}
        </div>
        {!r && <button className="btn primary big att-btn" disabled={busy} onClick={() => (admin ? act('clock-in') : setScan(true))}><BI k="camera" h={150} /> {L('Clock in', 'ចូលធ្វើការ')}</button>}
        {r && !r.out_ts && <button className="btn primary big att-btn" disabled={busy} onClick={() => { if (admin) { act('clock-out'); return; } const nowMin = (() => { const x = new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Phnom_Penh', hour: '2-digit', minute: '2-digit' }).split(':'); return Number(x[0]) * 60 + Number(x[1]); })(); if (m.my_end_minutes != null && nowMin < m.my_end_minutes) setWhy(''); else act('clock-out'); }}>{L('Clock out', 'ចេញពីការងារ')}</button>}
        {r && r.out_ts && admin && <button className="btn big att-btn" disabled={busy} onClick={() => act('clock-in')}>{L('Clock in again', 'ចូលធ្វើការម្តងទៀត')}</button>}
        {!r && m.late_ask && <AskLate m={m} sid={sid} onDone={load} L={L} />}
        {admin && <p className="muted small" style={{ margin: '8px 0 0' }}>{L('Admin: no photo, location or time limits. Your clock-ins are never counted in the rankings.', 'អ្នកគ្រប់គ្រង៖ គ្មានដែនកំណត់រូបថត ទីតាំង ឬម៉ោងទេ។ ការចូលធ្វើការរបស់អ្នកមិនត្រូវបានរាប់ក្នុងចំណាត់ថ្នាក់ទេ។', )}</p>}
        {why !== null && <div style={{ marginTop: 10 }}>
          <p className="small" style={{ margin: '0 0 6px' }}><b>{L('Leaving before', 'ចេញមុនម៉ោង')} {hhmm(m.my_end_minutes)}។</b> {L('Why are you leaving early?', 'ហេតុអ្វីបានជាអ្នកចេញមុនម៉ោង?')}</p>
          <textarea rows={3} value={why} onChange={(e) => setWhy(e.target.value)} placeholder={L('Reason', 'មូលហេតុ')} style={{ width: '100%' }} />
          <div className="row" style={{ gap: 8, marginTop: 8 }}><button className="btn primary" disabled={busy || why.trim().length < 2} onClick={() => act('clock-out', why.trim())}>{L('Clock out', 'ចេញពីការងារ')}</button><button className="btn" onClick={() => setWhy(null)}>{L('Cancel', 'បោះបង់')}</button></div>
        </div>}
        {err && <div className="error">{err}</div>}
        {scan && <ClockInFlow storeId={sid} checks={m.checks} onClose={() => setScan(false)} onDone={() => { setScan(false); load(); }} />}
      </div>
      {r && <Board key={r.out_ts || 'in'} />}
    </>
  );
}

const mm = (n) => (n == null ? '' : hhmm(n));
function Team({ part }) {
  const { me, lang } = useApp(); const L2 = (en, k) => (lang === 'km' ? k : en); const [toast, show] = useToast(); const [exR, setExR] = useState(null);
  const [store, setStore] = useState(me.store_id); const [month, setMonth] = useState(todayISO().slice(0, 7));
  const [d, setD] = useState(null); const [staff, setStaff] = useState([]); const [err, setErr] = useState('');
  const [f, setF] = useState({ user_id: '', date: todayISO(), in_time: '09:00', out_time: '' }); const [photo, setPhoto] = useState(null);
  const all = store === 'all'; const today = todayISO();
  const load = () => api.get(`/attendance${qs({ store_id: store, month })}`).then((x) => { setD(x); }).catch((e) => setErr(e.message));
  const loadStaff = () => { if (store !== 'all') api.get(`/attendance/staff${qs({ store_id: store })}`).then((s) => { setStaff(s); setF((x) => ({ ...x, user_id: x.user_id || s[0]?.id || '' })); }).catch(() => {}); };
  useEffect(() => { load(); loadStaff(); }, [store, month]);
  const showPhoto = async (r) => { try { const x = await api.get(`/attendance/${r.id}/selfie`); setPhoto({ name: r.user_name, date: r.date, src: x.selfie }); } catch (e) { setErr(e.message); } };
  const run = async (fn) => { setErr(''); try { await fn(); load(); } catch (e) { setErr(e.message); } };
  return (
    <div>
      {exR && <ExcuseSheet w={exR} onClose={() => setExR(null)} onSaved={() => { setExR(null); load(); }} />}
      <div className="row wrap" style={{ margin: '12px 0' }}>
        <Choice value={store} onChange={(v) => setStore(v === 'all' ? 'all' : Number(v))} label={L2('Shop', 'ហាង')} options={[...(me.perms.includes('dashboard.all_stores') ? [{ value: 'all', label: L2('All shops', 'ហាងទាំងអស់') }] : []), ...me.stores.filter((s) => s.kind !== 'warehouse').map((s) => ({ value: s.id, label: s.name }))]} />
        <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} style={{ width: 'auto' }} />
      </div>
      {err && <div className="error">{err}</div>}
      {d && <>
        {part === 'report' && <>
        {!all && <div className="card atb" style={{ marginBottom: 12 }}><div className="atb-ph"><span><Ic k="attendance" h={30} s={20} /> {L2('Today', 'ថ្ងៃនេះ')}</span></div>
          <div className="col">{staff.map((st) => { const r = d.rows.find((x) => x.user_id === st.id && x.date === today); const pp = new Date(Date.now() + 7 * 3600000); const started = pp.getUTCHours() * 60 + pp.getUTCMinutes() > (st.start_min ?? d.work_start_minutes); const off = st.day_off != null && st.day_off === pp.getUTCDay();
            return (<div key={st.id} className="atb-pr"><span><b>{st.name}</b> <span className="small muted">{hhmm(st.start_min ?? d.work_start_minutes)}{st.end_min != null ? `–${hhmm(st.end_min)}` : ''}</span></span>
              <span className="row" style={{ gap: 8 }}>{(st.phones?.length || st.phone) && !r && <PhoneDrop phones={st.phones?.length ? st.phones : [st.phone]} callLabel={<><Ic k="phone" h={150} s={18} />{L2('Call', 'ទូរស័ព្ទ')}</>} />}{r ? <><span>{clock(r.in_ts)}</span>{r.late_minutes > 0 ? <span className={`badge ${r.excused ? 'ok' : 'out'}`}>{r.excused ? L2('late (excused)', 'យឺត (លើកលែង)') : `${L2('late', 'យឺត')} ${r.late_minutes} ${L2('min', 'នាទី')}`}</span> : <span className="badge ok">{L2('on time', 'ទាន់ម៉ោង')}</span>}{r.dist_m != null && <span className="small muted">{r.dist_m} m</span>}{r.has_selfie && <button className="btn" onClick={() => showPhoto(r)}><Ic k="camera" h={200} s={18} /></button>}</>
                : off ? <span className="badge ok">{L2('Day off', 'ថ្ងៃឈប់សម្រាក')}</span> : <span className={`badge ${started ? 'out' : 'low'}`}>{started ? L2('Not in yet', 'មិនទាន់មក') : L2('Not in yet (shift not started)', 'មិនទាន់មក (មិនទាន់ដល់ម៉ោង)')}</span>}</span></div>); })}
            {!staff.length && <p className="muted">{L2('No staff are set up for this shop yet.', 'មិនទាន់មានបុគ្គលិកក្នុងហាងនេះទេ។')}</p>}</div></div>}
        {(() => { const dy = (n) => `${n} ${L2(n === 1 ? 'day' : 'days', 'ថ្ងៃ')}`;
          const late = d.summary.filter((x) => x.late_days > 0); const ld = late.reduce((a, x) => a + x.late_days, 0);
          const early = d.summary.filter((x) => x.early_days > 0).sort((p, q) => q.early_days - p.early_days || q.early_minutes - p.early_minutes);
          return (<div className="lb-split">
            {late.length ? <PotRing title={L2('Late ranking', 'ចំណាត់ថ្នាក់មកយឺត')} usd={usd} slices={late.map((x) => ({ name: x.user_name, shop: `${x.shop || ''} · ${dy(x.late_days)}`, cents: x.fee_cents, w: x.late_days }))} weights centerTop={L2('In the pot', 'ក្នុងកាប៉ូត')} centerSub={`${month} · ${ld} ${L2(ld === 1 ? 'late day' : 'late days', 'ថ្ងៃយឺត')}`} />
              : <div className="card atb" style={{ marginBottom: 12 }}><div className="atb-ph"><span>{L2('Late ranking', 'ចំណាត់ថ្នាក់មកយឺត')}</span></div><div className="atb-pr muted">{L2('Nobody was late this month.', 'ខែនេះគ្មានអ្នកមកយឺតទេ។')}</div></div>}
            <Ranking title={L2('Leave early ranking', 'ចំណាត់ថ្នាក់ចេញមុនម៉ោង')} empty={L2('Nobody left early this month.', 'ខែនេះគ្មានអ្នកចេញមុនម៉ោងទេ។')} rows={early.map((x) => ({ id: x.user_id, name: x.user_name, sub: x.shop, right: `${dy(x.early_days)} · ${x.early_minutes} ${L2('min', 'នាទី')}`, value: x.early_days }))} />
          </div>); })()}
        <div className="card atb"><div className="atb-ph"><span><Ic k="report" h={265} s={20} /> {L2('Summary', 'សង្ខេប')}</span><span className="muted small">{`${L2('shop time', 'ម៉ោងហាង')} ${hhmm(d.work_start_minutes)} · ${L2('own time if set · most late first', 'ម៉ោងផ្ទាល់ខ្លួនបើមាន · យឺតជាងគេមុន')}`}</span></div><div style={{ overflow: 'auto', padding: '4px 18px 12px' }}>
          <table><thead><tr><th>{L2('Name', 'ឈ្មោះ')}</th><th className="right">{L2('Days present', 'ថ្ងៃមកធ្វើការ')}</th><th className="right">{L2('Late days', 'ថ្ងៃយឺត')}</th><th className="right">{L2('Late minutes', 'នាទីយឺត')}</th><th className="right">{L2('Late fee', 'ប្រាក់ពិន័យ')}</th><th className="right">{L2('Left early', 'ចេញមុន')}</th></tr></thead>
            <tbody>{d.summary.map((s) => <tr key={s.user_id}><td>{s.user_name}</td><td className="right">{s.days}</td><td className="right">{s.late_days}</td><td className="right">{s.late_minutes || '—'}</td><td className="right num">{s.fee_cents ? usd(s.fee_cents) : '—'}</td><td className="right">{s.early_days ? `${s.early_days} ${L2('d', 'ថ្ងៃ')} · ${s.early_minutes} ${L2('min', 'នាទី')}` : '—'}</td></tr>)}{!d.summary.length && <tr><td colSpan="6" className="muted">{L2('No records yet.', 'មិនទាន់មានកំណត់ត្រាទេ។')}</td></tr>}</tbody></table></div></div>
        <div style={{ marginTop: 12 }}><MonthPanel L={L2} /></div></>}
        {part === 'records' && <>
        {!all && <div className="card atb"><div className="atb-ph"><span><Ic k="plus" h={150} s={20} /> {L2('Add or correct a record', 'បន្ថែម ឬកែកំណត់ត្រា')}</span></div><div style={{ padding: '14px 18px' }}>
          <div className="row wrap">
            <Choice value={f.user_id} onChange={(v) => setF({ ...f, user_id: String(v) })} label={L2('Staff', 'បុគ្គលិក')} options={staff.map((s) => ({ value: s.id, label: s.name }))} />
            <input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} style={{ width: 'auto' }} />
            <label className="small muted">{L2('Arrived', 'មកដល់')}</label><input type="time" value={f.in_time} onChange={(e) => setF({ ...f, in_time: e.target.value })} style={{ width: 'auto' }} />
            <label className="small muted">{L2('Left', 'ចេញ')}</label><input type="time" value={f.out_time} onChange={(e) => setF({ ...f, out_time: e.target.value })} style={{ width: 'auto' }} />
            <button className="btn primary" onClick={() => run(async () => { await api.post('/attendance/manual', { ...f, store_id: store }); show(L2('Saved', 'បានរក្សាទុក')); })}>{L2('Save', 'រក្សាទុក')}</button>
          </div><p className="muted small">{L2('Use this when someone forgot to clock in. It is marked “manual” and written to the activity log. You cannot edit your own record.', 'ប្រើនេះពេលមានអ្នកភ្លេចចូលធ្វើការ។ វានឹងត្រូវកត់ថា “ដោយដៃ” ហើយកត់ទុកក្នុងកំណត់ហេតុសកម្មភាព។ អ្នកមិនអាចកែកំណត់ត្រារបស់ខ្លួនឯងបានទេ។')}</p></div></div>}
        <div className="card atb" style={{ marginTop: 12 }}><div className="atb-ph"><span><Ic k="history" h={200} s={20} /> {L2('Records', 'កំណត់ត្រា')}</span></div><div style={{ overflow: 'auto', padding: '4px 18px 12px' }}><table><thead><tr><th>{L2('Date', 'កាលបរិច្ឆេទ')}</th><th>{L2('Name', 'ឈ្មោះ')}</th>{all && <th>{L2('Shop', 'ហាង')}</th>}<th>{L2('In', 'ចូល')}</th><th>{L2('Out', 'ចេញ')}</th><th>{L2('Late', 'យឺត')}</th><th></th></tr></thead>
          <tbody>{d.rows.map((r) => <tr key={r.id}><td>{r.date}</td><td>{r.user_name}{r.manual && <span className="badge low" style={{ marginLeft: 6 }}>{L2('manual', 'ដោយដៃ')}</span>}</td>{all && <td>{r.store_name}</td>}<td>{clock(r.in_ts)}{r.has_selfie && <button className="btn" style={{ marginLeft: 6 }} onClick={() => showPhoto(r)}><Ic k="camera" h={200} s={18} /></button>}</td><td>{clock(r.out_ts)}{r.left_early_minutes > 0 && <span className="badge low" style={{ marginLeft: 6 }}>{L2('early', 'មុន')} {r.left_early_minutes}{L2('m', 'ន')}</span>}{r.leave_reason && <div className="muted small">{r.leave_reason}</div>}{r.left_early_minutes > 0 && <div className="small">{r.leave_ok ? <span className={`badge ${r.leave_ok === 'approved' ? 'ok' : 'out'}`}>{r.leave_ok === 'approved' ? L2('Approved', 'បានអនុម័ត') : L2('Rejected', 'បានបដិសេធ')} {L2('by', 'ដោយ')} {r.leave_by_name}</span> : <><span className="badge low">{L2('Waiting', 'កំពុងរង់ចាំ')}</span> <button className="btn" onClick={() => run(() => api.post(`/attendance/${r.id}/leave-ok`, { ok: true }))}>{L2('Approve', 'អនុម័ត')}</button> <button className="btn" onClick={() => run(() => api.post(`/attendance/${r.id}/leave-ok`, { ok: false }))}>{L2('Reject', 'បដិសេធ')}</button></>}</div>}</td>
            <td>{r.late_minutes > 0 ? <span className={`badge ${r.excused ? 'ok' : 'out'}`}>{r.excused ? `${r.late_minutes} ${L2('min', 'នាទី')} (${L2('excused', 'លើកលែង')})` : `${r.late_minutes} ${L2('min', 'នាទី')}`}</span> : '—'}</td>
            <td className="row">{r.late_minutes > 0 && <button className="btn" onClick={() => setExR({ rec: r.id, name: r.user_name, late: r.late_minutes, fee: 0, excused: r.excused, reason: r.excuse_reason, by: '', can: r.user_id !== me.id || me.role === 'owner' })}>{r.excused ? L2('Un-excuse', 'ដកការលើកលែង') : L2('Excuse', 'លើកលែង')}</button>}
              <button className="btn" onClick={() => window.confirm(L2('Delete this record?', 'លុបកំណត់ត្រានេះ?')) && run(() => api.post(`/attendance/${r.id}/delete`))}>{L2('Delete', 'លុប')}</button></td></tr>)}</tbody></table></div></div>
      </>}
      </>}
      {photo && <Modal title={`${photo.name} · ${photo.date}`} onClose={() => setPhoto(null)}><img src={photo.src} alt={photo.name} style={{ width: '100%', borderRadius: 12 }} /></Modal>}
      {toast}
    </div>
  );
}

function Reports({ manager }) {
  const lg = useApp().lang; const L = (en, km) => (lg === 'km' ? km : en);
  const [per, setPer] = useState(() => { try { return localStorage.getItem('attRep') || 'month'; } catch { return 'month'; } });
  const pick = (v) => { setPer(v); try { localStorage.setItem('attRep', v); } catch { /* ignore */ } };
  const chips = [['week', L('This week', 'សប្តាហ៍នេះ')], ['month', L('This month', 'ខែនេះ')], ['year', L('This year', 'ឆ្នាំនេះ')], ...(manager ? [['shop', L('By shop', 'តាមហាង')]] : [])];
  const cur = chips.some((c) => c[0] === per) ? per : 'month';
  return (<div>
    <div className="row" style={{ gap: 6, marginBottom: 10, flexWrap: 'wrap' }}>{chips.map(([k, label]) => <button key={k} type="button" className={`chip${cur === k ? ' on' : ''}`} onClick={() => pick(k)}>{label}</button>)}</div>
    {cur === 'shop' ? <Team part="report" /> : <Ranks period={cur} L={L} />}
  </div>);
}


function MovePopup({ go }) {
  const { lang, me } = useApp(); const L = (en, k) => (lang === 'km' ? k : en); const [u, setU] = useState(null);
  const today = todayISO();
  useEffect(() => { if (me.is_super) return; api.get('/leave').then((x) => {
    let seen = ''; try { seen = localStorage.getItem('moveSeen') || ''; } catch { /* ignore */ }
    const a = (x.plan_alert || []).find((p) => seen !== `plan${p.date}:${today}`);
    if (a) { setU({ kind: 'plan', key: `plan${a.date}:${today}`, date: a.date, when: a.when }); return; }
    const k = (x.unused || [])[0]; if (k && seen !== `${k.id}:${today}`) setU({ kind: 'unused', key: `${k.id}:${today}`, ...k });
  }).catch(() => {}); }, []);
  if (!u) return null;
  const dm = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString(lang === 'km' ? 'km-KH' : 'en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const later = () => { try { localStorage.setItem('moveSeen', u.key); } catch { /* ignore */ } setU(null); };
  if (u.kind === 'plan') {
    const d = dm(u.date);
    const head = u.when === 'tomorrow' ? L(`Your planned leave is tomorrow (${d}).`, `ថ្ងៃឈប់ដែលអ្នកគ្រោងគឺថ្ងៃស្អែក (${d})។`) : u.when === 'today' ? L(`Your planned leave is today (${d}).`, `ថ្ងៃឈប់ដែលអ្នកគ្រោងគឺថ្ងៃនេះ (${d})។`) : L(`Your planned leave on ${d} has passed.`, `ថ្ងៃឈប់ដែលអ្នកគ្រោងនៅ ${d} បានកន្លងផុតទៅហើយ។`);
    const ask = () => { try { localStorage.setItem('leavePrefill', JSON.stringify({ date: u.date })); } catch { /* ignore */ } later(); go('leave'); };
    const mv = () => { try { localStorage.setItem('planMove', JSON.stringify({ from: u.date })); } catch { /* ignore */ } later(); go('leave'); };
    return (<Modal title={L('Your planned leave', 'ថ្ងៃឈប់ដែលអ្នកគ្រោង')} onClose={later}>
      <div className="mv-pop"><span className="ci-pastel"><Ic k="leave" h={25} s={46} /></span>
        <p><b>{head}</b></p>
        <p className="muted">{L('You have not asked for this leave yet. Please ask for leave, or move the date.', 'អ្នកមិនទាន់បានសុំច្បាប់នេះទេ។ សូមសុំច្បាប់ ឬប្តូរថ្ងៃ។')}</p>
        <div className="row" style={{ gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}><button type="button" className="btn primary" onClick={ask}>{L('Ask for leave', 'សុំច្បាប់')}</button><button type="button" className="btn" onClick={mv}>{L('Move the date', 'ប្តូរថ្ងៃ')}</button><button type="button" className="btn" onClick={later}>{L('Later', 'ពេលក្រោយ')}</button></div></div></Modal>);
  }
  const days = u.worked.map(dm).join(', ');
  const move = () => { try { localStorage.setItem('leaveMove', JSON.stringify({ id: u.can_move ? u.id : null })); } catch { /* ignore */ } later(); go('leave'); };
  return (<Modal title={L('Move your leave date', 'ប្តូរថ្ងៃឈប់ច្បាប់របស់អ្នក')} onClose={later}>
    <div className="mv-pop"><span className="ci-pastel"><Ic k="leave" h={25} s={46} /></span>
      <p><b>{L(`You planned leave on ${days}, but you came to work.`, `អ្នកបានគ្រោងឈប់ថ្ងៃ ${days} ប៉ុន្តែអ្នកបានមកធ្វើការ។`)}</b></p>
      <p className="muted">{L('Please move your leave to another date so the plan stays correct.', 'សូមប្តូរថ្ងៃឈប់ទៅថ្ងៃផ្សេង ដើម្បីឱ្យផែនការត្រឹមត្រូវ។')}</p>
      <div className="row" style={{ gap: 8, justifyContent: 'center' }}><button type="button" className="btn primary" onClick={move}>{L('Move the date', 'ប្តូរថ្ងៃ')}</button><button type="button" className="btn" onClick={later}>{L('Later', 'ពេលក្រោយ')}</button></div></div></Modal>);
}

function Rules() {
  const { lang } = useApp(); const L = (en, k) => (lang === 'km' ? k : en); const [m, setM] = useState(null);
  useEffect(() => { api.get('/attendance/mine').then(setM).catch(() => {}); }, []);
  const fee = m && m.late_fee_cents != null ? usd(m.late_fee_cents) : '';
  const g = m && m.late_grace_minutes > 0 ? m.late_grace_minutes : 0;
  const rows = [
    ['pin', 8, L('Clock in at the shop', 'ចុចចូលការងារនៅហាង'), L('Press Clock in when you arrive. Your phone must be at the shop.', 'ចុច ចូលការងារ ពេលអ្នកមកដល់។ ទូរស័ព្ទរបស់អ្នកត្រូវនៅក្នុងហាង។')],
    ['attendance', 30, L('On time means before your start time', 'ទាន់ម៉ោង គឺមុនម៉ោងចូលការងារ'), g ? L(`You have ${g} minutes of grace. After that you are late.`, `អ្នកមានពេលអនុគ្រោះ ${g} នាទី។ បន្ទាប់ពីនោះគឺយឺត។`) : L('Clocking in after your start time counts as late.', 'ចូលការងារក្រោយម៉ោងចូល ត្រូវរាប់ថាយឺត។')],
    ['warn', 8, L(`Late fee ${fee}`.trim(), `ប្រាក់ពិន័យយឺត ${fee}`.trim()), L('Each late day has a fee, paid daily. Not asking, or not being approved, counts as late.', 'រាល់ថ្ងៃយឺតមានប្រាក់ពិន័យ បង់ជារៀងរាល់ថ្ងៃ។ មិនបានសុំ ឬមិនត្រូវបានអនុម័ត ត្រូវរាប់ថាយឺត។')],
    ['send', 45, L('Need to be late? Ask before you start', 'ត្រូវការមកយឺត? សុំមុនម៉ោងចូល'), L('Press Ask to be late on the Today tab before your working hours start. After that the button is gone. If your manager approves, you are judged from the time agreed.', 'ចុច សុំមកយឺត នៅផ្ទាំង ថ្ងៃនេះ មុនម៉ោងចូលការងារ។ បន្ទាប់ពីនោះប៉ូតុងនឹងបាត់។ បើអ្នកគ្រប់គ្រងអនុម័ត នឹងរាប់ពីម៉ោងដែលបានយល់ព្រម។')],
    ['leave', 210, L('Day off? Ask in Leave', 'ឈប់សម្រាក? សុំនៅផ្ទាំង ច្បាប់'), L('Ask your manager in the Leave tab before the day. Sick leave is not counted.', 'សុំអ្នកគ្រប់គ្រងនៅផ្ទាំង ច្បាប់ មុនថ្ងៃនោះ។ ច្បាប់ឈឺមិនរាប់ទេ។')],
    ['history', 200, L('Clock out when you finish', 'ចុចចេញពេលចប់ការងារ'), L('Press Clock out at your finishing time. If you forget and leave the shop, the app clocks you out and reminds you the next morning.', 'ចុច ចេញពីការងារ ពេលចប់ម៉ោង។ បើភ្លេច ហើយចាកចេញពីហាង កម្មវិធីនឹងចេញឱ្យ ហើយរំលឹកអ្នកនៅព្រឹកស្អែក។')],
  ];
  return (<div className="card rl"><div className="atb-ph"><span><Ic k="checklist" h={140} s={20} /> {L('Rules', 'គោលការណ៍')}</span></div>
    <ol className="rl-list">{rows.map(([ic, h, t, d], i) => <li key={i}><span className="rl-ic"><Ic k={ic} h={h} s={38} /></span><div><b>{t}</b><span className="muted small">{d}</span></div></li>)}</ol></div>);
}
export default function Attendance() {
  const { me } = useApp(); const t = useT(); const [clockedIn, setClockedIn] = useState(null); const [moreOpen, setMoreOpen] = useState(false); const admin = !!me.is_super && !me.preview;
  // Everyone except the admin (you) must clock in first: until then they see only Clock in (and Leave).
  const locked = clockedIn === false && !admin; const manager = me.perms.includes('attendance.manage'); const team = manager && !locked;
  const lg = useApp().lang; const L = (en, km) => (lg === 'km' ? km : en);
  const tabs = [['today', L('Today', 'ថ្ងៃនេះ'), 'attendance', 30], ['leave', L('Leave', 'ច្បាប់'), 'leave', 210], ...(locked ? [] : [['reports', L('Reports', 'របាយការណ៍'), 'report', 265]]), ...(team ? [['records', L('Records', 'កំណត់ត្រា'), 'history', 200]] : []), ['rules', L('Rules', 'គោលការណ៍'), 'checklist', 140]];
  const [page, setPage] = useState(() => { try { const v = localStorage.getItem('attPage'); return v === 'leave' || v === 'reports' || v === 'records' || v === 'rules' ? v : 'today'; } catch { return 'today'; } });
  const go = (v) => { setPage(v); try { localStorage.setItem('attPage', v); } catch { /* ignore */ } };
  const eff = tabs.some((x) => x[0] === page) ? page : 'today';
  return (<div><h1>{t('attendance')}</h1>
    <div className="row att-tabs" style={{ gap: 8, margin: '10px 0 4px' }}>{tabs.slice(0, 3).map(([k, label, ic, h]) => <button key={k} type="button" className={`chip${eff === k ? ' on' : ''}`} onClick={() => go(k)}><Ic k={ic} h={h} s={16} /> {label}</button>)}
      {tabs.length > 3 && <div className="att-more"><button type="button" className={`chip${tabs.slice(3).some((x) => x[0] === eff) ? ' on' : ''}`} aria-haspopup="menu" aria-expanded={moreOpen} onClick={() => setMoreOpen(!moreOpen)}><Ic k="dots" h={30} s={16} /> {L('More', 'ផ្សេងៗ')}</button>
        {moreOpen && <><div className="att-more-bg" onClick={() => setMoreOpen(false)} /><div className="att-more-menu" role="menu">{tabs.slice(3).map(([k, label, ic, h]) => <button key={k} type="button" role="menuitem" className={eff === k ? 'on' : ''} onClick={() => { go(k); setMoreOpen(false); }}><Ic k={ic} h={h} s={30} />{label}</button>)}</div></>}</div>}</div>
    <MovePopup go={go} />
    {manager && <div style={{ marginTop: 12 }}><LateAsks /></div>}
    <div className="att" style={{ marginTop: 12 }}>
      <div hidden={eff !== 'today'}><Mine onIn={setClockedIn} />{!admin && clockedIn === false && <Coach />}</div>
      {eff === 'leave' && <Leave />}
      {eff === 'rules' && <Rules />}
      {eff === 'reports' && <Reports manager={team} />}
      {eff === 'records' && team && <Team part="records" />}
    </div></div>);
}
