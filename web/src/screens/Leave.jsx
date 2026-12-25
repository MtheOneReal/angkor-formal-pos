import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useApp, useToast, Choice, Ic, Modal, shortDate } from '../ui.jsx';

// Leave: a balance ring, one calendar sheet to ask (or record) leave, a clear list of my leave,
// and for managers a queue with clashes plus a two-week "who is off" chart.
const TYPES = [['annual', 'Annual', 'ប្រចាំឆ្នាំ', 'sun', 45], ['sick', 'Sick', 'ឈឺ', 'plus', 350], ['other', 'Other', 'ផ្សេងៗ', 'flag', 260]];
const range = (a, b) => (a === b ? shortDate(a) : `${shortDate(a)} – ${shortDate(b)}`);
const T = (s) => Date.parse(`${s}T00:00:00Z`);
const iso = (t) => new Date(t).toISOString().slice(0, 10);
const addD = (s, n) => iso(T(s) + n * 864e5);
const dowOf = (s) => new Date(T(s)).getUTCDay();
const countDays = (a, b, off) => { let n = 0; for (let t = T(a); t <= T(b); t += 864e5) if (!(Number.isInteger(off) && new Date(t).getUTCDay() === off)) n++; return n; };
const fmt = (n) => (Number.isInteger(n) ? n : Number(Number(n).toFixed(1)));
const dayWord = (n, L) => (n === 0.5 ? L('½ day', 'កន្លះថ្ងៃ') : `${fmt(n)} ${L(n === 1 ? 'day' : 'days', 'ថ្ងៃ')}`);
const halfTag = (h, L) => (h === 'am' ? L('Morning', 'ព្រឹក') : h === 'pm' ? L('Afternoon', 'ល្ងាច') : '');
const hueOf = (name) => { let h = 0; for (const c of String(name)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTHS_KM = ['មករា', 'កុម្ភៈ', 'មីនា', 'មេសា', 'ឧសភា', 'មិថុនា', 'កក្កដា', 'សីហា', 'កញ្ញា', 'តុលា', 'វិច្ឆិកា', 'ធ្នូ'];
const Chev = ({ left }) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{left ? <path d="M15 5l-7 7 7 7" /> : <path d="M9 5l7 7-7 7" />}</svg>;
const Av = ({ name }) => <span className="lv2-av" style={{ '--h': hueOf(name) }} aria-hidden="true">{String(name).trim().charAt(0).toUpperCase()}</span>;

function Ring({ allowance, used, pending, L }) {
  const R = 54; const C = 2 * Math.PI * R; const a = Math.max(1, allowance);
  const u = Math.min(1, used / a); const p = Math.min(1 - u, pending / a); const left = Math.max(0, allowance - used - pending);
  return (
    <div className="lv2-ring">
      <svg viewBox="0 0 140 140" width="140" height="140" role="img" aria-label={`${fmt(left)} / ${allowance}`}>
        <circle cx="70" cy="70" r={R} className="trk" />
        {u > 0 && <circle cx="70" cy="70" r={R} className="use" strokeDasharray={`${u * C} ${C}`} transform="rotate(-90 70 70)" />}
        {p > 0 && <circle cx="70" cy="70" r={R} className="pen" strokeDasharray={`${p * C} ${C}`} strokeDashoffset={-u * C} transform="rotate(-90 70 70)" />}
      </svg>
      <div className="mid"><b>{fmt(left)}</b><span>{L('days left', 'ថ្ងៃនៅសល់')}</span></div>
    </div>);
}

function Sheet({ d, me, admin, L, km, moveFrom, prefill, onClose, onDone }) {
  const people = d.team?.people || [];
  const [who, setWho] = useState(admin ? '' : 'me');
  const [type, setType] = useState('annual');
  const [from, setFrom] = useState(prefill?.date || ''); const [to, setTo] = useState('');
  const [half, setHalf] = useState(''); const [note, setNote] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const today = d.today; const [ym, setYm] = useState(today.slice(0, 7));
  const other = who && who !== 'me'; const person = other ? people.find((x) => x.id === who) : null;
  const off = other ? person?.day_off ?? null : d.day_off ?? null;
  const name = other ? person?.name : me.name;
  const booked = (other ? [...(d.team?.plan || []), ...(d.team?.pending || [])].filter((x) => x.name === name) : d.mine.filter((x) => ['pending', 'approved'].includes(x.status))).filter((x) => x.to >= today);
  const isBooked = (s) => booked.some((x) => x.from <= s && x.to >= s);
  const clash = from && booked.some((x) => x.from <= (to || from) && x.to >= from);
  const single = !!from && (!to || to === from); const halfOn = single ? half : '';
  const full = from ? countDays(from, to || from, off) : 0; const n = halfOn ? (full >= 1 ? 0.5 : 0) : full;
  const left = Math.max(0, d.allowance - d.used - d.pending_days);

  const [y, m] = ym.split('-').map(Number); const first = `${ym}-01`; const lead = dowOf(first); const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells = [...Array(lead).fill(null), ...Array.from({ length: dim }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`)];
  const shift = (k) => { const t = new Date(Date.UTC(y, m - 1 + k, 1)); setYm(`${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}`); };
  const pick = (s) => { setErr(''); if (!from || to) { setFrom(s); setTo(''); } else if (s < from) { setFrom(s); } else { setTo(s); } };
  const hi = to || from;
  const WD = km ? ['អា', 'ច', 'អ', 'ព', 'ព្រ', 'សុ', 'ស'] : ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

  const send = async () => {
    if (!who) { setErr(L('Choose the person.', 'ជ្រើសបុគ្គលិក។')); return; }
    if (!from) { setErr(L('Tap the first day.', 'ចុចថ្ងៃដំបូង។')); return; }
    if (type === 'other' && note.trim().length < 3) { setErr(L('Add a short reason.', 'សូមបញ្ចូលមូលហេតុខ្លី។')); return; }
    setBusy(true); setErr('');
    try { await api.post('/leave', { ...(other ? { user_id: who } : {}), type, from, to: to || from, ...(halfOn ? { half: halfOn } : {}), reason: note.trim(), ...(moveFrom ? { moved_from: moveFrom.id } : {}) }); onDone(other ? L('Leave recorded', 'បានកត់ត្រាច្បាប់') : L('Request sent to your manager', 'បានផ្ញើសំណើទៅអ្នកគ្រប់គ្រង')); }
    catch (e) { setErr(e.message); setBusy(false); }
  };

  return (
    <Modal title={other || admin ? L('Record leave', 'កត់ត្រាច្បាប់') : L('New leave', 'ច្បាប់ថ្មី')} onClose={onClose}>
      <div className="lv2-sheet">
        {moveFrom && <div className="lv2-mvnote">{moveFrom.id ? L('Choose a new date for your leave. Your old leave day will be cancelled when you send this.', 'ជ្រើសរើសថ្ងៃថ្មីសម្រាប់ច្បាប់របស់អ្នក។ ថ្ងៃច្បាប់ចាស់នឹងត្រូវបានលុបនៅពេលអ្នកផ្ញើ។') : L('Choose a new date for your leave.', 'ជ្រើសរើសថ្ងៃថ្មីសម្រាប់ច្បាប់របស់អ្នក។')}</div>}
        {(people.length > 0 || admin) && (
          <div className="lv2-sec"><div className="lv2-lab">{L('For', 'សម្រាប់')}</div>
            <Choice value={who} onChange={(v) => { setWho(v); setFrom(''); setTo(''); setErr(''); }} label={L('Person', 'បុគ្គលិក')} options={[...(admin ? [] : [{ value: 'me', label: L('Me', 'ខ្ញុំ') }]), ...people.map((x) => ({ value: x.id, label: x.name }))]} />
            {other && <div className="muted small">{L('Approved straight away, as you are recording what they told you.', 'អនុម័តភ្លាមៗ ព្រោះអ្នកកត់ត្រាតាមអ្វីដែលគេប្រាប់។')}</div>}
          </div>)}
        <div className="lv2-types" role="group" aria-label={L('Type', 'ប្រភេទ')}>
          {TYPES.map((t) => (<button type="button" key={t[0]} className={'lv2-type' + (type === t[0] ? ' on' : '')} aria-pressed={type === t[0]} onClick={() => setType(t[0])}><Ic k={t[3]} h={t[4]} s={34} /><span>{km ? t[2] : t[1]}</span></button>))}
        </div>
        <div className="lv2-cal">
          <div className="lv2-cal-h"><button type="button" className="lv2-nav" onClick={() => shift(-1)} disabled={ym <= today.slice(0, 7)} aria-label={L('Previous month', 'ខែមុន')}><Chev left /></button><b>{km ? MONTHS_KM[m - 1] : MONTHS[m - 1]} {y}</b><button type="button" className="lv2-nav" onClick={() => shift(1)} aria-label={L('Next month', 'ខែបន្ទាប់')}><Chev /></button></div>
          <div className="lv2-grid lv2-wd">{WD.map((w, i) => <span key={i}>{w}</span>)}</div>
          <div className="lv2-grid">
            {cells.map((s, i) => { if (!s) return <span key={'e' + i} />; const past = s < today; const bk = isBooked(s); const isOff = Number.isInteger(off) && dowOf(s) === off; const st = s === from; const en = hi && s === hi && (to || s === from); const mid = from && hi && s > from && s < hi;
              return (<button type="button" key={s} disabled={past || bk} onClick={() => pick(s)} title={bk ? L('Already booked', 'មានច្បាប់រួចហើយ') : isOff ? L('Day off, not counted', 'ថ្ងៃឈប់សម្រាក មិនរាប់') : ''}
                className={'lv2-day' + (st || en ? ' sel' : '') + (mid ? ' mid' : '') + (from && hi && from !== hi && st ? ' s' : '') + (from && hi && from !== hi && en ? ' e' : '') + (s === today ? ' today' : '') + (isOff ? ' off' : '') + (bk ? ' bk' : '')}><span>{Number(s.slice(8))}</span></button>); })}
          </div>
          {single && <div className="lv2-half" role="group" aria-label={L('Length', 'រយៈពេល')}>{[['', L('Full day', 'ពេញមួយថ្ងៃ')], ['am', L('Morning', 'ព្រឹក')], ['pm', L('Afternoon', 'ល្ងាច')]].map(([k, label]) => <button type="button" key={k} className={'lv2-seg' + (half === k ? ' on' : '')} aria-pressed={half === k} onClick={() => setHalf(k)}>{label}</button>)}</div>}
          <div className="lv2-sum">{from ? <><b>{range(from, to || from)}</b> <span className="muted">· {dayWord(n, L)}{halfOn ? ` · ${halfTag(halfOn, L)}` : ''}{type === 'annual' && !other && n > 0 ? ` · ${L(`${fmt(Math.max(0, left - n))} left after`, `នៅសល់ ${fmt(Math.max(0, left - n))} បន្ទាប់ពីនេះ`)}` : ''}</span></> : <span className="muted">{L('Tap the first day, then the last day. Tap one day twice for a single day.', 'ចុចថ្ងៃដំបូង រួចថ្ងៃចុងក្រោយ។ ចុចថ្ងៃតែមួយពីរដងសម្រាប់មួយថ្ងៃ។')}</span>}</div>
          {Number.isInteger(off) && <div className="muted small">{L('Greyed days are the day off and are not counted.', 'ថ្ងៃពណ៌ប្រផេះជាថ្ងៃឈប់សម្រាក មិនរាប់ទេ។')}</div>}
        </div>
        <label className="lv2-note">{type === 'other' ? L('Reason', 'មូលហេតុ') : L('Note (optional)', 'កំណត់ចំណាំ (ស្រេចចិត្ត)')}<input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder={L('e.g. family event in the province', 'ឧ. កិច្ចការគ្រួសារនៅខេត្ត')} /></label>
        {clash && <div className="error small">{L('Some of these days are already booked.', 'ថ្ងៃខ្លះមានច្បាប់រួចហើយ។')}</div>}
        {err && <div className="error small">{err}</div>}
        <button type="button" className="btn primary lv2-go" disabled={busy || !from || clash || (admin && !who)} onClick={send}>{other || admin ? L('Record leave', 'កត់ត្រាច្បាប់') : L('Send request', 'ផ្ញើសំណើ')}</button>
      </div>
    </Modal>);
}


function YearPlan({ items, plans, year, today, km, L }) {
  const MS = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);
  const mname = (m) => new Date(Date.UTC(Number(year), Number(m.slice(5)) - 1, 1)).toLocaleDateString(km ? 'km-KH' : 'en-US', { month: 'long', timeZone: 'UTC' });
  const dm = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString(km ? 'km-KH' : 'en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  return (<div className="lv2-yr">{MS.map((m) => {
    const list = items.filter((x) => x.from <= `${m}-31` && x.to >= `${m}-01`).sort((a, b) => (a.from < b.from ? -1 : 1));
    const pl = (plans || []).map((p) => ({ p, ds: p.days.filter((x) => x.startsWith(m)) })).filter((x) => x.ds.length);
    return (<div key={m} className={`lv2-ym${today.startsWith(m) ? ' now' : ''}`}>
      <div className="lv2-yh"><b>{mname(m)}</b><span className="muted small">{list.length + pl.length ? `${list.length + pl.length}` : ''}</span></div>
      {list.length + pl.length === 0 ? <span className="muted small">{L('No one is off', 'គ្មានអ្នកឈប់')}</span> : list.map((x) => (<div key={x.id + m} className="lv2-yi"><i className={x.st === 'a' ? 'a' : 'p'} /><span><b>{x.name}</b> <span className="muted small">{x.from === x.to ? dm(x.from) : `${dm(x.from)} – ${dm(x.to)}`}{x.half ? ` · ${x.half === 'am' ? L('morning', 'ព្រឹក') : L('afternoon', 'រសៀល')}` : ''}</span></span></div>))}
      {pl.map(({ p, ds }) => (<div key={p.id + m} className="lv2-yi"><i className="t" /><span><b>{p.name}</b> <span className="muted small">{ds.map((x) => Number(x.slice(8))).join(' · ')}</span></span></div>))}
    </div>);
  })}<div className="lv2-key" style={{ gridColumn: '1/-1' }}><span><i className="a" />{L('Approved', 'អនុម័ត')}</span><span><i className="p" />{L('Pending', 'រង់ចាំ')}</span><span><i className="t" />{L('Planned', 'បានគ្រោង')}</span></div></div>);
}

function PlanSheet({ d, L, km, focus, onClose, onDone }) {
  const Y = Number(d.plan.year); const today = d.today; const maxM = d.max_per_month || 4;
  const [sel, setSel] = useState(() => new Set(d.plan.days));
  const firstM = focus ? Number(focus.slice(5, 7)) - 1 : (String(Y) === today.slice(0, 4) ? Number(today.slice(5, 7)) - 1 : 0);
  const [cur, setCur] = useState(firstM); const [hint, setHint] = useState(''); const [busy, setBusy] = useState(false);
  const pad = (n) => String(n).padStart(2, '0'); const iso = (m, dd) => `${Y}-${pad(m + 1)}-${pad(dd)}`;
  const inM = (m) => [...sel].filter((x) => x.startsWith(`${Y}-${pad(m + 1)}-`));
  const loc = km ? 'km-KH' : 'en-US'; const mName = (m, long) => new Date(Date.UTC(Y, m, 1)).toLocaleDateString(loc, { month: long ? 'long' : 'narrow', timeZone: 'UTC' });
  const total = sel.size; const dim = new Date(Date.UTC(Y, cur + 1, 0)).getUTCDate(); const first = new Date(Date.UTC(Y, cur, 1)).getUTCDay();
  const WD = km ? ['អា', 'ច', 'អ', 'ព', 'ព្រ', 'សុ', 'ស'] : ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
  const resend = d.plan.submitted;
  const tap = (dd) => {
    const k = iso(cur, dd); const n = new Set(sel);
    if (n.has(k)) { n.delete(k); setSel(n); setHint(''); return; }
    if (k < today) return;
    if (inM(cur).length >= maxM) { setHint(L(`That is ${maxM} days. Tap one to remove it.`, `គ្រប់ ${maxM} ថ្ងៃហើយ។ ចុចលើមួយដើម្បីដកចេញ។`)); return; }
    n.add(k); setSel(n); setHint(L(`${inM(cur).length + 1} of ${maxM} days`, `${inM(cur).length + 1} ក្នុង ${maxM} ថ្ងៃ`));
  };
  const submit = async () => {
    if (!total) { setHint(L('Pick at least one day first.', 'សូមជ្រើសរើសយ៉ាងហោចណាស់មួយថ្ងៃ។')); return; }
    setBusy(true); try { await api.post('/leave/plan', { year: String(Y), days: [...sel].sort() }); onDone(); } catch (e) { setHint(e.message); setBusy(false); }
  };
  const cta = cur < 11 ? { t: L('Next month', 'ខែបន្ទាប់'), f: () => { setCur(cur + 1); setHint(''); } } : { t: resend ? L('Send for approval again', 'ផ្ញើសុំអនុម័តម្តងទៀត') : L('Send for approval', 'ផ្ញើសុំអនុម័ត'), f: submit };
  return (<Modal title={resend ? L(`Change my ${Y} plan`, `កែផែនការ ${Y}`) : L(`My ${Y} leave plan`, `ផែនការឈប់ច្បាប់ ${Y}`)} onClose={onClose}>
    <div className="pl-sheet">
      <div className="pl-total muted small">{L(`${total} days planned`, `បានគ្រោង ${total} ថ្ងៃ`)}</div>
      <div className="pl-strip">{Array.from({ length: 12 }, (_, m) => { const c = inM(m).length; return <button key={m} type="button" className={`pl-mc${m === cur ? ' cur' : ''}${c ? ' some' : ''}`} onClick={() => { setCur(m); setHint(''); }} aria-label={`${mName(m, true)} ${c}`}><b>{mName(m)}</b><span>{c || ''}</span><i /></button>; })}</div>
      <div className="pl-nav"><button type="button" className="pl-ar" aria-label="Previous month" disabled={cur === 0} onClick={() => setCur(cur - 1)}>‹</button><b>{mName(cur, true)} {Y}</b><button type="button" className="pl-ar" aria-label="Next month" disabled={cur === 11} onClick={() => setCur(cur + 1)}>›</button></div>
      <div className="pl-cal">{WD.map((w, i) => <span key={i} className="pl-wd">{w}</span>)}{Array.from({ length: first }, (_, i) => <span key={`e${i}`} />)}
        {Array.from({ length: dim }, (_, i) => { const dd = i + 1; const k = iso(cur, dd); const wk = [0, 6].includes((first + i) % 7); const past = k < today && !sel.has(k); return <button key={dd} type="button" disabled={busy || past} className={`pl-d${wk ? ' we' : ''}${sel.has(k) ? ' on' : ''}${k === today ? ' td' : ''}`} aria-pressed={sel.has(k)} onClick={() => tap(dd)}>{dd}</button>; })}</div>
      <div className="pl-dots" aria-hidden="true">{Array.from({ length: maxM }, (_, i) => <span key={i} className={i < inM(cur).length ? 'f' : ''} />)}</div>
      <div className="pl-hint" aria-live="polite">{hint || L(`Tap up to ${maxM} days`, `ចុចរហូតដល់ ${maxM} ថ្ងៃ`)}</div>
      <button type="button" className="btn primary pl-cta" disabled={busy} onClick={cta.f}>{cta.t}</button>
      {cur < 11 && total > 0 && <button type="button" className="pl-skip" onClick={submit}>{resend ? L('Send for approval now', 'ផ្ញើសុំអនុម័តឥឡូវនេះ') : L('Send for approval now', 'ផ្ញើសុំអនុម័តឥឡូវនេះ')}</button>}
    </div></Modal>);
}

export default function Leave() {
  const { me, lang } = useApp(); const km = lang === 'km'; const L = (en, kmt) => (km ? kmt : en);
  const [toast, show] = useToast();
  const admin = !!me.is_super && !me.preview; const mgrPerm = me.perms.includes('attendance.manage');
  const [d, setD] = useState(null); const [err, setErr] = useState(''); const [busy, setBusy] = useState(''); const [older, setOlder] = useState(false); const [yr, setYr] = useState(false);
  const [mv] = useState(() => { try { const v = JSON.parse(localStorage.getItem('leaveMove') || 'null'); localStorage.removeItem('leaveMove'); return v; } catch { return null; } });
    const [pm] = useState(() => { try { const v = JSON.parse(localStorage.getItem('planMove') || 'null'); localStorage.removeItem('planMove'); return v; } catch { return null; } });
  const [pf] = useState(() => { try { const v = JSON.parse(localStorage.getItem('leavePrefill') || 'null'); localStorage.removeItem('leavePrefill'); return v; } catch { return null; } });
  const [planOpen, setPlanOpen] = useState(!!pm);
  const [open, setOpen] = useState(!!mv || !!pf);
  const load = () => api.get('/leave').then(setD).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  if (!d) return <div className="muted" style={{ padding: 16 }}>{err || '…'}</div>;
  const manager = mgrPerm && !!d.team;
  const today = d.today;
  const tname = (t) => { const x = TYPES.find((y) => y[0] === t) || TYPES[2]; return km ? x[2] : x[1]; };
  const ticon = (t) => { const x = TYPES.find((y) => y[0] === t) || TYPES[2]; return <Ic k={x[3]} h={x[4]} s={34} />; };
  const dn = (n, h) => `${dayWord(n, L)}${h ? ` · ${halfTag(h, L)}` : ''}`;
  const statusBadge = (x) => ({ pending: <span className="badge wait">{L('Pending', 'រង់ចាំ')}</span>, approved: <span className="badge off-lv">{L('Approved', 'អនុម័ត')}</span>, rejected: <span className="badge late">{L('Not approved', 'មិនអនុម័ត')}</span>, cancelled: <span className="badge">{L('Cancelled', 'បានលុប')}</span> }[x.status]);
  const act = async (key, fn, okMsg) => { setBusy(key); setErr(''); try { await fn(); show(okMsg); await load(); } catch (e) { setErr(e.message); } finally { setBusy(''); } };

  const Hero = () => (
    <div className="card atb"><div className="atb-ph"><span><Ic k="leave" h={210} s={20} /> {L('Your leave this year', 'ច្បាប់របស់អ្នកឆ្នាំនេះ')}</span></div>
      <div className="lv2-hero"><Ring allowance={d.allowance} used={d.used} pending={d.pending_days} L={L} />
        <div className="lv2-leg"><div><i className="use" /><span>{L('Used', 'បានប្រើ')}</span><b>{fmt(d.used)}</b></div><div><i className="pen" /><span>{L('Waiting', 'រង់ចាំ')}</span><b>{fmt(d.pending_days)}</b></div><div><i className="trk" /><span>{L('Per year', 'ក្នុងមួយឆ្នាំ')}</span><b>{d.allowance}</b></div>
          <div className="muted small">{L('Sick leave is not counted.', 'ច្បាប់ឈឺមិនកាត់ចេញទេ។')}</div></div></div></div>);

  const mineUp = d.mine.filter((x) => x.status === 'pending' || (x.status === 'approved' && x.to >= today)).sort((a, b) => (a.from < b.from ? -1 : 1));
  const mineOld = d.mine.filter((x) => !mineUp.includes(x));
  const Row = ({ x }) => (
    <div className="lv2-row">{ticon(x.type)}
      <div className="lv2-main"><b>{range(x.from, x.to)}</b><span className="muted small">{dn(x.days, x.half)} · {tname(x.type)}{x.reason ? ` · ${x.reason}` : ''}</span>
        {x.status === 'rejected' && <span className="small">{L('Not approved by', 'មិនអនុម័តដោយ')} {x.decided_by}{x.note ? ` — ${x.note}` : ''}</span>}
        {x.status === 'approved' && x.decided_by && <span className="small muted">{L('Approved by', 'អនុម័តដោយ')} {x.decided_by}</span>}</div>
      <div className="lv2-end">{statusBadge(x)}{(x.status === 'pending' || (x.status === 'approved' && x.from > today)) && <button type="button" className="lv2-link" disabled={busy === x.id} onClick={() => act(x.id, () => api.post(`/leave/${x.id}/cancel`, {}), L('Cancelled', 'បានលុប'))}>{L('Cancel', 'លុប')}</button>}</div>
    </div>);
  const Mine = () => (
    <div className="card atb"><div className="atb-ph"><span>{L('My leave', 'ច្បាប់របស់ខ្ញុំ')}</span></div>
      {d.mine.length === 0 && <div className="lv2-empty"><Ic k="leave" h={210} s={40} /><span>{L('No leave yet', 'មិនទាន់មានច្បាប់')}</span><span className="muted small">{L('Tap New leave to plan a day off.', 'ចុចច្បាប់ថ្មី ដើម្បីគ្រោងថ្ងៃឈប់។')}</span></div>}
      {mineUp.map((x) => <Row key={x.id} x={x} />)}
      {mineUp.length === 0 && d.mine.length > 0 && <div className="atb-pr muted">{L('Nothing coming up.', 'គ្មានអ្វីខាងមុខទេ។')}</div>}
      {mineOld.length > 0 && <button type="button" className="lv2-more" onClick={() => setOlder(!older)}>{older ? L('Hide earlier', 'លាក់ពីមុន') : L(`Earlier (${mineOld.length})`, `ពីមុន (${mineOld.length})`)}</button>}
      {older && mineOld.slice(0, 12).map((x) => <Row key={x.id} x={x} />)}
    </div>);

  const Waiting = () => (
    <div className="card atb"><div className="atb-ph"><span><Ic k="check" h={150} s={20} /> {L('Needs your reply', 'រង់ចាំការឆ្លើយតប')}</span><span className="badge">{d.team.pending.length}</span></div>
      {d.team.pending.length === 0 && <div className="lv2-empty"><Ic k="check" h={150} s={40} /><span>{L('All caught up', 'បានឆ្លើយអស់ហើយ')}</span><span className="muted small">{L('New requests show up here.', 'សំណើថ្មីនឹងបង្ហាញនៅទីនេះ។')}</span></div>}
      {d.team.pending.map((x) => (
        <div key={x.id} className="lv2-req"><div className="lv2-who"><Av name={x.name} /><div><b>{x.name}</b><div className="muted small">{x.shop}</div></div></div>
          <div className="lv2-when2"><b>{range(x.from, x.to)}</b><span className="muted small">{dn(x.days, x.half)} · {tname(x.type)}</span></div>
          {x.reason && <div className="small muted">{x.reason}</div>}
          {x.clash.length > 0 && <div className="small lv-clash"><Ic k="warn" h={40} s={18} /> {L('Also off then: ', 'ឈប់ដូចគ្នា៖ ')}{x.clash.join(', ')}</div>}
          <div className="lv-act"><button type="button" className="btn primary small" disabled={busy === x.id} onClick={() => act(x.id, () => api.post(`/leave/${x.id}/decide`, { ok: true }), L('Approved', 'បានអនុម័ត'))}>{L('Approve', 'អនុម័ត')}</button>
            <button type="button" className="btn small" disabled={busy === x.id} onClick={() => act(x.id, () => api.post(`/leave/${x.id}/decide`, { ok: false }), L('Not approved', 'មិនអនុម័ត'))}>{L('Reject', 'បដិសេធ')}</button></div>
        </div>))}</div>);

  const DAYS = 14; const days = Array.from({ length: DAYS }, (_, i) => addD(today, i)); const winEnd = days[DAYS - 1];
  const T = d.team || d.share || { plan: [], pending: [] };
  const items = [...(T.plan || []).map((x) => ({ ...x, st: 'a' })), ...(T.pending || []).map((x) => ({ ...x, st: 'p' }))];
  const plansAll = (T.plans || []).filter((p) => p.status === 'approved');
  const planItems = plansAll.flatMap((p) => p.days.map((dd) => ({ id: `${p.id}${dd}`, name: p.name, shop: p.shop, from: dd, to: dd, st: 't', days: 1 })));
  const inWin = [...items, ...planItems].filter((x) => x.from <= winEnd && x.to >= today); const later = items.filter((x) => x.from > winEnd);
  const rows = []; inWin.forEach((x) => { let r = rows.find((y) => y.name === x.name); if (!r) { r = { name: x.name, shop: x.shop, list: [] }; rows.push(r); } r.list.push(x); });
  const WD1 = km ? ['អា', 'ច', 'អ', 'ព', 'ព្រ', 'សុ', 'ស'] : ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
  const Wall = () => (
    <div className="card atb"><div className="atb-ph"><span><Ic k="leave" h={25} s={20} /> {L('Who is off', 'អ្នកឈប់ច្បាប់')}</span><span className="lv2-tg"><button type="button" className={yr ? '' : 'on'} onClick={() => setYr(false)}>{L('2 weeks', '២សប្តាហ៍')}</button><button type="button" className={yr ? 'on' : ''} onClick={() => setYr(true)}>{L('Year', 'ឆ្នាំ')}</button></span></div>
      {yr ? <YearPlan items={items} plans={plansAll} year={d.plan?.year || today.slice(0, 4)} today={today} km={km} L={L} /> : rows.length === 0 ? <div className="lv2-empty"><Ic k="check" h={150} s={40} /><span>{L('Everyone is in', 'មកធ្វើការគ្រប់គ្នា')}</span><span className="muted small">{L('No one is booked off for 2 weeks.', 'គ្មានអ្នកឈប់ក្នុងរយៈពេល២សប្តាហ៍។')}</span></div> :
        <div className="lv2-wall"><div className="lv2-wr lv2-wh"><span /><div className="lv2-wc">{days.map((s) => <span key={s} className={(s === today ? 'today ' : '') + ([0, 6].includes(dowOf(s)) ? 'we' : '')}><small>{WD1[dowOf(s)]}</small>{Number(s.slice(8))}</span>)}</div></div>
          {rows.map((r) => (<div key={r.name} className="lv2-wr"><span className="lv2-nm"><b>{r.name}</b><small className="muted">{r.shop}</small></span>
            <div className="lv2-wc">{days.map((s) => { const hit = r.list.find((x) => x.from <= s && x.to >= s); return <i key={s} className={(hit ? (hit.st === 'a' ? 'a' : hit.st === 't' ? 't' : 'p') + (hit.half ? ` h ${hit.half}` : '') : '') + (s === today ? ' today' : '') + ([0, 6].includes(dowOf(s)) ? ' we' : '')} title={hit ? `${r.name}: ${range(hit.from, hit.to)}${hit.st === 'p' ? ' (' + L('pending', 'រង់ចាំ') + ')' : ''}` : ''} />; })}</div></div>))}
          <div className="lv2-key"><span><i className="a" />{L('Approved', 'អនុម័ត')}</span><span><i className="p" />{L('Pending', 'រង់ចាំ')}</span><span><i className="t" />{L('Planned', 'បានគ្រោង')}</span></div></div>}
      {!yr && later.length > 0 && <div className="lv2-later"><div className="muted small">{L('Later', 'ពេលក្រោយ')}</div>{later.map((x) => <div key={x.id} className="atb-pr"><span><b>{x.name}</b> <span className="muted small">· {x.shop}</span></span><span>{range(x.from, x.to)} <span className="muted small">· {dn(x.days, x.half)}{x.st === 'p' ? ` · ${L('pending', 'រង់ចាំ')}` : ''}</span></span></div>)}</div>}
    </div>);

  const PlanCard = () => {
    const P = d.plan; const byM = {}; P.days.forEach((x) => { (byM[x.slice(5, 7)] = byM[x.slice(5, 7)] || []).push(Number(x.slice(8))); });
    const mn = (m) => new Date(Date.UTC(Number(P.year), Number(m) - 1, 1)).toLocaleDateString(km ? 'km-KH' : 'en-US', { month: 'short', timeZone: 'UTC' });
    if (!P.submitted) return (<div className="card lv2-plan"><span className="lv2-lock-ic"><Ic k="leave" h={175} s={40} /></span><div className="lv2-lock-tx"><b>{L(`Make your ${P.year} leave plan`, `ធ្វើផែនការឈប់ច្បាប់ឆ្នាំ ${P.year}`)}</b><span className="muted small">{L('Pick the days you plan to take off, up to 4 a month. Your manager approves it.', 'ជ្រើសរើសថ្ងៃដែលអ្នកគ្រោងឈប់ រហូតដល់ ៤ ថ្ងៃក្នុងមួយខែ។ អ្នកគ្រប់គ្រងនឹងអនុម័ត។')}</span></div><button type="button" className="btn primary" onClick={() => setPlanOpen(true)}>{L('Start plan', 'ចាប់ផ្តើមផែនការ')}</button></div>);
    const st = P.status; const badge = st === 'approved' ? <span className="badge off-lv">{L('Approved', 'អនុម័ត')}</span> : st === 'rejected' ? <span className="badge late">{L('Not approved', 'មិនអនុម័ត')}</span> : <span className="badge wait">{L('Waiting for approval', 'រង់ចាំការអនុម័ត')}</span>;
    const sub = st === 'approved' ? L(`Approved${P.decided_by ? ` by ${P.decided_by}` : ''}. You can change it and send again.`, `បានអនុម័ត${P.decided_by ? ` ដោយ ${P.decided_by}` : ''}។ អ្នកអាចកែ ហើយផ្ញើម្តងទៀត។`) : st === 'rejected' ? L(`${P.decided_by || 'Your manager'}: ${P.note}`, `${P.decided_by || 'អ្នកគ្រប់គ្រង'}៖ ${P.note}`) : L('Your manager will reply here.', 'អ្នកគ្រប់គ្រងនឹងឆ្លើយតបនៅទីនេះ។');
    return (<div className="card lv2-plan col"><div className="lv2-plan-h"><span className="lv2-lock-ic"><Ic k={st === 'rejected' ? 'warn' : 'check'} h={st === 'rejected' ? 8 : 175} s={34} /></span><div className="lv2-lock-tx"><b>{L(`My ${P.year} plan`, `ផែនការរបស់ខ្ញុំ ${P.year}`)} · {P.days.length} {L('days', 'ថ្ងៃ')} {badge}</b><span className="muted small">{sub}</span></div><button type="button" className="btn small" onClick={() => setPlanOpen(true)}>{L('Change plan', 'កែផែនការ')}</button></div>
      <div className="lv2-chips">{Object.keys(byM).sort().map((m) => <span key={m} className="lv2-chip"><b>{mn(m)}</b> {byM[m].join(' · ')}</span>)}</div></div>);
  };
  const PlanReqs = () => {
    const [no, setNo] = useState(''); const [why, setWhy] = useState(''); const rq = d.team.plan_requests || []; if (!rq.length) return null;
    const mn = (y, m) => new Date(Date.UTC(Number(y), Number(m) - 1, 1)).toLocaleDateString(km ? 'km-KH' : 'en-US', { month: 'short', timeZone: 'UTC' });
    return (<div className="card atb"><div className="atb-ph"><span><Ic k="leave" h={210} s={20} /> {L('Leave plans to approve', 'ផែនការច្បាប់រង់ចាំអនុម័ត')}</span><span className="badge">{rq.length}</span></div>
      {rq.map((x) => { const byM = {}; x.days.forEach((dd) => { (byM[dd.slice(5, 7)] = byM[dd.slice(5, 7)] || []).push(Number(dd.slice(8))); });
        return (<div key={x.id} className="lv2-req"><div className="lv2-who"><Av name={x.name} /><div><b>{x.name}</b><div className="muted small">{x.shop} · {x.year} · {x.days.length} {L('days', 'ថ្ងៃ')}</div></div></div>
          <div className="lv2-chips">{Object.keys(byM).sort().map((m) => <span key={m} className="lv2-chip"><b>{mn(x.year, m)}</b> {byM[m].join(' · ')}</span>)}</div>
          {no === x.id ? <div style={{ display: 'grid', gap: 8 }}><input value={why} maxLength={200} placeholder={L('Reason (the staff will see it)', 'មូលហេតុ (បុគ្គលិកនឹងឃើញ)')} onChange={(e) => setWhy(e.target.value)} />
            <div className="lv-act"><button type="button" className="btn primary small" disabled={busy === x.id || !why.trim()} onClick={() => act(x.id, () => api.post(`/leave/plan/${x.id}/decide`, { ok: false, note: why }), L('Not approved', 'មិនអនុម័ត')).then(() => { setNo(''); setWhy(''); })}>{L('Send reason', 'ផ្ញើមូលហេតុ')}</button><button type="button" className="btn small" onClick={() => { setNo(''); setWhy(''); }}>{L('Cancel', 'បោះបង់')}</button></div></div>
            : <div className="lv-act"><button type="button" className="btn primary small" disabled={busy === x.id} onClick={() => act(x.id, () => api.post(`/leave/plan/${x.id}/decide`, { ok: true }), L('Approved', 'បានអនុម័ត'))}>{L('Approve', 'អនុម័ត')}</button><button type="button" className="btn small" onClick={() => setNo(x.id)}>{L('Reject', 'បដិសេធ')}</button></div>}
        </div>); })}</div>);
  };
  const offNow = manager ? d.team.plan.filter((x) => x.from <= today && x.to >= today).length : 0;
  return (<div className="lv lv2">{toast}{err && <div className="error small" style={{ marginBottom: 8 }}>{err}</div>}
    <div className="lv2-top"><span className="muted">{manager ? `${d.team.pending.length} ${L('waiting', 'រង់ចាំ')} · ${offNow} ${L('off today', 'ឈប់ថ្ងៃនេះ')}` : L('Plan ahead. Your manager replies here.', 'គ្រោងទុកមុន។ អ្នកគ្រប់គ្រងឆ្លើយនៅទីនេះ។')}</span>
      <button type="button" className="btn primary" onClick={() => setOpen(true)}><Ic k="plus" h={150} s={18} /> {admin ? L('Record leave', 'កត់ត្រាច្បាប់') : L('New leave', 'ច្បាប់ថ្មី')}</button></div>
    {!admin && <PlanCard />}
    {manager ? <>
      <div className="atb-grid"><div className="lv-col"><PlanReqs /><Waiting /></div><div className="lv-col"><Wall /></div></div>
      {!admin && <div className="atb-grid" style={{ marginTop: 12 }}><div className="lv-col"><Hero /></div><div className="lv-col"><Mine /></div></div>}
    </> : <>
      <div className="atb-grid"><div className="lv-col"><Hero /></div><div className="lv-col"><Mine /></div></div>
      {d.share && (d.share.unlocked ? <div style={{ marginTop: 12 }}><Wall /></div> : <div className="card lv2-lock"><span className="lv2-lock-ic"><Ic k="lock" h={25} s={38} /></span><div className="lv2-lock-tx"><b>{L('See the whole team plan', 'មើលផែនការច្បាប់ទាំងអស់')}</b><span className="muted small">{L('Send your own leave plan first. Then you can see when everyone else plans to be off.', 'សូមផ្ញើផែនការឈប់ច្បាប់របស់អ្នកជាមុន។ បន្ទាប់មកអ្នកអាចមើលថ្ងៃដែលអ្នកដទៃគ្រោងឈប់។')}</span></div></div>)}
    </>}
    {planOpen && <PlanSheet d={d} L={L} km={km} focus={pm?.from || ''} onClose={() => setPlanOpen(false)} onDone={() => { setPlanOpen(false); show(L('Plan sent to your manager', 'បានផ្ញើផែនការទៅអ្នកគ្រប់គ្រង')); load(); }} />}
    {open && <Sheet d={d} me={me} admin={admin} L={L} km={km} moveFrom={mv} prefill={pf} onClose={() => setOpen(false)} onDone={(msg) => { setOpen(false); show(msg); load(); }} />}
  </div>);
}
