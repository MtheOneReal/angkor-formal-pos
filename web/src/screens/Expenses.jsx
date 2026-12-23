import { catLabel } from './catNames.js';
import React, { useEffect, useRef, useState } from 'react';
import { api, qs } from '../api.js';
import EditRecord from './EditRecord.jsx';
import { FEATURES } from '../features.js';
import { useApp, useT, useToast, Choice, NavIcon, SUB_ICON, MoneyInput, shortDate, Ic } from '../ui.jsx';
import { usd, todayISO } from '../format.js';
import { shrinkAll, MAX_PHOTOS } from './photos.js';

const CAT_ICON = { delivery: 'moto', 'startup cost': 'flag', 'plastic bag': 'bag', rental: 'building', rent: 'building', electricity: 'bolt', water: 'drop', internet: 'wifi', salary: 'payroll', supplies: 'inventory', transport: 'car', marketing: 'megaphone', other: 'dots' };
const iconFor = (name) => CAT_ICON[String(name || '').toLowerCase()] || 'tag';
export const hueFor = (name, list) => { const i = Math.max(0, list.indexOf(name)); return (i * 47 + 20) % 360; };
export const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const endOfMonth = (m) => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10); };
// Quick ranges for the filter. Weeks run Monday to Sunday.
export const RANGES = [['today', 'Today', 'ថ្ងៃនេះ'], ['yesterday', 'Yesterday', 'ម្សិលមិញ'], ['week', 'This week', 'សប្តាហ៍នេះ'], ['month', 'This month', 'ខែនេះ'], ['lastmonth', 'Last month', 'ខែមុន'], ['year', 'This year', 'ឆ្នាំនេះ'], ['custom', 'Pick dates', 'ជ្រើសកាលបរិច្ឆេទ']];
export function rangeOf(key, month, custom) {
  const today = todayISO();
  if (key === 'today') return { from: today, to: today };
  if (key === 'yesterday') return { from: addDays(today, -1), to: addDays(today, -1) };
  if (key === 'week') { const dow = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7; return { from: addDays(today, -dow), to: addDays(today, 6 - dow) }; }
  if (key === 'lastmonth') { const m = shiftMonth(today.slice(0, 7), -1); return { from: `${m}-01`, to: endOfMonth(m) }; }
  if (key === 'year') return { from: `${today.slice(0, 4)}-01-01`, to: `${today.slice(0, 4)}-12-31` };
  if (key === 'custom') return { from: custom.from, to: custom.to };
  return { from: `${month}-01`, to: endOfMonth(month) };
}
const shiftMonth = (m, d) => { const [y, mo] = m.split('-').map(Number); const x = new Date(y, mo - 1 + d, 1); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`; };

export function Donut({ parts, total }) {
  const R = 42; const C = 2 * Math.PI * R; let off = 0;
  return (
    <svg viewBox="0 0 110 110" width="170" height="170" role="img" aria-label="By category">
      <defs>{parts.map((p) => <linearGradient key={p.category} id={`dg-${p.h}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={`hsl(${p.h} 75% 55%)`} /><stop offset="1" stopColor={`hsl(${(p.h + 55) % 360} 85% 58%)`} /></linearGradient>)}</defs>
      <circle cx="55" cy="55" r={R} fill="none" stroke="var(--surface2)" strokeWidth="14" />
      {total > 0 && parts.map((p) => { const len = (p.cents / total) * C; const el = <circle key={p.category} cx="55" cy="55" r={R} fill="none" stroke={`url(#dg-${p.h})`} strokeWidth="14" strokeDasharray={`${Math.max(len - 1.5, 0)} ${C}`} strokeDashoffset={-off} transform="rotate(-90 55 55)" />; off += len; return el; })}
    </svg>
  );
}

export default function Expenses() {
  const { me, lang } = useApp(); const t = useT(); const [toast, show] = useToast(); const km = lang === 'km'; const L = (en, kh) => (km ? kh : en);
  const [store, setStore] = useState(String(me.store_id)); const [month, setMonth] = useState(todayISO().slice(0, 7));
  const [rkey, setRkey] = useState('month'); const [custom, setCustom] = useState({ from: addDays(todayISO(), -6), to: todayISO() }); const rng = rangeOf(rkey, month, custom);
  const [data, setData] = useState(null); const [cats, setCats] = useState([]); const [err, setErr] = useState('');
  const [f, setF] = useState({ date: todayISO(), category: '', sub: '', method: 'bank', paid_by: me.name || '', amount: '', currency: 'USD', note: '', photos: [] }); const [view, setView] = useState(null); const [openRow, setOpenRow] = useState(null); const [editId, setEditId] = useState(null); const [ebusy, setEbusy] = useState(false);
  const [payers, setPayers] = useState([]); const [byOpen, setByOpen] = useState(false); const [allCats, setAllCats] = useState(false);
  const upRef = useRef(null); const camRef = useRef(null);
  const addFiles = async (files) => { const arr = await shrinkAll(files); if (arr.length) setF((x) => ({ ...x, photos: [...x.photos, ...arr].slice(0, MAX_PHOTOS) })); };
  const showPhoto = async (r) => { try { { const d = await api.get(`/expenses/${r.id}/photo`); setView([d.photo, d.photo2, d.photo3].filter(Boolean)); }; } catch (x) { setErr(x.message); } };
  const canAll = me.perms.includes('dashboard.all_stores');
  const load = () => api.get(`/expenses${qs(rkey === 'month' ? { store_id: store, month } : { store_id: store, from: rng.from, to: rng.to })}`).then(setData).catch((e) => setErr(e.message));
  useEffect(() => { if (rkey === 'custom' && !(rng.from && rng.to && rng.from <= rng.to)) return; load(); }, [store, month, rkey, rng.from, rng.to]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { api.get(`/expense-payers${qs({ store_id: store === 'all' ? me.store_id : store })}`).then((p) => setPayers(p.map((x) => x.name))).catch(() => setPayers([])); }, [store]);
  useEffect(() => { api.get('/expense-categories').then((c) => { setCats(c); setF((x) => ({ ...x, category: x.category || c[0]?.name || '' })); }); }, []);
  const add = async (e) => {
    e.preventDefault(); setErr('');
    try { await api.post('/expenses', { ...f, store_id: store === 'all' ? me.store_id : Number(store) }); setF({ ...f, amount: '', note: '', sub: '', photos: [] }); show(L('Saved', 'បានរក្សាទុក')); load(); } catch (x) { setErr(x.message); }
  };
  const saveEdit = async (r, patch) => { setEbusy(true); setErr(''); try { await api.post(`/expenses/${r.id}/edit`, patch); setEditId(null); load(); show(L('Saved', 'បានរក្សាទុក')); } catch (x) { setErr(x.message); } setEbusy(false); };
  const del = async (r) => { if (!window.confirm(`Delete this ${r.category} expense of ${usd(r.amount_cents)}?`)) return; try { await api.post(`/expenses/${r.id}/delete`); load(); } catch (x) { setErr(x.message); } };

  const names = cats.map((c) => c.name);
  const byCat = (data?.by_category || []).map((c) => ({ ...c, h: hueFor(c.category, names) }));
  const total = data?.total_cents || 0;
  const top = byCat[0];
  const noInvoice = (data?.rows || []).filter((r) => !r.has_photo).length;
  const fmtD = (d) => new Date(`${d}T00:00:00`).toLocaleDateString(km ? 'km-KH' : 'en', { day: 'numeric', month: 'short', year: 'numeric' });
  const monthLabel = rkey === 'month' ? (() => { const [y, m] = month.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleString(km ? 'km-KH' : 'en', { month: 'long', year: 'numeric' }); })()
    : rkey === 'year' ? rng.from.slice(0, 4) : (rng.from && rng.to ? (rng.from === rng.to ? fmtD(rng.from) : `${fmtD(rng.from)} – ${fmtD(rng.to)}`) : L('Pick dates', 'ជ្រើសកាលបរិច្ឆេទ'));
  const rName = (RANGES.find((x) => x[0] === rkey) || RANGES[3]); const period = km ? rName[2] : ({ today: 'today', yesterday: 'yesterday', week: 'this week', month: 'this month', lastmonth: 'last month', year: 'this year', custom: 'in these dates' })[rkey];

  return (
    <div className="xp">
      <div className="xp-head">
        <Choice value={store} onChange={(v) => setStore(String(v))} label="Shop" options={[...(canAll ? [{ value: 'all', label: t('all_stores') }] : []), ...me.stores.filter((s) => s.kind !== 'warehouse').map((s) => ({ value: s.id, label: s.name }))]} />
      </div>
      <div className="xp-grid">
        <div className="xp-main">
          <div className="xp-month">
          {rkey === 'month' && <button className="xp-arrow" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}><NavIcon k="chevL" /></button>}
          <h1>{monthLabel}</h1>
          {rkey === 'month' && <button className="xp-arrow" aria-label="Next month" onClick={() => setMonth(shiftMonth(month, 1))}><NavIcon k="chevR" /></button>}
        </div>
      <div className="xp-ranges">
        <div className="xp-seg"><svg className="xp-segico" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="3" /><path d="M3.5 10h17M8 3v4M16 3v4" /></svg><Choice small value={rkey} onChange={(v) => { const k = String(v); if (k === 'month' && rkey !== 'month') setMonth(todayISO().slice(0, 7)); setRkey(k); }} label="Period" options={RANGES.map(([k, en, kh]) => ({ value: k, label: km ? kh : en }))} /></div>
        {rkey === 'custom' && <div className="row xp-custom"><span className="muted small">{L('From', 'ពី')}</span><input type="date" value={custom.from} max={custom.to} onChange={(e) => setCustom({ ...custom, from: e.target.value })} aria-label="From" /><span className="muted small">{L('To', 'ដល់')}</span><input type="date" value={custom.to} min={custom.from} onChange={(e) => setCustom({ ...custom, to: e.target.value })} aria-label="To" /></div>}
      </div>
          <div className="xp-cards">
            <div className="xp-card"><div className="muted small">{L(`Spent ${period}`, `ចំណាយ ${period}`)}</div><div className="xp-big">{usd(total)}</div><div className="muted small">{data ? `${data.rows.length} ${L('expenses', 'ចំណាយ')}` : ''}</div></div>
            <div className="xp-card"><div className="muted small">{L('Biggest category', 'ប្រភេទធំជាងគេ')}</div>{top ? <><div className="xp-big" style={{ fontSize: 22 }}>{catLabel(top.category, km)}</div><div className="muted small">{usd(top.cents)} · {total ? Math.round((top.cents / total) * 100) : 0}%</div></> : <div className="muted">—</div>}</div>
            <div className="xp-card"><div className="muted small">{L('Without invoice', 'គ្មានវិក្កយបត្រ')}</div><div className="xp-big" style={noInvoice ? { color: 'var(--warn)' } : null}>{noInvoice}</div><div className="muted small">{L('expenses with no photo', 'ចំណាយគ្មានរូបថត')}</div></div>
          </div>

          <div className="xp-card">
            <h3 className="xp-title">{L('By category', 'តាមប្រភេទ')}</h3>
            {byCat.length ? (
              <div className="xp-cat">
                <div className="xp-donut"><Donut parts={byCat} total={total} /><div className="xp-donut-mid"><span className="muted small">{L('Total spent', 'សរុបចំណាយ')}</span><b>{usd(total)}</b></div></div>
                <div className="xp-bars">
                  {byCat.map((c) => { const pct = total ? (c.cents / total) * 100 : 0; return (
                    <div className="xp-bar" key={c.category}>
                      <span className="ico" style={{ '--h': c.h }}><NavIcon k={iconFor(c.category)} /></span>
                      <div className="xp-barbody"><div className="xp-barline"><b>{catLabel(c.category, km)}</b><span className="num">{usd(c.cents)}</span></div><div className="xp-track"><i style={{ width: `${Math.max(pct, 2)}%`, background: `linear-gradient(90deg, hsl(${c.h} 75% 55%), hsl(${(c.h + 55) % 360} 85% 58%))` }} /></div></div>
                      <span className="muted small xp-pct">{Math.round(pct)}%</span>
                    </div>); })}
                </div>
              </div>
            ) : <p className="muted">{L('No expenses in this period.', 'គ្មានចំណាយក្នុងអំឡុងពេលនេះទេ។')}</p>}
          </div>

          <div className="xp-card">
            <h3 className="xp-title">{L('Expenses', 'ចំណាយ')}</h3>
            {data && data.rows.map((r) => (
              <React.Fragment key={r.id}>
              <div className={`xp-row tap${openRow === r.id ? ' open' : ''}`} role="button" tabIndex={0} aria-expanded={openRow === r.id} onClick={() => setOpenRow(openRow === r.id ? null : r.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpenRow(openRow === r.id ? null : r.id); } }}>
                <span className="ico" style={{ '--h': hueFor(r.category, names) }}><NavIcon k={iconFor(r.category)} /></span>
                <div className="xp-rowmain"><b>{catLabel(r.category, km)}{r.sub_category ? <span className="muted" style={{ fontWeight: 400 }}> · {r.sub_category}</span> : null}</b>{r.note ? <span className="xp-sep"> | </span> : null}{r.note ? <span className="xp-note">{r.note}</span> : null}<div className="muted small">{[r.pay_method ? { bank: L('Bank', 'ធនាគារ'), cash: L('Cash', 'សាច់ប្រាក់'), card: L('Card', 'កាត') }[r.pay_method] : null, r.paid_by ? `${L('Paid by', 'បង់ដោយ')} ${r.paid_by}` : (r.created_by_name || null), r.input_currency === 'KHR' ? `${Math.round(r.input_amount).toLocaleString()} ៛` : null].filter(Boolean).join(' · ')}</div></div>
                <span className="xp-date-col muted small" title={r.date}>{shortDate(r.date)}</span>
                <div className="xp-amtcol"><b className="num">{usd(r.amount_cents)}</b><div className="xp-subline"><span className="xp-date-m muted small">{shortDate(r.date)}</span>
                {r.has_photo ? <button className="xp-ibtn" title={L('View invoice', 'មើលវិក្កយបត្រ')} aria-label="View invoice" onClick={(e) => { e.stopPropagation(); showPhoto(r); }}><NavIcon k="image" /></button> : <span className="xp-ibtn off" title={L('No invoice', 'គ្មានវិក្កយបត្រ')}><NavIcon k="image" /></span>}</div></div>
              </div>
              {openRow === r.id && (editId === r.id ? <EditRecord kind="expense" row={r} cats={cats} payers={payers} L={L} busy={ebusy} onSave={(patch) => saveEdit(r, patch)} onCancel={() => setEditId(null)} /> : <div className="xp-actions">{FEATURES.editRecords && <button type="button" className="chip" onClick={() => setEditId(r.id)}><NavIcon k="edit" />{L('Edit', 'កែ')}</button>}<button type="button" className="xp-delbtn" onClick={() => del(r)}><NavIcon k="trash" />{L('Delete', 'លុប')}</button></div>)}
              </React.Fragment>
            ))}
            {data && !data.rows.length && <p className="muted">{L('No expenses in this period.', 'គ្មានចំណាយក្នុងអំឡុងពេលនេះទេ។')}</p>}
          </div>
        </div>

        <form className="xp-card xp-add" onSubmit={add}>
          <div className="xp-titlerow"><h3 className="xp-title">{L('Add expense', 'បន្ថែមចំណាយ')}</h3><input type="date" className="xp-date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} aria-label="Date" /></div>
          <div className="xp-amount">
            <span className="xp-cur">{f.currency === 'KHR' ? '៛' : '$'}</span>
            <MoneyInput placeholder="0.00" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} aria-label="Amount" />
            <Choice small value={f.currency} onChange={(v) => setF({ ...f, currency: String(v) })} label="Currency" options={[{ value: 'USD', label: 'USD $' }, { value: 'KHR', label: '៛ Riel' }]} />
          </div>
          <div className={`xp-tiles${allCats ? ' all' : ''}`} role="radiogroup" aria-label="Category">
            {cats.map((c, i) => { const on = f.category === c.name; return (
              <button type="button" key={c.id ?? c.name} role="radio" aria-checked={on} className={`xp-tile${on ? ' on' : ''}${i >= 6 && !on ? ' xp-extra' : ''}`} onClick={() => setF({ ...f, category: c.name, sub: '' })}>
                <span className="ico" style={{ '--h': hueFor(c.name, names) }}><NavIcon k={iconFor(c.name)} /></span>{catLabel(c.name, km)}
              </button>); })}
          </div>
          {cats.length > 6 && <button type="button" className="xp-more" onClick={() => setAllCats(!allCats)}>{allCats ? L('Fewer categories', 'ប្រភេទតិចជាង') : L(`More categories (${cats.length - 6})`, `ប្រភេទផ្សេងទៀត (${cats.length - 6})`)}<span className="ico" style={{ '--h': 260 }}><NavIcon k={allCats ? 'up' : 'down'} /></span></button>}
          {(cats.find((c) => c.name === f.category)?.subs || []).length > 0 && (
            <div className="xp-sub"><span className="muted small"><Ic k="arrowR" h={210} s={16} />{catLabel(f.category, km)}</span>
              <Choice small value={f.sub} onChange={(v) => setF({ ...f, sub: String(v) })} label="Sub-category" max={30} options={[{ value: '', label: L('None', 'គ្មាន') }, ...cats.find((c) => c.name === f.category).subs.map((x) => { const si = SUB_ICON[String(x).toLowerCase()]; return { value: x, label: x, icon: si && si[0], h: si && si[1] }; })]} />
            </div>
          )}
          <div className="xp-payrow">
            <div className="xp-paycol"><span className="muted small">{L('Paid with', 'បង់ដោយ')}</span>
              <Choice small value={f.method} onChange={(v) => setF({ ...f, method: String(v) })} label="Paid with" options={[{ value: 'bank', label: L('Bank', 'ធនាគារ') }, { value: 'cash', label: L('Cash', 'សាច់ប្រាក់') }, { value: 'card', label: L('Card', 'កាត') }]} />
            </div>
            <div className="xp-paycol xp-by"><span className="muted small">{L('Paid by', 'អ្នកបង់')}</span>
              <button type="button" className="chip on xp-byname" aria-haspopup="listbox" aria-expanded={byOpen} onClick={() => setByOpen(!byOpen)}>{f.paid_by || me.name}<span className="xp-bycaret"><NavIcon k="down" /></span></button>
              {byOpen && <div className="xp-bymenu" role="listbox">{[...new Set([me.name, ...payers].filter(Boolean))].map((n) => <button type="button" key={n} role="option" aria-selected={n === f.paid_by} className={n === f.paid_by ? 'on' : ''} onClick={() => { setF({ ...f, paid_by: n }); setByOpen(false); }}>{n}</button>)}</div>}
            </div>
          </div>
          <div className="xp-two">
            <input placeholder={L('Add a note (optional)', 'កំណត់ចំណាំ (ជាជម្រើស)')} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
          </div>
          {f.photos.length > 0 && <div className="xp-thumbs" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{f.photos.map((p, i) => <div key={i} className="xp-thumb"><img src={p} alt="Invoice" /><button type="button" className="xp-ibtn" aria-label="Remove photo" onClick={() => setF({ ...f, photos: f.photos.filter((_, j) => j !== i) })}><Ic k="x" h={8} s={18} /></button></div>)}<span className="muted small">{f.photos.length} {L('photo(s) added', 'រូបបានភ្ជាប់')}</span></div>}
          {store === 'all' && <p className="muted small">New expenses are added to your current store ({me.stores.find((s) => s.id === me.store_id)?.name}).</p>}
          {err && <div className="error">{err}</div>}
          <div className="xp-savebar">
          <div className="xp-inv">
            <button type="button" className="xp-up" onClick={() => upRef.current && upRef.current.click()}><span className="ico" style={{ '--h': 200 }}><NavIcon k="upload" /></span>{f.photos.length ? L('Add more photos', 'បន្ថែមរូបទៀត') : L('Upload photos (invoice + bank)', 'ផ្ទុករូប (វិក្កយបត្រ + ធនាគារ)')}</button>
            <button type="button" className="xp-up" onClick={() => camRef.current && camRef.current.click()}><span className="ico" style={{ '--h': 150 }}><NavIcon k="camera" /></span>{L('Take photo', 'ថតរូប')}</button>
            <input ref={upRef} type="file" accept="image/*" multiple style={{ display: 'none' }} onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
            <input ref={camRef} type="file" accept="image/*" capture="environment" style={{ display: 'none' }} onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
          </div>
          <button className="btn primary xp-save">{L('Save expense', 'រក្សាទុកចំណាយ')}</button>
          </div>
        </form>
      </div>
      {view && <div className="modal-bg" onClick={() => setView(null)}><div className="modal" style={{ maxWidth: 720 }}>{view.map((src, i) => <img key={i} src={src} alt="Invoice" style={{ width: '100%', maxHeight: '78vh', objectFit: 'contain', borderRadius: 8, marginBottom: 8 }} />)}<button className="btn" style={{ marginTop: 10 }} onClick={() => setView(null)}>Close</button></div></div>}
      {toast}
    </div>
  );
}
