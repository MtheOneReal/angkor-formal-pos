import React, { useEffect, useState, useCallback, useRef } from 'react';
import { api, qs } from '../api.js';
import { useApp, useToast, Modal, Ic, NavIcon } from '../ui.jsx';
import { todayISO } from '../format.js';

const clock = (ts) => new Date(ts).toLocaleTimeString('en-US', { timeZone: 'Asia/Phnom_Penh', hour: 'numeric', minute: '2-digit', hour12: true });
const dayBefore = (iso) => new Date(Date.parse(`${iso}T00:00:00Z`) - 86400000).toISOString().slice(0, 10);

// The manager's daily list: tick each task when it is done. Late alterations show underneath so nobody has to hunt for them.
export default function Checklist() {
  const { me, store, lang, go } = useApp(); const km = lang === 'km'; const L = (en, kh) => (km ? kh : en);
  const today = todayISO(); const [day, setDay] = useState(today); const [d, setD] = useState(null); const [ov, setOv] = useState(null); const [err, setErr] = useState(''); const [busy, setBusy] = useState(''); const [toast, show] = useToast();
  const load = useCallback(() => {
    api.get(`/checklist${qs({ store_id: store.id, date: day })}`).then((x) => { setD(x); setErr(''); }).catch((e) => setErr(e.message));
    if (me.stores.length > 1) api.get('/checklist/overview').then(setOv).catch(() => {});
  }, [store.id, day, me.stores.length]);
  useEffect(() => { load(); }, [load]);
  const fileRef = useRef(); const [pending, setPending] = useState(null); const [view, setView] = useState(null);
  const send = async (t, extra = {}) => {
    const on = !d.ticks[t.id]; setBusy(t.id); setErr('');
    try { await api.post('/checklist/tick', { store_id: store.id, task_id: t.id, done: on, ...extra }); if (on) show(L('Done', 'រួចរាល់')); load(); } catch (e) { setErr(e.message); } finally { setBusy(''); }
  };
  const tick = (t) => {
    if (!d?.can_tick || busy) return;
    if (t.photo && !d.ticks[t.id]) { setPending(t); fileRef.current.value = ''; fileRef.current.click(); return; } // a photo is needed to tick
    send(t);
  };
  const gotPhoto = (file) => {
    const t = pending; setPending(null); if (!file || !t) return; const taken = file.lastModified || Date.now();
    const r = new FileReader(); r.onload = () => { const img = new Image(); img.onload = () => { const k = Math.min(1, 1000 / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = img.width * k; c.height = img.height * k; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); send(t, { photo: c.toDataURL('image/jpeg', 0.6), taken_ts: taken }); }; img.src = r.result; }; r.readAsDataURL(file);
  };
  const showPhoto = async (t) => { try { setView({ title: t, ...(await api.get(`/checklist/photo${qs({ store_id: store.id, date: day, task_id: t.id })}`)) }); } catch (e) { setErr(e.message); } };
  const pct = d && d.total ? Math.round((d.done / d.total) * 100) : 0; const finished = d && d.total > 0 && d.done === d.total;
  const J = d?.jobs;
  return (
    <div style={{ maxWidth: 760 }}>
      <div className="row between wrap"><h1>{L('Daily tasks', 'ការងារប្រចាំថ្ងៃ')}</h1>
        <div className="row"><button className={`chip ${day === today ? 'on' : ''}`} onClick={() => setDay(today)}>{L('Today', 'ថ្ងៃនេះ')}</button><button className={`chip ${day !== today ? 'on' : ''}`} onClick={() => setDay(dayBefore(today))}>{L('Yesterday', 'ម្សិលមិញ')}</button></div></div>
      <p className="muted small" style={{ margin: '4px 0 12px' }}>{store.name} · {day}{d && !d.can_tick ? ` · ${L('view only', 'មើលតែប៉ុណ្ណោះ')}` : ''}</p>
      {err && <div className="error">{err}</div>}
      {d && d.can_tick === false && day === today && d.window && !d.window.open && <p className="small" style={{ color: 'var(--warn)', fontWeight: 600 }}>{L(`Ticking is open from ${d.window.from} to ${d.window.to}.`, `អាចធីកបានចាប់ពី ${d.window.from} ដល់ ${d.window.to}។`)}</p>}
      <input ref={fileRef} type="file" accept="image/*" capture="environment" style={{ display: 'none' }} onChange={(e) => gotPhoto(e.target.files[0])} />

      {ov && ov.rows.length > 1 && <div className="card" style={{ marginBottom: 12 }}>
        <div className="small muted" style={{ marginBottom: 8 }}>{L('All shops today', 'គ្រប់ហាងថ្ងៃនេះ')}</div>
        {ov.rows.map((r) => <div key={r.store_id} className="row" style={{ marginBottom: 8, gap: 12 }}>
          <b style={{ width: 150, flex: 'none', fontSize: 14 }}>{r.name}</b>
          <div className="grow" style={{ height: 10, background: 'var(--surface2)', borderRadius: 6, overflow: 'hidden' }}><div style={{ width: `${r.total ? (r.done / r.total) * 100 : 0}%`, height: '100%', background: r.done === r.total ? 'var(--ok)' : 'var(--accent)' }} /></div>
          <span className="small num" style={{ width: 44, textAlign: 'right' }}>{r.done}/{r.total}</span>
          <span className="small" style={{ width: 70, textAlign: 'right', color: r.late ? 'var(--bad)' : 'var(--ok)', fontWeight: 600 }}>{r.late ? `${r.late} ${L('late', 'យឺត')}` : <Ic k="check" h={150} s={20} />}</span>
        </div>)}
      </div>}

      {d && <div className="card" style={{ marginBottom: 12 }}>
        <div className="row between" style={{ marginBottom: 8 }}><b>{finished ? L('All done', 'រួចរាល់ទាំងអស់') : L('Tick each task when it is done', 'ធីកពេលធ្វើរួចម្តងមួយៗ')}</b><span className="num"><b>{d.done}</b>/{d.total}</span></div>
        <div style={{ height: 10, background: 'var(--surface2)', borderRadius: 6, overflow: 'hidden', marginBottom: 12 }}><div style={{ width: `${pct}%`, height: '100%', background: finished ? 'var(--ok)' : 'var(--accent)', transition: 'width .25s' }} /></div>
        {d.tasks.map((t, i) => { const k = d.ticks[t.id]; const label = t.km || t.en;
          return <button key={t.id} onClick={() => tick(t)} disabled={!d.can_tick || busy === t.id} aria-pressed={!!k}
            style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%', textAlign: 'left', minHeight: 56, padding: '10px 12px', marginBottom: 8, borderRadius: 12, border: `1px solid ${k ? 'var(--ok)' : 'var(--line)'}`, background: k ? 'color-mix(in srgb, var(--ok) 10%, var(--surface))' : 'var(--surface)' }}>
            <span style={{ flex: 'none', width: 28, height: 28, borderRadius: 8, border: `2px solid ${k ? 'var(--ok)' : 'var(--muted)'}`, background: k ? 'var(--ok)' : 'transparent', color: '#fff', display: 'grid', placeItems: 'center', fontWeight: 700 }}>{k ? <NavIcon k="check" /> : ''}</span>
            <span className="grow"><span style={{ fontWeight: 500, textDecoration: k ? 'line-through' : 'none', color: k ? 'var(--muted)' : 'var(--text)' }}>{i + 1}. {label}</span>
              {t.photo && !k && <span className="small" style={{ display: 'block', color: 'var(--accent)' }}><Ic k="camera" h={200} s={18} />{L('Take a photo to tick', 'ថតរូបដើម្បីធីក')}</span>}
              {k && <span className="small muted" style={{ display: 'block' }}>{k.byName} · {clock(k.ts)}{k.photo && <span role="button" onClick={(e) => { e.stopPropagation(); showPhoto(t); }} style={{ marginLeft: 8, color: 'var(--accent)', textDecoration: 'underline', cursor: 'pointer' }}><Ic k="camera" h={200} s={18} />{L('View photo', 'មើលរូប')}</span>}</span>}</span>
          </button>; })}
      </div>}

      {J && <div className="card">
        <div className="row between wrap" style={{ marginBottom: 8 }}><b><Ic k="jobs" h={318} s={18} />{L('Alterations to watch', 'ការកែដែលត្រូវតាមដាន')}</b><button className="btn" style={{ minHeight: 36, padding: '4px 12px' }} onClick={() => go('jobs')}>{L('Open alterations', 'បើកការកែ')} <Ic k="arrowR" h={210} s={18} /></button></div>
        <div className="row wrap" style={{ marginBottom: 8 }}>
          <span className="badge out"><i className="dotc" />{L('Late', 'យឺត')} {J.late.length}</span><span className="badge low"><i className="dotc" />{L('Due today', 'ត្រូវយកថ្ងៃនេះ')} {J.today.length}</span><span className="badge ok"><i className="dotc" />{L('Ready, call customer', 'រួចរាល់ ទូរស័ព្ទប្រាប់')} {J.ready.length}</span>
        </div>
        {J.late.length === 0 && <p className="muted small" style={{ margin: 0 }}><Ic k="check" h={150} s={18} />{L('No late alterations.', 'គ្មានការកែយឺតទេ។')}</p>}
        {J.late.map((j) => <div key={j.id} style={{ borderTop: '1px solid var(--line)', padding: '8px 0' }}>
          <div className="row between"><b>{j.customer_name || '—'}</b><span className="small" style={{ color: 'var(--bad)', fontWeight: 600 }}>{j.days_late} {L(j.days_late === 1 ? 'day late' : 'days late', 'ថ្ងៃយឺត')}</span></div>
          <div className="small muted">{j.receipt_no} · {j.summary}</div>
          {j.notes && <div className="small"><Ic k="jobs" h={318} s={18} />{j.notes}</div>}
          {j.customer_phone && <a className="small" href={`tel:${j.customer_phone}`}><Ic k="phone" h={150} s={18} />{j.customer_phone}</a>}
        </div>)}
        {J.today.length > 0 && <div style={{ marginTop: 8 }}>{J.today.map((j) => <div key={j.id} className="small" style={{ borderTop: '1px solid var(--line)', padding: '6px 0' }}><i className="dotc" style={{ color: 'var(--warn, #E0A030)' }} /><b>{j.customer_name || '—'}</b> · {j.receipt_no} · {L('pickup today', 'យកថ្ងៃនេះ')}</div>)}</div>}
      </div>}
      {view && <Modal title={view.title.km || view.title.en} onClose={() => setView(null)}><img src={view.photo} alt="" style={{ width: '100%', borderRadius: 10 }} /><p className="small muted" style={{ marginTop: 8 }}>{view.by} · {clock(view.ts)}</p></Modal>}
      {toast}
    </div>
  );
}
