import React, { useEffect, useRef, useState } from 'react';
import { api, qs } from '../api.js';
import EditRecord from './EditRecord.jsx';
import { FEATURES } from '../features.js';
import { useApp, useT, useToast, Choice, NavIcon, MoneyInput, shortDate } from '../ui.jsx';
import { usd, todayISO } from '../format.js';
import { shrinkAll, MAX_PHOTOS } from './photos.js';
import { Donut, RANGES, rangeOf, addDays } from './Expenses.jsx';

// One entry per paper receipt. Same look as Expenses so people already know it.
const METHOD = { bank: { icon: 'building', h: 215, en: 'Bank', kh: 'ធនាគារ' }, cash: { icon: 'payroll', h: 130, en: 'Cash', kh: 'សាច់ប្រាក់' }, card: { icon: 'tag', h: 30, en: 'Card', kh: 'កាត' }, other: { icon: 'dots', h: 260, en: 'Other', kh: 'ផ្សេងៗ' } };
const shiftMonth = (m, d) => { const [y, mo] = m.split('-').map(Number); const x = new Date(y, mo - 1 + d, 1); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`; };


const WARN = {
  dup: ['Same shop, day and amount already added', 'មានចំណូលដូចគ្នា (ហាង ថ្ងៃ និងចំនួន) បានបន្ថែមរួចហើយ'],
  date_differs: ['Invoice date is not the day it was posted', 'កាលបរិច្ឆេទវិក្កយបត្រខុសពីថ្ងៃបានផ្ញើ'],
  deposit: ['Deposit: the balance is not counted yet', 'ប្រាក់កក់៖ សមតុល្យមិនទាន់រាប់ទេ'],
  no_amount: ['Could not read the amount. Type it in.', 'មិនអាចអានចំនួនទឹកប្រាក់បានទេ។ សូមវាយបញ្ចូល។'],
  mismatch: ['Invoice and transfer amounts differ', 'ចំនួនលើវិក្កយបត្រ និងការផ្ទេរប្រាក់ខុសគ្នា'],
};

// Invoices the Telegram bot read from the shop groups. Nothing is added until a manager or owner approves.
function Pending({ store, L, onView, onChanged }) {
  const { me } = useApp(); const [rows, setRows] = useState(null); const [err, setErr] = useState(''); const [from, setFrom] = useState(''); const [to, setTo] = useState('');
  const [vals, setVals] = useState({}); const [busy, setBusy] = useState(false); const [note, setNote] = useState('');
  const load = () => api.get(`/income-pending${qs({ store_id: store })}`).then((d) => { setRows(d.rows); window.dispatchEvent(new Event('af-pending-changed')); }).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, [store]); // eslint-disable-line react-hooks/exhaustive-deps
  const val = (r) => ({ amount: String((vals[r.id] && vals[r.id].amount) ?? (r.amount_cents ? r.amount_cents / 100 : '')), date: (vals[r.id] && vals[r.id].date) || r.date || todayISO(), answered: (vals[r.id] && vals[r.id].answered) || {}, typed: !!(vals[r.id] && vals[r.id].typed) });
  const set = (r, patch) => setVals((v) => ({ ...v, [r.id]: { ...val(r), ...patch } }));
  const ready = (r) => { const v = val(r); const typed = !!(vals[r.id] && vals[r.id].typed); return Number(v.amount) > 0 && (r.questions || []).every((q, i) => v.answered[i] || (typed && q.field === 'amount')); };
  const shown = (rows || []).filter((r) => (!from || (val(r).date >= from)) && (!to || (val(r).date <= to)));
  const approve = async (r) => { const v = val(r); setErr(''); try { await api.post(`/income-pending/${r.id}/approve`, { amount: Number(v.amount), date: v.date }); await load(); onChanged(); } catch (x) { setErr(x.message); } };
  const reject = async (r) => { if (!window.confirm(L('Reject this invoice? The photos are deleted.', 'បដិសេធវិក្កយបត្រនេះ? រូបថតនឹងត្រូវលុប។'))) return; try { await api.post(`/income-pending/${r.id}/reject`); await load(); } catch (x) { setErr(x.message); } };
  const photos = async (r) => { try { onView((await api.get(`/income-pending/${r.id}/photos`)).photos); } catch (x) { setErr(x.message); } };
  const okRows = shown.filter((r) => ready(r) && !(r.warnings || []).includes('dup'));
  const approveAll = async () => {
    if (!okRows.length || !window.confirm(L(`Approve ${okRows.length} invoice(s) as read? Total ${usd(okRows.reduce((a, r) => a + Math.round(Number(val(r).amount) * 100), 0))}`, `អនុម័តវិក្កយបត្រ ${okRows.length}? សរុប ${usd(okRows.reduce((a, r) => a + Math.round(Number(val(r).amount) * 100), 0))}`))) return;
    setBusy(true); setErr(''); setNote(''); let n = 0;
    try { for (const r of okRows) { const v = val(r); await api.post(`/income-pending/${r.id}/approve`, { amount: Number(v.amount), date: v.date }); n += 1; } } catch (x) { setErr(x.message); }
    setBusy(false); setNote(L(`Approved ${n}. ${shown.length - n} still need a look.`, `បានអនុម័ត ${n}។ នៅសល់ ${shown.length - n} ត្រូវពិនិត្យ។`)); await load(); onChanged();
  };
  if (rows === null) return err ? <div className="error">{err}</div> : null;
  if (!rows.length) return null;
  return (
    <div className="xp-card xp-pending">
      <div className="xp-titlerow"><h3 className="xp-title">{L('Waiting for approval', 'រង់ចាំការអនុម័ត')} <span className="xp-pcount">{rows.length}</span></h3></div>
      <div className="row xp-prange"><span className="muted small">{L('From', 'ពី')}</span><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From" /><span className="muted small">{L('To', 'ដល់')}</span><input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To" />
        {(from || to) && <button className="btn" onClick={() => { setFrom(''); setTo(''); }}>{L('All dates', 'ទាំងអស់')}</button>}
        <span className="grow" /><button className="btn primary" disabled={busy || !okRows.length} onClick={approveAll}>{L('Approve all shown', 'អនុម័តទាំងអស់ដែលបង្ហាញ')} ({okRows.length})</button></div>
      {note && <p className="muted small">{note}</p>}
      {err && <div className="error">{err}</div>}
      {shown.map((r) => { const v = val(r); const sname = me.stores.find((x) => x.id === r.store_id)?.name || ''; return (
        <div className="xp-pcard" key={r.id}>
          <div className="xp-phead"><b>{sname}</b><span className="muted small">{r.date}{r.msg_time ? ` ${r.msg_time}` : ''}{r.msg_date && r.msg_date !== r.date ? ` · ${L('posted', 'ផ្ញើ')} ${r.msg_date}` : ''}{r.receipt_no_read ? ` · #${r.receipt_no_read}` : ''}</span>
            <span className="grow" /><button className="xp-up" onClick={() => photos(r)}><span className="ico" style={{ '--h': 200 }}><NavIcon k="image" /></span>{L('Photos', 'រូបថត')} ({r.photo_count})</button></div>
          {(r.warnings || []).map((w) => <div className="xp-warn small" key={w}>{(WARN[w] ? L(...WARN[w]) : w)}{w === 'deposit' && r.total_cents ? ` · ${L('total', 'សរុប')} ${usd(r.total_cents)}` : ''}</div>)}
          {(r.questions || []).map((q, i) => (
            <div className="xp-q" key={i}><div className="small"><b>{L(q.text_en, q.text_km || q.text_en)}</b></div>
              <Choice small value={v.answered[i] ? String(v.answered[i]) : ''} label="Answer" onChange={(x) => set(r, { answered: { ...v.answered, [i]: String(x) }, ...(q.field === 'date' ? { date: String(x) } : { amount: String(x) }) })} options={[...q.options, ...(q.field === 'amount' && q.options.length > 1 ? [{ value: Math.round(q.options.reduce((a, o) => a + Number(o.value) * 100, 0)) / 100, label: `${usd(Math.round(q.options.reduce((a, o) => a + Number(o.value) * 100, 0)))} · ${L('both added together', 'បូកទាំងពីរ')}` }] : [])].map((o) => ({ value: String(o.value), label: o.label }))} /></div>
          ))}
          <div className="row xp-pedit"><span className="muted">$</span><MoneyInput value={v.amount} onChange={(e) => set(r, { amount: e.target.value, typed: true })} aria-label="Amount" style={{ width: 120 }} /><input type="date" value={v.date} onChange={(e) => set(r, { date: e.target.value })} aria-label="Date" />
            <span className="grow" /><button className="btn danger" onClick={() => reject(r)}>{L('Reject', 'បដិសេធ')}</button><button className="btn primary" disabled={!ready(r)} onClick={() => approve(r)}>{L('Approve', 'អនុម័ត')}</button></div>
        </div>); })}
      {!shown.length && <p className="muted">{L('Nothing waiting in these dates.', 'គ្មានអ្វីរង់ចាំក្នុងកាលបរិច្ឆេទទាំងនេះទេ។')}</p>}
    </div>
  );
}

export default function Income() {
  const { me, lang } = useApp(); const t = useT(); const [toast, show] = useToast(); const km = lang === 'km'; const L = (en, kh) => (km ? kh : en);
  const [store, setStore] = useState(String(me.store_id)); const [month, setMonth] = useState(todayISO().slice(0, 7));
  const [data, setData] = useState(null); const [err, setErr] = useState(''); const [view, setView] = useState(null); const [similar, setSimilar] = useState(null);
  const [rkey, setRkey] = useState('month'); const [custom, setCustom] = useState({ from: addDays(todayISO(), -6), to: todayISO() }); const rng = rangeOf(rkey, month, custom);
  const [openRow, setOpenRow] = useState(null); const [editId, setEditId] = useState(null); const [ebusy, setEbusy] = useState(false); const [f, setF] = useState({ date: todayISO(), receipt_no: '', method: 'cash', amount: '', currency: 'USD', note: '', photos: [] });
  const upRef = useRef(null); const camRef = useRef(null);
  const canApprove = me.perms.includes('income.approve'); const canAll = me.perms.includes('dashboard.all_stores'); const canDel = me.perms.includes('expenses.manage');
  const addFiles = async (files) => { const arr = await shrinkAll(files); if (arr.length) setF((x) => ({ ...x, photos: [...x.photos, ...arr].slice(0, MAX_PHOTOS) })); };
  const load = () => api.get(`/income${qs(rkey === 'month' ? { store_id: store, month } : { store_id: store, from: rng.from, to: rng.to })}`).then(setData).catch((e) => setErr(e.message));
  useEffect(() => { if (rkey === 'custom' && !(rng.from && rng.to && rng.from <= rng.to)) return; load(); }, [store, month, rkey, rng.from, rng.to]); // eslint-disable-line react-hooks/exhaustive-deps
  const add = async (e, confirm = false) => {
    if (e) e.preventDefault(); setErr('');
    try {
      const r = await api.post('/income', { ...f, confirm, store_id: store === 'all' ? me.store_id : Number(store) });
      if (r.needs_confirm) { setSimilar(r.similar); return; }
      setSimilar(null); setF({ ...f, receipt_no: '', amount: '', note: '', photos: [] }); show(L('Saved', 'បានរក្សាទុក')); load();
    } catch (x) { setErr(x.message); }
  };
  const saveEdit = async (r, patch) => { setEbusy(true); setErr(''); try { await api.post(`/income/${r.id}/edit`, patch); setEditId(null); load(); show(L('Saved', 'បានរក្សាទុក')); } catch (x) { setErr(x.message); } setEbusy(false); };
  const del = async (r) => { if (!window.confirm(`Delete ${r.receipt_no || L('this sale', 'ការលក់នេះ')} (${usd(r.amount_cents)})?`)) return; try { await api.post(`/income/${r.id}/delete`); load(); } catch (x) { setErr(x.message); } };
  const showPhoto = async (r) => { try { const d = await api.get(`/income/${r.id}/photo`); setView([d.photo, d.photo2, d.photo3].filter(Boolean)); } catch (x) { setErr(x.message); } };

  const total = data?.total_cents || 0; const rows = data?.rows || [];
  const today = rows.filter((r) => r.date === todayISO()).reduce((a, r) => a + r.amount_cents, 0);
  const parts = (data?.by_method || []).map((m) => ({ category: m.method, cents: m.cents, h: (METHOD[m.method] || METHOD.other).h }));
  const mName = (k) => { const m = METHOD[k] || METHOD.other; return L(m.en, m.kh); };
  const fmtD = (d) => new Date(`${d}T00:00:00`).toLocaleDateString(km ? 'km-KH' : 'en', { day: 'numeric', month: 'short', year: 'numeric' });
  const monthLabel = rkey === 'month' ? (() => { const [y, m] = month.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleString(km ? 'km-KH' : 'en', { month: 'long', year: 'numeric' }); })()
    : rkey === 'year' ? rng.from.slice(0, 4) : (rng.from && rng.to ? (rng.from === rng.to ? fmtD(rng.from) : `${fmtD(rng.from)} – ${fmtD(rng.to)}`) : L('Pick dates', 'ជ្រើសកាលបរិច្ឆេទ'));
  const rName = (RANGES.find((x) => x[0] === rkey) || RANGES[3]); const period = km ? rName[2] : ({ today: 'today', yesterday: 'yesterday', week: 'this week', month: 'this month', lastmonth: 'last month', year: 'this year', custom: 'in these dates' })[rkey];
  const todayIn = rng.from <= todayISO() && todayISO() <= rng.to;

  return (
    <div className="xp">
      <div className="xp-head">
        <Choice value={store} onChange={(v) => setStore(String(v))} label="Shop" options={[...(canAll ? [{ value: 'all', label: t('all_stores') }] : []), ...me.stores.filter((s) => s.kind !== 'warehouse').map((s) => ({ value: s.id, label: s.name }))]} />
      </div>

      {canApprove && <Pending store={store} L={L} onView={setView} onChanged={() => { load(); }} />}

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
            <div className="xp-card"><div className="muted small">{L(`Income ${period}`, `ចំណូល ${period}`)}</div><div className="xp-big">{usd(total)}</div><div className="muted small">{data ? `${rows.length} ${L('receipts', 'វិក្កយបត្រ')}` : ''}</div></div>
            {data && data.net_cents != null && <div className="xp-card"><div className="muted small">{L(`Net income ${period}`, `ចំណូលសុទ្ធ ${period}`)}</div><div className="xp-big" style={{ color: data.net_cents < 0 ? '#c0392b' : undefined }}>{usd(data.net_cents)}</div><div className="muted small">{L('Income', 'ចំណូល')} {usd(total)} − {L('expenses', 'ចំណាយ')} {usd(data.expense_cents)}</div></div>}
            <div className="xp-card"><div className="muted small">{L('Today', 'ថ្ងៃនេះ')}</div><div className="xp-big">{todayIn ? usd(today) : '—'}</div><div className="muted small">{todayIn ? `${rows.filter((r) => r.date === todayISO()).length} ${L('receipts', 'វិក្កយបត្រ')}` : L('not in this period', 'មិនស្ថិតក្នុងអំឡុងពេលនេះ')}</div></div>
          </div>

          {data && data.shops && data.shops.length > 1 && <div className="xp-card">
            <h3 className="xp-title">{L('Net income by shop', 'ចំណូលសុទ្ធតាមហាង')}</h3>
            {data.shops.map((s) => <div className="xp-netrow" key={s.store_id}><b>{s.name}</b><span className="muted small">{L('Income', 'ចំណូល')} {usd(s.income_cents)} − {L('expenses', 'ចំណាយ')} {usd(s.expense_cents)}</span><b className="num" style={{ color: s.net_cents < 0 ? '#c0392b' : '#1e8e5a' }}>{usd(s.net_cents)}</b></div>)}
          </div>}
          <div className="xp-card">
            <h3 className="xp-title">{L('By payment', 'តាមការបង់ប្រាក់')}</h3>
            {parts.length ? (
              <div className="xp-cat">
                <div className="xp-donut"><Donut parts={parts} total={total} /><div className="xp-donut-mid"><span className="muted small">{L('Total income', 'ចំណូលសរុប')}</span><b>{usd(total)}</b></div></div>
                <div className="xp-bars">
                  {parts.map((c) => { const pct = total ? (c.cents / total) * 100 : 0; return (
                    <div className="xp-bar" key={c.category}>
                      <span className="ico" style={{ '--h': c.h }}><NavIcon k={(METHOD[c.category] || METHOD.other).icon} /></span>
                      <div className="xp-barbody"><div className="xp-barline"><b>{mName(c.category)}</b><span className="num">{usd(c.cents)}</span></div><div className="xp-track"><i style={{ width: `${Math.max(pct, 2)}%`, background: `linear-gradient(90deg, hsl(${c.h} 75% 55%), hsl(${(c.h + 55) % 360} 85% 58%))` }} /></div></div>
                      <span className="muted small xp-pct">{Math.round(pct)}%</span>
                    </div>); })}
                </div>
              </div>
            ) : <p className="muted">{L('No income in this period.', 'គ្មានចំណូលក្នុងអំឡុងពេលនេះទេ។')}</p>}
          </div>

          <div className="xp-card">
            <h3 className="xp-title">{L('Receipts', 'វិក្កយបត្រ')}</h3>
            {rows.map((r) => (
              <React.Fragment key={r.id}>
              <div className={`xp-row tap${openRow === r.id ? ' open' : ''}`} role="button" tabIndex={0} aria-expanded={openRow === r.id} onClick={() => setOpenRow(openRow === r.id ? null : r.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpenRow(openRow === r.id ? null : r.id); } }}>
                <span className="ico" style={{ '--h': (METHOD[r.pay_method] || METHOD.other).h }}><NavIcon k={(METHOD[r.pay_method] || METHOD.other).icon} /></span>
                <div className="xp-rowmain"><b>{r.receipt_no || L('Sale', 'ការលក់')}</b>{r.note ? <span className="xp-sep"> | </span> : null}{r.note ? <span className="xp-note">{r.note}</span> : null}<div className="muted small">{[r.pay_method ? mName(r.pay_method) : null, r.created_by_name ? `${L('By', 'ដោយ')} ${r.created_by_name}` : null, r.input_currency === 'KHR' ? `${Math.round(r.input_amount).toLocaleString()} ៛` : null].filter(Boolean).join(' · ')}</div></div>
                <span className="xp-date-col muted small" title={r.date}>{shortDate(r.date)}{r.time ? <><br />{r.time}</> : null}</span>
                <div className="xp-amtcol"><b className="num">{usd(r.amount_cents)}</b><div className="xp-subline"><span className="xp-date-m muted small">{shortDate(r.date)}{r.time ? ` ${r.time}` : ''}</span>
                {r.has_photo ? <button className="xp-ibtn" title={L('View receipt', 'មើលវិក្កយបត្រ')} aria-label="View receipt" onClick={(e) => { e.stopPropagation(); showPhoto(r); }}><NavIcon k="image" /></button> : <span className="xp-ibtn off"><NavIcon k="image" /></span>}</div></div>
              </div>
              {openRow === r.id && canDel && (editId === r.id ? <EditRecord kind="income" row={r} L={L} busy={ebusy} onSave={(patch) => saveEdit(r, patch)} onCancel={() => setEditId(null)} /> : <div className="xp-actions">{FEATURES.editRecords && <button type="button" className="chip" onClick={() => setEditId(r.id)}><NavIcon k="edit" />{L('Edit', 'កែ')}</button>}<button type="button" className="xp-delbtn" onClick={() => del(r)}><NavIcon k="trash" />{L('Delete', 'លុប')}</button></div>)}
              </React.Fragment>
            ))}
            {data && !rows.length && <p className="muted">{L('No income in this period.', 'គ្មានចំណូលក្នុងអំឡុងពេលនេះទេ។')}</p>}
          </div>
        </div>

        <form className="xp-card xp-add" onSubmit={add}>
          <div className="xp-titlerow"><h3 className="xp-title">{L('Add income', 'បន្ថែមចំណូល')}</h3><input type="date" className="xp-date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} aria-label="Date" /></div>
          <div className="xp-amount">
            <span className="xp-cur">{f.currency === 'KHR' ? '៛' : '$'}</span>
            <MoneyInput placeholder="0.00" decimals={f.currency === 'KHR' ? 0 : 2} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} aria-label="Amount" />
            <Choice small value={f.currency} onChange={(v) => setF({ ...f, currency: String(v), amount: '' })} label="Currency" options={[{ value: 'USD', label: 'USD $' }, { value: 'KHR', label: '៛ Riel' }]} />
          </div>
          <div className="xp-paycol"><span className="muted small">{L('Paid with', 'បង់ដោយ')}</span>
            <Choice small value={f.method} onChange={(v) => setF({ ...f, method: String(v) })} label="Paid with" options={['bank', 'cash', 'card'].map((k) => ({ value: k, label: mName(k) }))} />
          </div>
          <div className="xp-two"><input placeholder={L('Product code (optional)', 'កូដផលិតផល (ជាជម្រើស)')} maxLength={40} value={f.receipt_no} onChange={(e) => setF({ ...f, receipt_no: e.target.value })} aria-label="Product code" /></div>
          <div className="xp-two"><input placeholder={L('Note, e.g. customer name (optional)', 'កំណត់ចំណាំ ឧ. ឈ្មោះអតិថិជន (ជាជម្រើស)')} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></div>
          {f.photos.length > 0 && <div className="xp-thumbs" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{f.photos.map((p, i) => <div key={i} className="xp-thumb"><img src={p} alt="Receipt" /><button type="button" className="xp-ibtn" aria-label="Remove photo" onClick={() => setF({ ...f, photos: f.photos.filter((_, j) => j !== i) })}><NavIcon k="x" /></button></div>)}<span className="muted small">{f.photos.length} {L('photo(s) added', 'រូបបានភ្ជាប់')}</span></div>}
          {store === 'all' && <p className="muted small">New entries are added to your current store ({me.stores.find((s) => s.id === me.store_id)?.name}).</p>}
          {similar && <div className="xp-warn"><b>{L('Looks like one already added', 'ហាក់ដូចជាបានបន្ថែមរួចហើយ')}</b><div className="small">{similar.date} · {usd(similar.amount_cents)}{similar.by ? ` · ${similar.by}` : ''}</div><div className="row" style={{ marginTop: 8 }}><button type="button" className="btn" onClick={() => add(null, true)}>{L('Add anyway', 'បន្ថែមដដែល')}</button><button type="button" className="btn" onClick={() => setSimilar(null)}>{L('Cancel', 'បោះបង់')}</button></div></div>}
          {err && <div className="error">{err}</div>}
          <div className="xp-savebar">
            <div className="xp-inv">
              <button type="button" className="xp-up" onClick={() => upRef.current && upRef.current.click()}><span className="ico" style={{ '--h': 200 }}><NavIcon k="upload" /></span>{f.photos.length ? L('Add more photos', 'បន្ថែមរូបទៀត') : L('Upload photos (receipt + bank)', 'ផ្ទុករូប (វិក្កយបត្រ + ធនាគារ)')}</button>
              <button type="button" className="xp-up" onClick={() => camRef.current && camRef.current.click()}><span className="ico" style={{ '--h': 150 }}><NavIcon k="camera" /></span>{L('Take photo', 'ថតរូប')}</button>
              <input ref={upRef} type="file" accept="image/*" multiple style={{ display: 'none' }} onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
              <input ref={camRef} type="file" accept="image/*" capture="environment" style={{ display: 'none' }} onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
            </div>
            <button className="btn primary xp-save">{L('Save income', 'រក្សាទុកចំណូល')}</button>
          </div>
        </form>
      </div>
      {view && <div className="modal-bg" onClick={() => setView(null)}><div className="modal" style={{ maxWidth: 720 }}>{view.map((src, i) => <img key={i} src={src} alt="Receipt" style={{ width: '100%', maxHeight: '78vh', objectFit: 'contain', borderRadius: 8, marginBottom: 8 }} />)}<button className="btn" style={{ marginTop: 10 }} onClick={() => setView(null)}>Close</button></div></div>}
      {toast}
    </div>
  );
}
