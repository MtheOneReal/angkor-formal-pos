import { catLabel } from './catNames.js';
import React, { useRef, useState } from 'react';
import { shrinkAll, MAX_PHOTOS } from './photos.js';
import { Choice, MoneyInput } from '../ui.jsx';

// Inline editor shown under a tapped Expenses / Income row. Same fields as the add form (the photo stays as it is).
export default function EditRecord({ kind, row, cats = [], payers = [], L, busy, onSave, onCancel }) {
  const [f, setF] = useState({ amount: String(row.input_amount ?? row.amount_cents / 100), currency: row.input_currency === 'KHR' ? 'KHR' : 'USD', date: row.date, note: row.note || '', method: row.pay_method || (kind === 'expense' ? 'bank' : 'cash'), category: row.category || '', receipt_no: row.receipt_no || '', by_name: row.created_by_name || '', paid_by: row.paid_by || '' });
  const [newPhotos, setNew] = useState([]); const upRef = useRef(null);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const methods = [{ value: 'bank', label: L('Bank', 'ធនាគារ') }, { value: 'cash', label: L('Cash', 'សាច់ប្រាក់') }, { value: 'card', label: L('Card', 'កាត') }];
  const catNames = [...new Set([...(cats || []).map((c) => c.name), row.category].filter(Boolean))];
  const people = [...new Set([...(payers || []), row.paid_by].filter(Boolean))];
  const save = () => onSave({ ...(kind === 'expense' ? { amount: f.amount, currency: f.currency, date: f.date, note: f.note, method: f.method, category: f.category, paid_by: f.paid_by } : { amount: f.amount, currency: f.currency, date: f.date, note: f.note, method: f.method, receipt_no: f.receipt_no, by_name: f.by_name }), ...(newPhotos.length ? { add_photos: newPhotos } : {}) });
  return (
    <div className="xp-editrec">
      {kind === 'income' && <><input value={f.receipt_no} maxLength={40} placeholder={L('Product code (optional)', 'កូដផលិតផល (ជាជម្រើស)')} onChange={(e) => set('receipt_no', e.target.value)} aria-label="Product code" /><input value={f.by_name} maxLength={60} placeholder={L('By (name shown on the row)', 'ដោយ (ឈ្មោះដែលបង្ហាញ)')} onChange={(e) => set('by_name', e.target.value)} aria-label="By" /></>}
      <div className="xp-amount"><span className="xp-cur">{f.currency === 'KHR' ? '៛' : '$'}</span><MoneyInput placeholder="0.00" decimals={f.currency === 'KHR' ? 0 : 2} value={f.amount} onChange={(e) => set('amount', e.target.value)} aria-label="Amount" />
        <Choice small value={f.currency} onChange={(v) => setF((x) => ({ ...x, currency: String(v), amount: '' }))} label="Currency" options={[{ value: 'USD', label: 'USD $' }, { value: 'KHR', label: '៛ Riel' }]} /></div>
      <div className="row"><span className="muted small">{L('Date', 'កាលបរិច្ឆេទ')}</span><input type="date" className="xp-date" value={f.date} onChange={(e) => set('date', e.target.value)} aria-label="Date" /></div>
      {kind === 'expense' && catNames.length > 0 && <><div className="muted small">{L('Category', 'ប្រភេទ')}</div><Choice value={f.category} onChange={(v) => set('category', String(v))} label="Category" options={catNames.map((n) => ({ value: n, label: catLabel(n, L('a', 'b') === 'b') }))} /></>}
      <div className="muted small">{L('Paid with', 'បង់ជាមួយ')}</div>
      <Choice value={f.method} onChange={(v) => set('method', String(v))} label="Paid with" options={methods} />
      {kind === 'expense' && people.length > 0 && <><div className="muted small">{L('Paid by', 'បង់ដោយ')}</div><Choice value={f.paid_by} onChange={(v) => set('paid_by', String(v))} label="Paid by" options={people.map((n) => ({ value: n, label: n }))} /></>}
      <input value={f.note} placeholder={L('Note (optional)', 'កំណត់ចំណាំ (ជាជម្រើស)')} onChange={(e) => set('note', e.target.value)} aria-label="Note" />
      <div className="row"><button type="button" className="chip" onClick={() => upRef.current && upRef.current.click()}>{L('Add photos', 'បន្ថែមរូប')}{newPhotos.length ? ` (${newPhotos.length})` : ''}</button><input ref={upRef} type="file" accept="image/*" multiple style={{ display: 'none' }} onChange={async (e) => { const a = await shrinkAll(e.target.files); setNew((x) => [...x, ...a].slice(0, MAX_PHOTOS)); e.target.value = ''; }} /></div>
      <div className="xp-editbtns"><button type="button" className="chip" onClick={onCancel}>{L('Cancel', 'បោះបង់')}</button><button type="button" className="chip on" disabled={busy || !(Number(f.amount) > 0)} onClick={save}>{L('Save changes', 'រក្សាទុកការកែ')}</button></div>
    </div>
  );
}
