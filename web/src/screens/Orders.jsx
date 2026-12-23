import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useApp, useToast, Modal, MoneyInput } from '../ui.jsx';
import { usd, todayISO } from '../format.js';

const fmtD = (d) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const num = (n) => Number(n || 0).toLocaleString('en-US');
const label = (code) => { const c = String(code); const colour = /BLACK$/.test(c) ? 'Black' : /NAVY$/.test(c) ? 'Navy' : ''; const kind = c.replace(/^CAM\d+/, '').replace(/(BLACK|NAVY)$/, ''); return { colour, kind }; };

function Bar({ pct, tone = 'var(--accent)' }) {
  return <div style={{ height: 10, borderRadius: 99, background: 'var(--line)', overflow: 'hidden' }}><div style={{ width: `${Math.max(0, Math.min(100, pct))}%`, height: '100%', background: tone, borderRadius: 99 }} /></div>;
}

function Grid({ title, g, L }) {
  const sizes = g.sizes; const rows = Object.entries(g.rows);
  const colTot = sizes.map((_, i) => rows.reduce((a, [, r]) => a + (r[i] || 0), 0)); const all = colTot.reduce((a, b) => a + b, 0);
  return (
    <div className="card tbl" style={{ marginBottom: 12, overflowX: 'auto' }}>
      <div className="row between wrap" style={{ marginBottom: 6 }}><b>{title}</b><b className="num">{num(all)} {L('pcs', 'ដុំ')}</b></div>
      <table>
        <thead><tr><th>{L('Fit', 'ប្រភេទ')}</th>{sizes.map((s) => <th key={s} className="right">{s}</th>)}</tr></thead>
        <tbody>
          {rows.map(([k, r]) => <tr key={k}><td><b>{k}</b></td>{sizes.map((s, i) => <td key={s} className="right num" style={{ color: r[i] ? undefined : 'var(--muted)' }}>{r[i] || '·'}</td>)}</tr>)}
          <tr><td><b>{L('Total', 'សរុប')}</b></td>{colTot.map((t, i) => <td key={i} className="right num"><b>{t}</b></td>)}</tr>
        </tbody>
      </table>
    </div>
  );
}

export default function Orders() {
  const { lang } = useApp(); const km = lang === 'km'; const L = (en, kh) => (km ? kh : en);
  const [d, setD] = useState(null); const [err, setErr] = useState(''); const [toast, show] = useToast();
  const [pay, setPay] = useState(null); const [dlv, setDlv] = useState(null); const [exp, setExp] = useState(null); const [busy, setBusy] = useState(false);
  const load = () => api.get('/orders').then(setD).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  if (!d) return <div>{err ? <div className="error">{err}</div> : null}</div>;
  const save = async (fn, ok) => { setBusy(true); setErr(''); try { await fn(); setPay(null); setDlv(null); setExp(null); await load(); show(ok); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  const del = async (o, kind, index) => { if (!window.confirm(kind === 'payment' ? L('Delete this payment entry?', 'លុបការបង់ប្រាក់នេះ?') : L('Delete this delivery entry?', 'លុបការទទួលទំនិញនេះ?'))) return; await save(() => api.post(`/orders/${o.id}/entries/delete`, { kind, index }), L('Deleted', 'បានលុប')); };
  return (
    <div>
      <div className="row between wrap"><h1>{L('Factory orders', 'ការបញ្ជាទិញរោងចក្រ')}</h1></div>
      <p className="muted small">{L('What was ordered from the factory, what has been paid, and what has arrived. Shown to managers and partners; only the owner records payments and deliveries.', 'អ្វីដែលបានបញ្ជាទិញពីរោងចក្រ អ្វីដែលបានបង់ និងអ្វីដែលបានមកដល់។ អ្នកគ្រប់គ្រង និងដៃគូអាចមើលបាន មានតែម្ចាស់ទេដែលកត់ត្រា។')}</p>
      {err && <div className="error">{err}</div>}
      {!d.rows.length && <div className="card muted">{L('No factory orders yet.', 'មិនទាន់មានការបញ្ជាទិញទេ។')}</div>}
      {d.rows.map((o) => {
        const recPct = o.ordered ? (o.received / o.ordered) * 100 : 0; const paidPct = o.total_cents ? (o.paid_cents / o.total_cents) * 100 : 0; const edit = o.can_edit;
        return (
          <div key={o.id} style={{ marginBottom: 28 }}>
            <div className="row between wrap" style={{ marginBottom: 8 }}>
              <div><h2 style={{ margin: 0 }}>{o.name} <span className="muted small" style={{ fontWeight: 400 }}>· {o.factory}</span></h2><div className="muted small">{L('Invoice', 'វិក្កយបត្រ')} {o.invoice_no} · {L('ordered', 'បញ្ជាទិញ')} {fmtD(o.order_date)}</div></div>
              {edit && <div className="row wrap"><button className="btn" onClick={() => setPay({ order: o, date: todayISO(), amount: '', ref: '', note: '' })}>{L('+ Payment', '+ ការបង់ប្រាក់')}</button><button className="btn primary" onClick={() => setDlv({ order: o, date: todayISO(), note: '', qty: {} })}>{L('+ Delivery received', '+ ទទួលទំនិញ')}</button></div>}
            </div>

            <div className="grid g4" style={{ marginBottom: 12 }}>
              <div className="card kpi"><div className="l">{L('Order total', 'តម្លៃសរុប')}</div><div className="v">{usd(o.total_cents)}</div><div className="muted small">{num(o.ordered)} {L('pieces', 'ដុំ')}</div></div>
              <div className="card kpi"><div className="l">{L('Paid so far', 'បានបង់')}</div><div className="v" style={{ color: 'var(--ok)' }}>{usd(o.paid_cents)}</div><Bar pct={paidPct} tone="var(--ok)" /></div>
              <div className="card kpi"><div className="l">{L('Balance to pay', 'នៅខ្វះត្រូវបង់')}</div><div className="v" style={{ color: o.balance_cents > 0 ? 'var(--warn)' : 'var(--ok)' }}>{usd(o.balance_cents)}</div><div className="muted small">{o.terms}</div></div>
              <div className="card kpi"><div className="l">{L('Received', 'បានទទួល')}</div><div className="v">{num(o.received)}<span className="muted small"> / {num(o.ordered)}</span></div><Bar pct={recPct} /></div>
            </div>

            <div className="card" style={{ marginBottom: 12 }}>
              <div className="row between wrap"><b>{L('When it arrives', 'ពេលមកដល់')}</b>{edit && <button className="btn" onClick={() => setExp({ order: o, date: o.expected_date || '' })}>{o.expected_date ? L('Change date', 'ប្តូរកាលបរិច្ឆេទ') : L('Set expected date', 'កំណត់ថ្ងៃរំពឹង')}</button>}</div>
              <div style={{ margin: '6px 0 10px' }}>{o.expected_date ? <b>{L('Expected', 'រំពឹងទុក')}: {fmtD(o.expected_date)}</b> : <span className="muted">{L('No expected date yet', 'មិនទាន់មានថ្ងៃរំពឹងទេ')}</span>}</div>
              {o.deliveries.length ? o.deliveries.map((x, i) => (
                <div key={i} className="row between wrap" style={{ padding: '8px 0', borderTop: '1px solid var(--line)' }}>
                  <div><b>{fmtD(x.date)}</b> <span className="muted small">· {num(Object.values(x.qty).reduce((a, b) => a + b, 0))} {L('pieces', 'ដុំ')}{x.note ? ` · ${x.note}` : ''}</span><div className="muted small">{Object.entries(x.qty).map(([c, n]) => { const t = label(c); return `${t.kind} ${t.colour} ${n}`; }).join(' · ')}</div></div>
                  {edit && <button className="btn" onClick={() => del(o, 'delivery', i)}>{L('Delete', 'លុប')}</button>}
                </div>
              )) : <div className="muted small">{L('Nothing has arrived yet.', 'មិនទាន់មានទំនិញមកដល់ទេ។')}</div>}
            </div>

            <div className="card tbl" style={{ marginBottom: 12, overflowX: 'auto' }}>
              <b>{L('Items on the invoice', 'ទំនិញលើវិក្កយបត្រ')}</b>
              <table><thead><tr><th>{L('Item', 'ទំនិញ')}</th><th className="right">{L('Ordered', 'បញ្ជា')}</th><th className="right">{L('Received', 'ទទួល')}</th><th className="right">{L('To come', 'នៅសល់')}</th><th className="right">{L('Unit price', 'តម្លៃឯកតា')}</th><th className="right">{L('Amount', 'ទឹកប្រាក់')}</th></tr></thead>
                <tbody>{o.lines.map((l) => <tr key={l.code}><td><b>{l.code}</b>{l.desc ? <div className="muted small">{l.desc}</div> : null}</td><td className="right num">{num(l.qty)}</td><td className="right num">{num(l.received)}</td><td className="right num" style={{ color: l.qty - l.received > 0 ? 'var(--warn)' : 'var(--ok)' }}>{num(l.qty - l.received)}</td><td className="right num">{usd(l.unitCents)}</td><td className="right num">{usd(l.amountCents)}</td></tr>)}
                  <tr><td><b>{L('Total (VAT included)', 'សរុប (រួមទាំងអាករ)')}</b></td><td className="right num"><b>{num(o.ordered)}</b></td><td className="right num"><b>{num(o.received)}</b></td><td className="right num"><b>{num(o.ordered - o.received)}</b></td><td /><td className="right num"><b>{usd(o.total_cents)}</b></td></tr></tbody></table>
            </div>

            <div className="card" style={{ marginBottom: 12 }}>
              <b>{L('Payments to the factory', 'ការបង់ប្រាក់ទៅរោងចក្រ')}</b>
              {o.payments.length ? o.payments.map((p, i) => (
                <div key={i} className="row between wrap" style={{ padding: '8px 0', borderTop: i ? '1px solid var(--line)' : 'none' }}>
                  <div><b>{fmtD(p.date)}</b> <span className="muted small">{p.ref ? `· ${L('ref', 'លេខយោង')} ${p.ref}` : ''}{p.note ? ` · ${p.note}` : ''}</span></div>
                  <div className="row"><b className="num">{usd(p.amountCents)}</b>{edit && <button className="btn" onClick={() => del(o, 'payment', i)}>{L('Delete', 'លុប')}</button>}</div>
                </div>
              )) : <div className="muted small">{L('No payment recorded.', 'មិនទាន់មានការបង់ប្រាក់ទេ។')}</div>}
            </div>

            {o.plan && <><h3 style={{ margin: '4px 0 8px' }}>{L('Size plan', 'ផែនការទំហំ')}{o.fabric && o.fabric.note ? <span className="muted small" style={{ fontWeight: 400 }}> · {o.fabric.note}</span> : null}</h3>
              <Grid title={`${L('Jackets', 'អាវ')}${o.fabric && o.fabric.jkt_m ? ` · ${num(o.fabric.jkt_m)} m` : ''}`} g={o.plan.jkt} L={L} />
              <Grid title={`${L('Trousers', 'ខោ')}${o.fabric && o.fabric.trs_m ? ` · ${num(o.fabric.trs_m)} m` : ''}`} g={o.plan.trs} L={L} />
              {o.prices && o.prices.suit_full ? <p className="muted small">{L('Selling price', 'តម្លៃលក់')}: {L('suit', 'ឈុត')} ${o.prices.suit_full} {L('full', 'ពេញ')} / ${o.prices.suit_disc} {L('discount', 'បញ្ចុះ')} · {L('trousers', 'ខោ')} ${o.prices.pant_full} / ${o.prices.pant_disc}</p> : null}</>}
          </div>
        );
      })}

      {pay && <Modal title={L('Payment to the factory', 'ការបង់ប្រាក់ទៅរោងចក្រ')} onClose={() => setPay(null)}>
        <label className="small muted">{L('Date', 'កាលបរិច្ឆេទ')}</label><input type="date" value={pay.date} onChange={(e) => setPay({ ...pay, date: e.target.value })} />
        <label className="small muted">{L('Amount paid ($)', 'ទឹកប្រាក់បានបង់ ($)')}</label><MoneyInput value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} aria-label="Amount" />
        <label className="small muted">{L('Bank reference', 'លេខយោងធនាគារ')}</label><input value={pay.ref} onChange={(e) => setPay({ ...pay, ref: e.target.value })} />
        <label className="small muted">{L('Note', 'កំណត់ចំណាំ')}</label><input value={pay.note} onChange={(e) => setPay({ ...pay, note: e.target.value })} />
        <div className="row" style={{ marginTop: 12 }}><button className="btn primary" disabled={busy} onClick={() => save(() => api.post(`/orders/${pay.order.id}/payments`, { date: pay.date, amount: Number(pay.amount), ref: pay.ref, note: pay.note }), L('Payment saved', 'បានរក្សាទុក'))}>{L('Save', 'រក្សាទុក')}</button><button className="btn" onClick={() => setPay(null)}>{L('Cancel', 'បោះបង់')}</button></div>
      </Modal>}

      {dlv && <Modal title={L('Delivery received', 'ទទួលទំនិញ')} onClose={() => setDlv(null)}>
        <label className="small muted">{L('Date it arrived', 'ថ្ងៃមកដល់')}</label><input type="date" value={dlv.date} onChange={(e) => setDlv({ ...dlv, date: e.target.value })} />
        <div className="small muted" style={{ margin: '10px 0 4px' }}>{L('How many pieces arrived of each item', 'ចំនួនដុំដែលមកដល់នៃទំនិញនីមួយៗ')}</div>
        {dlv.order.lines.map((l) => <div key={l.code} className="row between" style={{ padding: '4px 0' }}><span><b>{l.code}</b> <span className="muted small">({L('to come', 'នៅសល់')} {num(l.qty - l.received)})</span></span><input type="number" min="0" inputMode="numeric" style={{ width: 110 }} value={dlv.qty[l.code] || ''} onChange={(e) => setDlv({ ...dlv, qty: { ...dlv.qty, [l.code]: e.target.value } })} /></div>)}
        <label className="small muted">{L('Note', 'កំណត់ចំណាំ')}</label><input value={dlv.note} onChange={(e) => setDlv({ ...dlv, note: e.target.value })} />
        <div className="row" style={{ marginTop: 12 }}><button className="btn primary" disabled={busy} onClick={() => save(() => api.post(`/orders/${dlv.order.id}/deliveries`, { date: dlv.date, qty: dlv.qty, note: dlv.note }), L('Delivery saved', 'បានរក្សាទុក'))}>{L('Save', 'រក្សាទុក')}</button><button className="btn" onClick={() => setDlv(null)}>{L('Cancel', 'បោះបង់')}</button></div>
      </Modal>}

      {exp && <Modal title={L('Expected arrival date', 'ថ្ងៃរំពឹងមកដល់')} onClose={() => setExp(null)}>
        <input type="date" value={exp.date} onChange={(e) => setExp({ ...exp, date: e.target.value })} />
        <div className="row" style={{ marginTop: 12 }}><button className="btn primary" disabled={busy} onClick={() => save(() => api.post(`/orders/${exp.order.id}`, { expected_date: exp.date }), L('Date saved', 'បានរក្សាទុក'))}>{L('Save', 'រក្សាទុក')}</button><button className="btn" onClick={() => setExp(null)}>{L('Cancel', 'បោះបង់')}</button></div>
      </Modal>}
      {toast}
    </div>
  );
}
