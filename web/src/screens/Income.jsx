import React, { useEffect, useRef, useState } from 'react';
import { api, qs } from '../api.js';
import { useApp, useT, useToast, Choice, NavIcon, MoneyInput } from '../ui.jsx';
import { usd, todayISO } from '../format.js';
import { Donut } from './Expenses.jsx';

// One entry per paper receipt. Same look as Expenses so people already know it.
const METHOD = { bank: { icon: 'building', h: 215, en: 'Bank', kh: 'ធនាគារ' }, cash: { icon: 'payroll', h: 130, en: 'Cash', kh: 'សាច់ប្រាក់' }, card: { icon: 'tag', h: 30, en: 'Card', kh: 'កាត' }, other: { icon: 'dots', h: 260, en: 'Other', kh: 'ផ្សេងៗ' } };
const shiftMonth = (m, d) => { const [y, mo] = m.split('-').map(Number); const x = new Date(y, mo - 1 + d, 1); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`; };

export default function Income() {
  const { me, lang } = useApp(); const t = useT(); const [toast, show] = useToast(); const km = lang === 'km'; const L = (en, kh) => (km ? kh : en);
  const [store, setStore] = useState(String(me.store_id)); const [month, setMonth] = useState(todayISO().slice(0, 7));
  const [data, setData] = useState(null); const [err, setErr] = useState(''); const [view, setView] = useState(null);
  const [f, setF] = useState({ date: todayISO(), receipt_no: '', method: 'cash', amount: '', currency: 'USD', note: '', photo: null });
  const upRef = useRef(null); const camRef = useRef(null);
  const canAll = me.perms.includes('dashboard.all_stores'); const canDel = me.perms.includes('expenses.manage');
  const pick = (file) => { if (!file) return; const r = new FileReader(); r.onload = () => { const img = new Image(); img.onload = () => { const k = Math.min(1, 1100 / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = img.width * k; c.height = img.height * k; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); setF((x) => ({ ...x, photo: c.toDataURL('image/jpeg', 0.6) })); }; img.src = r.result; }; r.readAsDataURL(file); };
  const load = () => api.get(`/income${qs({ store_id: store, month })}`).then(setData).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, [store, month]); // eslint-disable-line react-hooks/exhaustive-deps
  const add = async (e) => {
    e.preventDefault(); setErr('');
    try { await api.post('/income', { ...f, store_id: store === 'all' ? me.store_id : Number(store) }); setF({ ...f, receipt_no: '', amount: '', note: '', photo: null }); show(L('Saved', 'បានរក្សាទុក')); load(); } catch (x) { setErr(x.message); }
  };
  const del = async (r) => { if (!window.confirm(`Delete receipt ${r.receipt_no} (${usd(r.amount_cents)})?`)) return; try { await api.post(`/income/${r.id}/delete`); load(); } catch (x) { setErr(x.message); } };
  const showPhoto = async (r) => { try { setView((await api.get(`/income/${r.id}/photo`)).photo); } catch (x) { setErr(x.message); } };

  const total = data?.total_cents || 0; const rows = data?.rows || [];
  const today = rows.filter((r) => r.date === todayISO()).reduce((a, r) => a + r.amount_cents, 0);
  const parts = (data?.by_method || []).map((m) => ({ category: m.method, cents: m.cents, h: (METHOD[m.method] || METHOD.other).h }));
  const mName = (k) => { const m = METHOD[k] || METHOD.other; return L(m.en, m.kh); };
  const monthLabel = (() => { const [y, m] = month.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleString(km ? 'km-KH' : 'en', { month: 'long', year: 'numeric' }); })();

  return (
    <div className="xp">
      <div className="xp-head">
        <div className="xp-month">
          <button className="xp-arrow" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}>‹</button>
          <h1>{monthLabel}</h1>
          <button className="xp-arrow" aria-label="Next month" onClick={() => setMonth(shiftMonth(month, 1))}>›</button>
        </div>
        <Choice value={store} onChange={(v) => setStore(String(v))} label="Shop" options={[...(canAll ? [{ value: 'all', label: t('all_stores') }] : []), ...me.stores.filter((s) => s.kind !== 'warehouse').map((s) => ({ value: s.id, label: s.name }))]} />
      </div>

      <div className="xp-grid">
        <div className="xp-main">
          <div className="xp-cards">
            <div className="xp-card"><div className="muted small">{L('Income this month', 'ចំណូលខែនេះ')}</div><div className="xp-big">{usd(total)}</div><div className="muted small">{data ? `${rows.length} ${L('receipts', 'វិក្កយបត្រ')}` : ''}</div></div>
            <div className="xp-card"><div className="muted small">{L('Today', 'ថ្ងៃនេះ')}</div><div className="xp-big">{usd(today)}</div><div className="muted small">{rows.filter((r) => r.date === todayISO()).length} {L('receipts', 'វិក្កយបត្រ')}</div></div>
          </div>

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
            ) : <p className="muted">{L('No income entered this month.', 'មិនទាន់មានចំណូលក្នុងខែនេះទេ។')}</p>}
          </div>

          <div className="xp-card">
            <h3 className="xp-title">{L('Receipts', 'វិក្កយបត្រ')}</h3>
            {rows.map((r) => (
              <div className="xp-row" key={r.id}>
                <span className="ico" style={{ '--h': (METHOD[r.pay_method] || METHOD.other).h }}><NavIcon k={(METHOD[r.pay_method] || METHOD.other).icon} /></span>
                <div className="xp-rowmain"><b>{r.receipt_no}</b><div className="muted small">{r.date}{r.note ? ` · ${r.note}` : ''}{r.input_currency === 'KHR' ? ` · ${Math.round(r.input_amount).toLocaleString()} ៛` : ''}{r.pay_method ? ` · ${mName(r.pay_method)}` : ''}{r.created_by_name ? ` · ${r.created_by_name}` : ''}</div></div>
                <b className="num">{usd(r.amount_cents)}</b>
                {r.has_photo ? <button className="xp-ibtn" title={L('View receipt', 'មើលវិក្កយបត្រ')} aria-label="View receipt" onClick={() => showPhoto(r)}><NavIcon k="image" /></button> : <span className="xp-ibtn off"><NavIcon k="image" /></span>}
                {canDel && <button className="xp-ibtn" title="Delete" aria-label="Delete" onClick={() => del(r)}><NavIcon k="trash" /></button>}
              </div>
            ))}
            {data && !rows.length && <p className="muted">{L('No income entered this month.', 'មិនទាន់មានចំណូលក្នុងខែនេះទេ។')}</p>}
          </div>
        </div>

        <form className="xp-card xp-add" onSubmit={add}>
          <div className="xp-titlerow"><h3 className="xp-title">{L('Add income', 'បន្ថែមចំណូល')}</h3><input type="date" className="xp-date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} aria-label="Date" /></div>
          <div className="xp-amount">
            <span className="xp-cur">{f.currency === 'KHR' ? '៛' : '$'}</span>
            <MoneyInput placeholder="0.00" decimals={f.currency === 'KHR' ? 0 : 2} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} aria-label="Amount" />
            <Choice small value={f.currency} onChange={(v) => setF({ ...f, currency: String(v), amount: '' })} label="Currency" options={[{ value: 'USD', label: 'USD $' }, { value: 'KHR', label: '៛ Riel' }]} />
          </div>
          <div className="xp-two"><input placeholder={L('Receipt number', 'លេខវិក្កយបត្រ')} value={f.receipt_no} onChange={(e) => setF({ ...f, receipt_no: e.target.value })} aria-label="Receipt number" autoCapitalize="characters" autoComplete="off" /></div>
          <div className="xp-paycol"><span className="muted small">{L('Paid with', 'បង់ដោយ')}</span>
            <Choice small value={f.method} onChange={(v) => setF({ ...f, method: String(v) })} label="Paid with" options={['bank', 'cash', 'card'].map((k) => ({ value: k, label: mName(k) }))} />
          </div>
          <div className="xp-two"><input placeholder={L('Note, e.g. customer name (optional)', 'កំណត់ចំណាំ ឧ. ឈ្មោះអតិថិជន (ជាជម្រើស)')} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></div>
          {f.photo && <div className="xp-thumb"><img src={f.photo} alt="Receipt" /><span className="muted small">{L('Receipt photo added', 'បានភ្ជាប់រូបវិក្កយបត្រ')}</span><button type="button" className="xp-ibtn" aria-label="Remove photo" onClick={() => setF({ ...f, photo: null })}><NavIcon k="x" /></button></div>}
          {store === 'all' && <p className="muted small">New entries are added to your current store ({me.stores.find((s) => s.id === me.store_id)?.name}).</p>}
          {err && <div className="error">{err}</div>}
          <div className="xp-savebar">
            <div className="xp-inv">
              <button type="button" className="xp-up" onClick={() => upRef.current && upRef.current.click()}><span className="ico" style={{ '--h': 200 }}><NavIcon k="upload" /></span>{f.photo ? L('Change receipt', 'ប្តូរវិក្កយបត្រ') : L('Upload receipt', 'ផ្ទុកឡើងវិក្កយបត្រ')}</button>
              <button type="button" className="xp-up" onClick={() => camRef.current && camRef.current.click()}><span className="ico" style={{ '--h': 150 }}><NavIcon k="camera" /></span>{L('Take photo', 'ថតរូប')}</button>
              <input ref={upRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => { pick(e.target.files[0]); e.target.value = ''; }} />
              <input ref={camRef} type="file" accept="image/*" capture="environment" style={{ display: 'none' }} onChange={(e) => { pick(e.target.files[0]); e.target.value = ''; }} />
            </div>
            <button className="btn primary xp-save">{L('Save income', 'រក្សាទុកចំណូល')}</button>
          </div>
        </form>
      </div>
      {view && <div className="modal-bg" onClick={() => setView(null)}><div className="modal" style={{ maxWidth: 720 }}><img src={view} alt="Receipt" style={{ width: '100%', maxHeight: '78vh', objectFit: 'contain', borderRadius: 8 }} /><button className="btn" style={{ marginTop: 10 }} onClick={() => setView(null)}>Close</button></div></div>}
      {toast}
    </div>
  );
}
