import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useApp, useT, Modal, useToast, Choice, MiniIcon, SUB_ICON, BI, MoneyInput, NavIcon, Avatar, Ic } from '../ui.jsx';
import { dt } from '../format.js';
import { SOCIALS, SocialIcon } from '../socials.jsx';
import PhoneDrop from './PhoneDrop.jsx';
import { RANGES, rangeOf, addDays } from './Expenses.jsx';
import { todayISO } from '../format.js';
import { shrinkAll } from './photos.js';

const SWITCHES = [
  ['require_scan_to_sell', 'Require scan to sell', 'Typed items need a manager PIN.'], ['blind_counts', 'Blind cash count', 'Cashier does not see the difference at shift close.'],
  ['pin_every_discount', 'PIN for every discount', 'Even small ones.'], ['pin_every_return', 'PIN for every return', ''], ['receipt_required', 'Receipt required', ''], ['customer_required', 'Customer required on every sale', ''],
  ['cashier_see_other_stock', 'Cashiers can see other stores', ''], ['show_exact_other_qty', 'Show exact quantities of other stores', 'Off shows only In stock / Low / Out.'],
  ['owner_approval_large_transfer', 'Owner approval for large transfers', ''],
];

export default function Settings() {
  const { me } = useApp(); const [tab, setTab0] = useState(() => { try { return localStorage.getItem('settingsTab') || 'stores'; } catch { return 'stores'; } }); const setTab = (k) => { setTab0(k); try { localStorage.setItem('settingsTab', k); } catch { /* private mode */ } }; const t = useT();
  const owner = me.perms.includes('settings.manage'); const sup = !!me.is_super;
  return (
    <div>
      <h1>{t('settings')}</h1>
      <div className="tabs" style={{ margin: '12px 0' }}>
        {[['stores', 'Stores & rules'], ['users', 'Staff'], ['rate', 'Exchange rate'], ['categories', 'Expense categories'], ['audit', 'Activity log'], ...(owner ? [['telegram', 'Telegram'], ['invoices', 'Telegram invoices'], ['checklist', 'Daily checklist'], ['import', 'Import old records']] : []), ...(sup ? [['backup', 'Recovery & backup'], ['reset', 'Test reset']] : [])].map(([k, l], i) => <button key={k} className={`chip tab ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}><MiniIcon k={{ stores: 'store', users: 'customers', rate: 'transfers', categories: 'tag', audit: 'history', telegram: 'telegram', invoices: 'income', checklist: 'checklist', import: 'upload', backup: 'backup', reset: 'test' }[k]} h={(i * 47 + 210) % 360} />{l}</button>)}
      </div>
      {tab === 'stores' && owner && <Stores />}{tab === 'users' && <Users />}{tab === 'rate' && <Rate />}{tab === 'categories' && owner && <Categories />}{tab === 'audit' && <Audit />}{tab === 'telegram' && owner && <Telegram />}{tab === 'invoices' && owner && <InvoiceSettings />}{tab === 'checklist' && owner && <ChecklistSettings />}{tab === 'import' && owner && <><ImportOld /><AttachPhotos /></>}{tab === 'backup' && sup && <Backup />}{tab === 'reset' && sup && <TestReset />}
    </div>
  );
}

function AddStore({ onAdded, warehouse }) {
  const [f, setF] = useState({ name: '', code: '', brand_id: '' }); const [brands, setBrands] = useState([]); const [err, setErr] = useState(''); const [open, setOpen] = useState(false);
  useEffect(() => { api.get('/meta').then((m) => { setBrands(m.brands); setF((x) => ({ ...x, brand_id: m.brands[0]?.id })); }); }, []);
  const go = async (e) => { e.preventDefault(); setErr(''); try { await api.post('/admin/stores', { ...f, kind: warehouse ? 'warehouse' : 'shop' }); setF({ ...f, name: '', code: '' }); setOpen(false); onAdded(); } catch (x) { setErr(x.message); } };
  if (!open) return <button className="btn" style={{ marginTop: 12 }} onClick={() => setOpen(true)}>{warehouse ? '+ Add a warehouse' : '+ Add a store'}</button>;
  return (
    <form className="card" style={{ marginTop: 12 }} onSubmit={go}>
      <h3>{warehouse ? 'Add a warehouse / stock place' : 'Add a store'}</h3>
      <label>{warehouse ? 'Warehouse name' : 'Store name'}</label><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
      <label>Short code (2 to 4 letters, used on receipts)</label><input value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} style={{ width: 120 }} />
      {!warehouse && <><label>Brand</label><Choice value={f.brand_id} onChange={(v) => setF({ ...f, brand_id: String(v) })} label="Brand" options={brands.map((b) => ({ value: b.id, label: b.name }))} /></>}
      {err && <div className="error">{err}</div>}
      <div className="row" style={{ marginTop: 12 }}><button className="btn primary">{warehouse ? 'Add warehouse' : 'Add store'}</button><button type="button" className="btn" onClick={() => setOpen(false)}>Cancel</button></div>
    </form>
  );
}

// Where the shop is, so staff can only take the clock-in selfie when they are there. Set by the owner only.
export function LateFee({ storeId }) {
  const [v, setV] = useState(null); const [msg, setMsg] = useState(''); const [err, setErr] = useState('');
  useEffect(() => { api.get(`/attendance?store_id=${storeId}&month=${todayISO().slice(0, 7)}`).then((x) => setV(String(x.late_fee_cents / 100))).catch(() => setV('')); }, []);
  const save = async () => { setErr(''); setMsg(''); try { await api.post('/payroll/settings', { late_deduction_usd: Number(v) }); setMsg('Saved'); } catch (e) { setErr(e.message); } };
  const [busy, setBusy] = useState(false); const [done, setDone] = useState('');
  const [ask, setAsk] = useState(null);
  const prep = async () => { setBusy(true); setErr(''); setDone(''); try { setAsk((await api.post('/attendance/reset-late', { count_only: true })).count); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  const reset = async () => { setBusy(true); setErr(''); try { const r = await api.post('/attendance/reset-late', {}); setDone(r.deleted ? `Done. ${r.deleted} old records deleted. Everything starts fresh from today.` : 'Nothing to delete. Everything already starts from today.'); setAsk(null); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  if (v === null) return null;
  return (<>
    <label>Late fee per late day ($) — the same for every shop</label>
    <div className="row" style={{ gap: 8, alignItems: 'center' }}><input type="number" min="0" step="0.5" value={v} onChange={(e) => { setV(e.target.value); setMsg(''); }} style={{ width: 120 }} /><button className="btn" onClick={save}>Save</button>{msg && <span className="small" style={{ color: 'var(--ok)' }}>{msg}</span>}</div>
    {err && <div className="error">{err}</div>}
    <label style={{ marginTop: 14 }}>Start fresh</label>
    <p className="muted small" style={{ margin: '0 0 6px' }}>Deletes every old attendance record before today for all staff in every shop: clock-ins, lates, fees and the ranking. Today is kept. This cannot be undone.</p>
    {ask === null ? <button className="btn" disabled={busy} onClick={prep}>Start fresh from today</button>
      : ask === 0 ? <div className="row" style={{ gap: 8, alignItems: 'center' }}><span className="small">Nothing old to delete.</span><button className="btn" onClick={() => setAsk(null)}>OK</button></div>
      : <div className="row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}><span className="small">Delete {ask} old records for good?</span><button className="btn primary" disabled={busy} onClick={reset}>{busy ? 'Working…' : 'Yes, delete and start fresh'}</button><button className="btn" onClick={() => setAsk(null)}>Cancel</button></div>}
    {done && <div className="small" style={{ color: 'var(--ok)', marginTop: 6 }}>{done}</div>}
  </>);
}

function ClockInPlace({ storeId, name }) {
  const [cs, setCs] = useState(null); const [rad, setRad] = useState('150'); const [pasted, setPasted] = useState(''); const [err, setErr] = useState(''); const [toast, show] = useToast();
  const load = () => api.get(`/attendance/settings?store_id=${storeId}`).then((x) => { setCs(x); setRad(String(x.geo?.radius || 150)); }).catch((e) => setErr(e.message));
  useEffect(() => { setCs(null); setErr(''); load(); }, [storeId]); // eslint-disable-line react-hooks/exhaustive-deps
  const parseSpot = (t) => { const x = String(t || ''); const m = x.match(/@(-?\d+\.\d+),\s*(-?\d+\.\d+)/) || x.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) || x.match(/[?&](?:q|ll|query)=(-?\d+\.\d+)(?:,|%2C)\s*(-?\d+\.\d+)/) || x.match(/^\s*(-?\d+\.\d+)\s*[, ]\s*(-?\d+\.\d+)\s*$/); return m ? { lat: Number(m[1]), lng: Number(m[2]) } : null; };
  const save = async (body) => { setErr(''); try { await api.post('/attendance/settings', { store_id: storeId, ...body }); await load(); show('Saved'); } catch (e) { setErr(e.message); } };
  const here = () => { if (!navigator.geolocation) { setErr('This device cannot share its location.'); return; } navigator.geolocation.getCurrentPosition((p) => save({ lat: p.coords.latitude, lng: p.coords.longitude, radius: Number(rad) }), () => setErr('Allow location for this site, then try again.'), { enableHighAccuracy: true, timeout: 20000 }); };
  if (!cs) return err ? <div className="error">{err}</div> : null;
  return (
    <div className="card" style={{ marginTop: 12 }}>
      <h3>Clock-in place: {name}</h3>
      <p className="muted small" style={{ margin: '4px 0 8px' }}>Staff take a live selfie to clock in. With a shop location set, they can only take it when they are at the shop. Only you can change this.</p>
      <p className="small" style={{ margin: '0 0 8px' }}><b>{cs.geo ? `Staff must be within ${cs.geo.radius} m of the shop to take the selfie.` : 'No shop location yet: staff can clock in from anywhere.'}</b></p>
      <div className="row wrap" style={{ gap: 8 }}>
        <input value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder="Paste the shop spot from Google Maps (link or 11.5564, 104.9282)" style={{ flex: '1 1 280px', minWidth: 220 }} />
        <button className="btn" disabled={!pasted.trim()} onClick={() => { const sp = parseSpot(pasted); if (!sp) { setErr('I could not find the spot in that. In Google Maps, press and hold the shop, tap the numbers to copy them, then paste here. Short links (maps.app.goo.gl) do not work: open the link first and copy the long address.'); return; } setPasted(''); save({ lat: sp.lat, lng: sp.lng, radius: Number(rad) }); }}>Save spot</button></div>
      <div className="row wrap" style={{ gap: 8, marginTop: 8 }}>
        <button className="btn" onClick={here}><BI k="pin" h={350} /> {cs.geo ? 'Update from this phone (stand at the shop)' : 'Use this phone (stand at the shop)'}</button>
        <label className="small muted">Allowed distance (m)</label><input type="number" min="30" max="2000" value={rad} onChange={(e) => setRad(e.target.value)} style={{ width: 90 }} />
        {cs.geo && <><button className="btn" onClick={() => save({ radius: Number(rad) })}>Save distance</button><button className="btn" onClick={() => save({ clear_location: true })}>Turn location check off</button></>}</div>
      {err && <div className="error" style={{ marginTop: 8 }}>{err}</div>}{toast}
    </div>
  );
}

function Stores() {
  const [data, setData] = useState(null); const [sid, setSid] = useState(null); const [toast, show] = useToast();
  const [brandList, setBrandList] = useState([]);
  const load = () => api.get('/admin/stores').then((d) => { setData(d); setSid((x) => x ?? d.stores[0].id); });
  useEffect(() => { load(); api.get('/meta').then((m) => setBrandList(m.brands)).catch(() => {}); }, []);
  if (!data) return null;
  const s = data.stores.find((x) => x.id === sid) || data.stores[0];
  const save = async (patch) => { await api.put(`/admin/stores/${s.id}`, patch); show('Saved'); load(); window.dispatchEvent(new Event('af-reload-me')); };
  const wh = s.kind === 'warehouse';
  return (
    <div>
      <Choice value={sid} onChange={(v) => setSid(Number(v))} label="Shop" options={data.stores.map((x) => ({ value: x.id, label: x.name + (x.kind === 'warehouse' ? ' · Warehouse' : '') }))} />
      <div className="card" style={{ marginTop: 12 }}>
        <label>{wh ? 'Warehouse name' : 'Store name'}</label><input defaultValue={s.name} key={`n${s.id}`} onBlur={(e) => e.target.value !== s.name && save({ name: e.target.value })} />
        {!wh && <><label>Brand</label><Choice key={`b${s.id}`} value={s.brand_id ?? ''} onChange={(v) => save({ brand_id: Number(v) })} label="Brand" options={brandList.map((b) => ({ value: b.id, label: b.name }))} /></>}
        <label style={{ display: 'flex', gap: 12, alignItems: 'center', textTransform: 'none', fontSize: 15, color: 'var(--text)', margin: '8px 0' }}>
          <input type="checkbox" checked={!!s.active} onChange={(e) => save({ active: e.target.checked })} style={{ width: 22, height: 22, minHeight: 0 }} />
          <span><b>{wh ? 'This warehouse is in use' : 'This store is in use'}</b><span className="muted small"> — untick to remove it from the lists (history is kept)</span></span></label>
        {!wh && <>
        <label>Show on the receipt</label>
        <div className="row wrap" style={{ gap: 18, marginBottom: 6 }} key={`rs${s.id}`}>
          {[['address', 'Address'], ['social', 'Social media'], ['thanks', 'Thank you'], ['rate', 'Exchange rate'], ['nickname', 'Shop nickname']].map(([k, l]) => (
            <label key={k} style={{ display: 'flex', gap: 8, alignItems: 'center', textTransform: 'none', fontSize: 15, color: 'var(--text)', margin: 0 }}>
              <input type="checkbox" checked={k === 'rate' || k === 'nickname' ? s.receipt_show?.[k] === true : s.receipt_show?.[k] !== false} onChange={(e) => save({ receipt_show: { [k]: e.target.checked } })} style={{ width: 22, height: 22, minHeight: 0 }} />{l}</label>))}
        </div>
        <p className="muted small" style={{ margin: '0 0 8px' }}>The full shop name is never printed on the receipt. Receipt numbers go back to 00001 after every 100 receipts.</p>
        <label>Shop nickname (printed at the top of the receipt when “Shop nickname” is ticked above)</label><input defaultValue={s.receipt_nickname || ''} key={`nk${s.id}`} maxLength={80} placeholder="e.g. Business Outfits" onBlur={(e) => e.target.value !== (s.receipt_nickname || '') && save({ receipt_nickname: e.target.value })} />
        <label>Receipt footer</label><input defaultValue={s.receipt_footer} key={`f${s.id}`} onBlur={(e) => e.target.value !== s.receipt_footer && save({ receipt_footer: e.target.value })} />
        <label>Thank-you line in Khmer (leave empty to use the standard one)</label><input defaultValue={s.receipt_footer_km || ''} key={`fk${s.id}`} placeholder="សូមអរគុណដែលបានជ្រើសរើស …" onBlur={(e) => e.target.value !== (s.receipt_footer_km || '') && save({ receipt_footer_km: e.target.value })} />
        <label>Shop address on receipt (printed under the shop name)</label><textarea rows={3} defaultValue={s.receipt_address || ''} key={`ad${s.id}`} placeholder="House no., street, village, commune, district, city" onBlur={(e) => e.target.value !== (s.receipt_address || '') && save({ receipt_address: e.target.value })} />
        <label>Shop contact on receipt (phone)</label><input defaultValue={s.receipt_contact || ''} key={`c${s.id}`} placeholder="e.g. 012 345 678 · Wat Koh, Siem Reap" onBlur={(e) => e.target.value !== (s.receipt_contact || '') && save({ receipt_contact: e.target.value })} />
        <label>Social media icons on receipt (tick to show)</label>
        <label style={{ display: 'flex', gap: 12, alignItems: 'center', textTransform: 'none', fontSize: 15, color: 'var(--text)', margin: '4px 0' }}>
          <input type="checkbox" checked={s.receipt_social_mode === 'one'} onChange={(e) => save({ receipt_social_mode: e.target.checked ? 'one' : 'each' })} style={{ width: 22, height: 22, minHeight: 0 }} />
          <span><b>Use one handle for all icons</b><span className="muted small"> — the ticked icons print in a row, followed by this one name</span></span></label>
        {s.receipt_social_mode === 'one' && <input defaultValue={s.receipt_social_one || ''} key={`one${s.id}`} placeholder="@name (same on every platform)" style={{ marginBottom: 8 }} onBlur={(e) => e.target.value !== (s.receipt_social_one || '') && save({ receipt_social_one: e.target.value })} />}
        <div style={{ display: 'grid', gap: 8 }} key={`soc${s.id}`}>
          {SOCIALS.map((so) => { const cur = (s.receipt_socials || {})[so.key] || { on: false, handle: '' };
            return (<div key={so.key} className="row" style={{ gap: 10 }}>
              <input type="checkbox" checked={!!cur.on} onChange={(e) => save({ receipt_socials: { [so.key]: { on: e.target.checked, handle: cur.handle } } })} style={{ width: 22, height: 22, minHeight: 0, flex: 'none' }} aria-label={so.label} />
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, width: 110, flex: 'none' }}><SocialIcon path={so.path} size={18} /> {so.label}</span>
              {s.receipt_social_mode !== 'one' ? <input defaultValue={cur.handle} key={`h${s.id}${so.key}${cur.handle}`} placeholder="@name or link" style={{ flex: 1, minWidth: 0 }} onBlur={(e) => e.target.value !== cur.handle && save({ receipt_socials: { [so.key]: { on: cur.on, handle: e.target.value } } })} /> : <span className="muted small" style={{ flex: 1 }}>{cur.on ? 'shown' : ''}</span>}
            </div>); })}
        </div>
        <label>Other text under the icons (optional)</label><input defaultValue={s.receipt_social || ''} key={`so${s.id}`} placeholder="e.g. Facebook / TikTok: @angkorformal" onBlur={(e) => e.target.value !== (s.receipt_social || '') && save({ receipt_social: e.target.value })} />
        <label>Auto-lock after (minutes, 0 = off)</label><input type="number" min="0" defaultValue={s.switches.autolock_minutes} key={`a${s.id}`} style={{ width: 120 }} onBlur={(e) => save({ switches: { autolock_minutes: Number(e.target.value) } })} />
        <label>Work starts at (staff arriving later are marked late)</label><input type="time" defaultValue={`${String(Math.floor((s.switches.work_start_minutes ?? 540) / 60)).padStart(2, '0')}:${String((s.switches.work_start_minutes ?? 540) % 60).padStart(2, '0')}`} key={`w${s.id}`} style={{ width: 140 }} onBlur={(e) => { const [h, m] = e.target.value.split(':').map(Number); if (!Number.isNaN(h)) save({ switches: { work_start_minutes: h * 60 + (m || 0) } }); }} />
        <label>Minutes allowed after start before it counts as late</label><input type="number" min="0" defaultValue={s.switches.late_grace_minutes ?? 0} key={`g${s.id}`} style={{ width: 120 }} onBlur={(e) => save({ switches: { late_grace_minutes: Number(e.target.value) } })} />
        <label>Leave days each person can take per year</label><input type="number" min="0" defaultValue={s.switches.leave_days_per_year ?? 18} key={`l${s.id}`} style={{ width: 120 }} onBlur={(e) => save({ switches: { leave_days_per_year: Number(e.target.value) } })} />
        <label>Most leave days one person can take in a month (annual leave)</label><input type="number" min="0" defaultValue={s.switches.leave_days_per_month ?? 4} key={`m${s.id}`} style={{ width: 120 }} onBlur={(e) => save({ switches: { leave_days_per_month: Number(e.target.value) } })} />
        <LateFee storeId={s.id} />
        <label>Cashier discount limit (%) — placeholder, confirm with owners</label><input type="number" min="0" max="100" defaultValue={s.switches.cashier_discount_limit_percent} key={`d${s.id}`} style={{ width: 120 }} onBlur={(e) => save({ switches: { cashier_discount_limit_percent: Number(e.target.value) } })} />
        </>}
      </div>
      {!wh && <div className="card" style={{ marginTop: 12 }}>
        {SWITCHES.map(([k, l, h]) => (
          <label key={k} style={{ display: 'flex', gap: 12, alignItems: 'center', textTransform: 'none', fontSize: 15, color: 'var(--text)', margin: '8px 0' }}>
            <input type="checkbox" checked={!!s.switches[k]} onChange={(e) => save({ switches: { [k]: e.target.checked } })} style={{ width: 22, height: 22, minHeight: 0 }} />
            <span><b>{l}</b>{h && <span className="muted small"> — {h}</span>}</span></label>))}
      </div>}
      {!wh && <ClockInPlace storeId={s.id} name={s.name} />}
      <button className="btn" style={{ marginTop: 12, marginRight: 8, color: '#c0392b' }} onClick={async () => { if (!window.confirm(`Delete “${s.name}” for good? This only works if it has no records.`)) return; try { await api.post(`/admin/stores/${s.id}/delete`); show('Deleted'); setSid(null); load(); window.dispatchEvent(new Event('af-reload-me')); } catch (e) { window.alert(e.message); } }}>Delete this store (only if it has no records)</button>
      <div className="row wrap" style={{ gap: 8 }}><AddStore onAdded={() => { load(); window.dispatchEvent(new Event('af-reload-me')); }} /><AddStore warehouse onAdded={() => { load(); window.dispatchEvent(new Event('af-reload-me')); }} /></div>
      <p className="muted small" style={{ marginTop: 10 }}>Approval rules (no self-approval, second approver for large amounts) are always on.</p>{toast}
    </div>
  );
}

function Structure({ users, stores, onOpen }) {
  const shopOf = (u) => (u.role === 'owner' ? 'All shops' : (u.store_ids || []).map((id) => stores.find((s) => s.id === id)?.name).filter(Boolean).join(' · '));
  const hue = (n) => [...String(n || '?')].reduce((h, c) => (h * 31 + c.codePointAt(0)) % 360, 0);
  const active = users.filter((u) => u.active);
  const leads = active.filter((u) => ['manager', 'owner'].includes(u.role) && active.some((x) => x.manager_id === u.id));
  const ids = new Set(leads.map((l) => l.id));
  const loose = active.filter((u) => u.role === 'cashier' && !ids.has(u.manager_id));
  const Person = ({ u, big }) => (
    <button type="button" className="orgp" onClick={() => onOpen(u)}>
      <Avatar name={u.name} photo={u.photo} hue={hue(u.name)} size={big ? 44 : 34} />
      <span className="orgp-t"><b>{u.name}</b><span className="muted small">{big ? `${u.role} · ` : ''}{shopOf(u) || '—'}</span></span>
    </button>);
  return (
    <div className="orggrid" style={{ marginTop: 12 }}>
      {leads.map((l) => { const team = active.filter((x) => x.manager_id === l.id); return (
        <div key={l.id} className="card orgcard"><Person u={l} big /><div className="orgteam"><div className="muted small" style={{ marginBottom: 6 }}>{team.length} {team.length === 1 ? 'person' : 'people'}</div>{team.map((m) => <Person key={m.id} u={m} />)}</div></div>); })}
      {loose.length > 0 && <div className="card orgcard"><b>Not assigned yet</b><div className="orgteam">{loose.map((m) => <Person key={m.id} u={m} />)}</div></div>}
    </div>
  );
}

function Users() {
  const { me } = useApp(); const [data, setData] = useState(null); const [stores, setStores] = useState([]); const [edit, setEdit] = useState(null);
  const [hours, setHours] = useState({});
  // Show each person right under their manager, whatever order the list was saved in.
  const grouped = (us) => {
    const ids = new Set(us.map((x) => x.id)); const out = []; const seen = new Set();
    const put = (u) => { if (seen.has(u.id)) return; seen.add(u.id); out.push(u); us.filter((x) => x.manager_id === u.id && x.id !== u.id && x.role !== 'owner').forEach(put); };
    us.filter((x) => !(x.role !== 'owner' && x.manager_id && x.manager_id !== x.id && ids.has(x.manager_id))).forEach(put);
    us.forEach(put); return out;
  };
  const load = () => api.get('/admin/users').then((d0) => {
    const d = { ...d0, users: grouped(d0.users) };
    setData(d);
    const ids = [...new Set(d.users.flatMap((u) => (u.role !== 'owner' ? (u.store_ids || []) : u.works_in ? [u.works_in] : [])))]; const m = {};
    Promise.all(ids.map((id) => api.get(`/attendance/staff?store_id=${id}`).then((rows) => rows.forEach((r) => { m[r.id] = r; })).catch(() => {}))).then(() => setHours(m));
  });
  const hm = (n) => `${(Math.floor(n / 60) % 12) || 12}:${String(n % 60).padStart(2, '0')} ${Math.floor(n / 60) % 24 >= 12 ? 'PM' : 'AM'}`;
  const hoursOf = (u) => { if (u.role === 'owner' && !u.works_in) return '—'; const r = hours[u.id]; if (!r) return '…'; const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']; const t = r.start_min != null && r.end_min != null ? <>{hm(r.start_min)}–{hm(r.end_min)}{r.end_min > r.start_min && <> · <b className="hgreen">{Math.floor((r.end_min - r.start_min) / 60)} h{(r.end_min - r.start_min) % 60 ? ` ${(r.end_min - r.start_min) % 60} min` : ''}</b></>}</> : r.start_min != null ? `from ${hm(r.start_min)}` : r.end_min != null ? `until ${hm(r.end_min)}` : 'Shop time'; return r.day_off != null ? <>{t} · off {days[r.day_off]}</> : t; };
  useEffect(() => { load(); api.get('/public/stores').then(setStores); }, []);
  const [view, setView] = useState('list'); const [dragId, setDragId] = useState(null); const listRef = React.useRef(null); const orderRef = React.useRef([]);
  const startDrag = (e, id) => { e.preventDefault(); e.stopPropagation(); try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ } orderRef.current = data.users.map((u) => u.id); setDragId(id); };
  const moveDrag = (e) => {
    if (!dragId) return;
    const rows = [...listRef.current.querySelectorAll('[data-uid]')]; const y = e.clientY; let to = rows.length - 1;
    for (let i = 0; i < rows.length; i++) { const r = rows[i].getBoundingClientRect(); if (y < r.top + r.height / 2) { to = i; break; } }
    const ids = orderRef.current; const from = ids.indexOf(dragId); if (from === to || from < 0) return;
    const next = ids.slice(); next.splice(from, 1); next.splice(to, 0, dragId); orderRef.current = next;
    setData((d) => ({ ...d, users: next.map((id) => d.users.find((u) => u.id === id)).filter(Boolean) }));
  };
  const endDrag = async () => { if (!dragId) return; setDragId(null); try { await api.post('/admin/users/order', { ids: orderRef.current }); } catch (x) { alert(x.message); load(); } };
  if (!me.perms.includes('users.manage')) return <p className="muted">Only owners can manage staff.</p>;
  if (!data) return null;
  const hueOf = (n) => [...String(n || '?')].reduce((h, c) => (h * 31 + c.codePointAt(0)) % 360, 0);
  const byId = Object.fromEntries(data.users.map((x) => [x.id, x]));
  const teamPill = (u) => {
    const boss = u.manager_id && byId[u.manager_id]; const n = data.users.filter((x) => x.active && x.manager_id === u.id).length;
    if (boss) return <div><span className="teampill" style={{ '--th': hueOf(boss.name) }}><Ic k="arrowR" h={210} s={16} />{boss.name}</span></div>;
    if (n) return <div><span className="teampill lead" style={{ '--th': hueOf(u.name) }}>Leads {n}</span></div>;
    return null;
  };
  const byTeam = async () => {
    const act = data.users; const leadIds = act.filter((x) => act.some((y) => y.manager_id === x.id)).map((x) => x.id);
    const ids = []; const add = (id) => { if (!ids.includes(id)) ids.push(id); };
    for (const l of act.filter((x) => leadIds.includes(x.id) && x.role === 'manager')) { add(l.id); act.filter((x) => x.manager_id === l.id).forEach((x) => add(x.id)); }
    for (const l of act.filter((x) => leadIds.includes(x.id) && x.role !== 'manager')) { add(l.id); act.filter((x) => x.manager_id === l.id).forEach((x) => add(x.id)); }
    act.forEach((x) => add(x.id));
    await api.post('/admin/users/order', { ids }); load();
  };
  return (
    <div>
      <button className="btn primary" onClick={() => setEdit({ name: '', role: 'cashier', store_ids: [], email: '', password: '', pin: '1212' })}><BI k="plus" h={150} /> Add staff</button>
      <div className="row" style={{ gap: 8, marginTop: 12 }}><button className={`chip ${view === 'list' ? 'on' : ''}`} onClick={() => setView('list')}>List</button><button className={`chip ${view === 'tree' ? 'on' : ''}`} onClick={() => setView('tree')}>Team structure</button>{view === 'list' && <button className="chip" style={{ marginLeft: 'auto' }} onClick={byTeam}>Arrange by team</button>}</div>
      {view === 'tree' && <Structure users={data.users} stores={stores} onOpen={(u) => setEdit({ ...u, password: '', pin: '' })} />}
      {view === 'list' && <div className="card stafflist" style={{ marginTop: 12 }} ref={listRef}>
        <div className="srow shead"><span>Name</span><span>Role</span><span>Shops</span><span>Hours</span><span>Phone</span><span className="r">Salary / month</span></div>
        {data.users.map((u) => {
          const shops = u.role === 'owner' || u.role === 'shareholder' ? `All shops${u.works_in ? ` · works in ${stores.find((s) => s.id === u.works_in)?.name || ''}` : ''}` : u.store_ids.map((id) => stores.find((s) => s.id === id)?.name).filter(Boolean).join(' · ');
          return (
            <div key={u.id} data-uid={u.id} className={`srow click ${u.role !== 'owner' && u.manager_id && data.users.some((x) => x.id === u.manager_id) ? 'sub' : ''} ${dragId === u.id ? 'dragging' : ''}`} role="button" tabIndex={0} onClick={() => setEdit({ ...u, password: '', pin: '' })} onKeyDown={(e) => e.key === 'Enter' && setEdit({ ...u, password: '', pin: '' })} style={{ opacity: u.active ? 1 : .5 }}>
              <span className="sname"><span className="sname-in"><span className="grip" title="Drag to move" onClick={(e) => e.stopPropagation()} onPointerDown={(e) => startDrag(e, u.id)} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag}><svg width="14" height="20" viewBox="0 0 14 20" fill="currentColor"><circle cx="4" cy="4" r="1.6"/><circle cx="10" cy="4" r="1.6"/><circle cx="4" cy="10" r="1.6"/><circle cx="10" cy="10" r="1.6"/><circle cx="4" cy="16" r="1.6"/><circle cx="10" cy="16" r="1.6"/></svg></span><Avatar name={u.name} photo={u.photo} hue={[...String(u.name || '?')].reduce((h, c) => (h * 31 + c.codePointAt(0)) % 360, 0)} size={34} /><span className="sname-txt"><b>{u.name}</b>{u.is_super && <span className="badge ok" style={{ marginLeft: 8 }}><Ic k="crown" h={45} s={16} />Super admin</span>}{u.demo && <span className="badge low" style={{ marginLeft: 8 }}>demo</span>}{!u.active && <span className="badge" style={{ marginLeft: 8 }}>inactive</span>}{u.email && <div className="small muted">{u.email}</div>}{teamPill(u)}</span></span></span>
              <span><span className="badge">{u.role}</span></span>
              <span className="sshops">{shops || '—'}</span>
              <span className="shours">{hoursOf(u)}</span>
              <span className="sphone"><PhoneDrop phones={u.phones || (u.phone ? [u.phone] : [])} /></span>
              <span className="r snum">{u.salary_usd ? `$${u.salary_usd.toLocaleString()}` : <span className="muted">—</span>}</span>
            </div>);
        })}
      </div>}
      {edit && <UserForm u={edit} leads={data.users.filter((x) => x.active && ['manager', 'owner'].includes(x.role) && x.id !== edit.id)} stores={stores} rolePerms={data.role_perms || {}} onClose={() => { setEdit(null); load(); }} onSaved={() => { setEdit(null); load(); }} />}
    </div>
  );
}

// Resize a chosen picture to a small square JPEG (centre crop) so it stays tiny.
function squarePhoto(file, px = 160) {
  return new Promise((ok, no) => { const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => { const m = Math.min(img.width, img.height); const c = document.createElement('canvas'); c.width = px; c.height = px; c.getContext('2d').drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, px, px); URL.revokeObjectURL(url); ok(c.toDataURL('image/jpeg', 0.82)); };
    img.onerror = () => { URL.revokeObjectURL(url); no(new Error('Could not read that picture.')); }; img.src = url; });
}

const PERM_GROUPS = [
  ['Selling', [['pos.sell', 'Sell at the register'], ['pos.discount', 'Give discounts'], ['pos.approve', 'Approve discounts and returns'], ['sales.view', 'See sales history'], ['sales.void', 'Cancel (void) a sale'], ['sales.return', 'Take returns'], ['customers.manage', 'Manage customers']]],
  ['Stock', [['catalog.view', 'See the catalog'], ['cost.view', 'See cost prices'], ['stock.view', 'See stock'], ['stock.view_other', 'See stock in other shops'], ['stock.in', 'Receive new stock'], ['stock.adjust', 'Correct stock counts'], ['transfer.request', 'Ask for a transfer'], ['transfer.approve', 'Approve transfers'], ['transfer.send', 'Send transfers'], ['transfer.receive', 'Receive transfers']]],
  ['Money', [['expenses.manage', 'Expenses (add, edit, delete)'], ['income.add', 'Add income'], ['income.approve', 'Approve income']]],
  ['Team and tasks', [['tasks.use', 'Weekly tasks'], ['checklist.use', 'Daily checklist'], ['attendance.use', 'Own attendance'], ['attendance.manage', 'Everyone’s attendance'], ['shift.use', 'Open and close shifts'], ['shift.review', 'Review shifts']]],
  ['Reports', [['dashboard.view', 'Dashboard'], ['report.view', 'Reports'], ['rank.view', 'Sales ranking'], ['audit.view', 'Activity log'], ['rates.set', 'Set the exchange rate']]],
];
function PermSwitches({ role, perms, rolePerms, onChange }) {
  const base = new Set(rolePerms[role] || []); const deny = new Set(perms?.deny || []);
  const groups = PERM_GROUPS.map(([g, rows]) => [g, rows.filter(([k]) => base.has(k))]).filter(([, rows]) => rows.length);
  const [open, setOpen] = useState(false);
  if (!groups.length) return null;
  const flip = (k) => { const d = new Set(deny); d.has(k) ? d.delete(k) : d.add(k); onChange({ ...(perms || {}), deny: [...d] }); };
  return (
    <div className="card" style={{ marginTop: 10 }}>
      <button type="button" className="pm-head" onClick={() => setOpen(!open)}><b>What can this person do?</b><span className="small muted">{deny.size ? `${deny.size} switched off` : 'Everything their role allows'} {open ? <NavIcon k="up" /> : <NavIcon k="down" />}</span></button>
      {open && <>
        <p className="small muted" style={{ margin: '6px 0 2px' }}>Switch off what this person should not use. It disappears from their menus and is refused inside the app. Other people with the same role are not affected.</p>
        {groups.map(([g, rows]) => (<div key={g}><div className="pm-grp">{g}</div>
          {rows.map(([k, label]) => { const on = !deny.has(k); return (
            <button type="button" key={k} className="pm-row" onClick={() => flip(k)} aria-pressed={on}><span>{label}</span><i className={`pm-sw ${on ? 'on' : ''}`} /></button>); })}
        </div>))}
        {deny.size > 0 && <button type="button" className="btn" style={{ marginTop: 8 }} onClick={() => onChange({ ...(perms || {}), deny: [] })}>Switch everything back on</button>}
      </>}
    </div>);
}
function UserForm({ u, stores, leads = [], rolePerms = {}, onClose, onSaved }) {
  const { me } = useApp();
  const remove = async () => { if (!window.confirm(`Delete ${u.name} for good?`)) return; try { await api.post(`/admin/users/${u.id}/delete`); onSaved(); } catch (e) { setErr(e.message); } };
  const [f, setF] = useState(u); const [err, setErr] = useState(''); const isNew = !u.id;
  // working hours (start, finish, day off) live here with the rest of the person's details
  const hStore = f.role === 'owner' ? (f.works_in || null) : (u.role !== 'owner' ? (u.store_ids || [])[0] || null : null);
  const hasHours = !isNew && !!hStore;
  const [hrs, setHrs] = useState(null); const [hrsOn, setHrsOn] = useState(false);
  useEffect(() => { if (!hasHours) return; api.get(`/attendance/staff?store_id=${hStore}`).then((rows) => { const r = rows.find((x) => x.id === u.id); const t = (n) => (n == null ? '' : `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`); setHrs({ start: t(r?.start_min), end: t(r?.end_min), off: r?.day_off == null ? '' : String(r.day_off) }); }).catch(() => {}); }, [hStore]); // eslint-disable-line react-hooks/exhaustive-deps
  const setH = (k, v) => { setHrs((h) => ({ ...h, [k]: v })); setHrsOn(true); };
  const save = async () => {
    try {
      const body = { manager_id: f.manager_id || '', name: f.name, role: f.role, store_ids: f.store_ids, email: f.email || null, lang: f.lang, perms: ['owner', 'shareholder'].includes(f.role) ? {} : (f.perms || {}), salary_usd: f.salary_usd === '' || f.salary_usd == null ? 0 : Number(f.salary_usd), phones: (f.phones || []).map((x) => x.trim()).filter(Boolean), ...(f.role === 'owner' && !f.is_super ? { works_in: f.works_in || null } : {}) };
      if (f.password) body.password = f.password; if (f.pin) body.pin = f.pin; if (f.pin_length) body.pin_length = Number(f.pin_length);
      if (isNew) await api.post('/admin/users', body); else await api.put(`/admin/users/${u.id}`, { ...body, active: f.active });
      if (hasHours && hrs && hrsOn) await api.post('/attendance/hours', { store_id: hStore, user_id: u.id, start: hrs.start, end: hrs.end, day_off: hrs.off });
      onSaved();
    } catch (e) { setErr(e.message); }
  };
  return (
    <Modal title={isNew ? 'Add staff' : u.name} onClose={onClose}>
      {f.is_super && <p className="small muted"><Ic k="crown" h={45} s={16} />Super admin: the one account that can never be removed, switched off or changed by anyone else.</p>}
      <label>Name</label><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
      {!isNew && <div className="row" style={{ alignItems: 'center', gap: 12, margin: '10px 0' }}>
        <Avatar name={f.name} photo={f.photo} hue={[...String(f.name || '?')].reduce((h, c) => (h * 31 + c.codePointAt(0)) % 360, 0)} size={56} />
        <label className="btn" style={{ cursor: 'pointer', textTransform: 'none', margin: 0 }}>{f.photo ? 'Change photo' : 'Add photo'}<input type="file" accept="image/*" hidden onChange={async (e) => { const file = e.target.files && e.target.files[0]; e.target.value = ''; if (!file) return; setErr(''); try { const photo = await squarePhoto(file); await api.post(`/admin/users/${u.id}/photo`, { photo }); setF({ ...f, photo }); } catch (x) { setErr(x.message); } }} /></label>
        {f.photo && <button type="button" className="btn" onClick={async () => { setErr(''); try { await api.post(`/admin/users/${u.id}/photo`, { photo: null }); setF({ ...f, photo: null }); } catch (x) { setErr(x.message); } }}>Remove</button>}
      </div>}
      <label>Role</label><Choice value={f.role} onChange={(v) => setF({ ...f, role: String(v) })} label="Role" options={[{ value: 'cashier', label: 'Cashier' }, { value: 'manager', label: 'Store manager' }, ...((me.is_super || f.role === 'owner') ? [{ value: 'owner', label: 'Owner' }] : [])]} />
      {!['owner', 'shareholder'].includes(f.role) && <><label>Stores</label><div className="row wrap">{stores.map((s) => <button key={s.id} className={`chip ${f.store_ids.includes(s.id) ? 'on' : ''}`} onClick={() => setF({ ...f, store_ids: f.store_ids.includes(s.id) ? f.store_ids.filter((x) => x !== s.id) : [...f.store_ids, s.id] })} title={s.code}>{s.name}</button>)}</div></>}
      {isNew && f.role !== 'cashier' && <><label>Email</label><input value={f.email || ''} onChange={(e) => setF({ ...f, email: e.target.value })} /><label>Password (8+ characters)</label><input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></>}
      {isNew && f.role === 'cashier' && <><label>PIN (4–6 digits; it signs in by itself once all digits are typed)</label><input inputMode="numeric" value={f.pin} onChange={(e) => setF({ ...f, pin: e.target.value })} />{f.pin === '1212' && <p className="small muted">Default PIN 1212. They must choose their own PIN the first time they sign in.</p>}</>}
      {!isNew && !['owner', 'shareholder'].includes(f.role) && <PermSwitches role={f.role} perms={f.perms} rolePerms={rolePerms} onChange={(perms) => setF({ ...f, perms })} />}
      {!['owner', 'shareholder'].includes(f.role) && f.role !== 'manager' && leads.length > 0 && <><label>Reports to</label><div className="row wrap" style={{ gap: 8 }}><button type="button" className={`chip ${!f.manager_id ? 'on' : ''}`} onClick={() => setF({ ...f, manager_id: '' })}>No one</button>{leads.map((l) => <button type="button" key={l.id} className={`chip ${f.manager_id === l.id ? 'on' : ''}`} onClick={() => setF({ ...f, manager_id: l.id })}>{l.name}</button>)}</div></>}
      {!isNew && f.role === 'owner' && !f.is_super && <div className="card" style={{ marginTop: 10 }}>
        <b>Works in a shop</b>
        <p className="muted small" style={{ margin: '4px 0 8px' }}>Use this when an owner is also working in a shop. He keeps all his owner access, and after he clocks in he shows on that shop's attendance board like the staff.</p>
        <div className="row wrap" style={{ gap: 6 }}><button type="button" className={`chip ${!f.works_in ? 'on' : ''}`} onClick={() => setF({ ...f, works_in: null })}>No</button>{stores.filter((s) => s.kind !== 'warehouse').map((s) => <button key={s.id} type="button" className={`chip ${Number(f.works_in) === s.id ? 'on' : ''}`} onClick={() => setF({ ...f, works_in: s.id })}>{s.name}</button>)}</div>
      </div>}
      <label>Phone numbers (optional)</label>
      {(f.phones?.length ? f.phones : ['']).map((p, i, arr) => (
        <div className="row" style={{ gap: 8, marginBottom: 6 }} key={i}>
          <input type="tel" inputMode="tel" value={p} placeholder={i === 0 ? 'Main number' : 'Another number'} onChange={(e) => setF({ ...f, phones: arr.map((x, j) => (j === i ? e.target.value : x)) })} style={{ width: 220 }} />
          {arr.length > 1 && <button type="button" className="btn" aria-label="Remove number" onClick={() => setF({ ...f, phones: arr.filter((_, j) => j !== i) })}><NavIcon k="x" /></button>}
        </div>))}
      {(f.phones?.length || 1) < 5 && <button type="button" className="btn" onClick={() => setF({ ...f, phones: [...(f.phones?.length ? f.phones : ['']), ''] })}>+ Add another number</button>}
      <label>Monthly salary (USD)</label><MoneyInput value={f.salary_usd ?? ''} onChange={(e) => setF({ ...f, salary_usd: e.target.value })} style={{ width: 160 }} />
      {hasHours && hrs && <div className="card" style={{ marginTop: 10 }}>
        <b>Working hours</b>
        <p className="muted small" style={{ margin: '4px 0 8px' }}>This person is late only after their own start time. Leave blank to use the shop's time.</p>
        <div className="row" style={{ gap: 10 }}>
          <div style={{ flex: 1 }}><label>Starts</label><input type="time" value={hrs.start} onChange={(e) => setH('start', e.target.value)} /></div>
          <div style={{ flex: 1 }}><label>Finishes</label><input type="time" value={hrs.end} onChange={(e) => setH('end', e.target.value)} /></div>
        </div>
        <label>Day off</label>
        <div className="row wrap" style={{ gap: 6 }}>{[['', 'None'], ['0', 'Sun'], ['1', 'Mon'], ['2', 'Tue'], ['3', 'Wed'], ['4', 'Thu'], ['5', 'Fri'], ['6', 'Sat']].map(([v, n]) => <button key={n} type="button" className={`chip ${hrs.off === v ? 'on' : ''}`} onClick={() => setH('off', v)}>{n}</button>)}</div>
      </div>}
      {!isNew && f.role === 'cashier' && <><label>How many digits is this person’s PIN? (so it signs in by itself)</label><Choice value={f.pin_length || ''} onChange={(v) => setF({ ...f, pin_length: String(v) })} label="PIN digits" options={[{ value: '', label: 'Not set (shows OK)' }, { value: '4', label: '4 digits' }, { value: '5', label: '5 digits' }, { value: '6', label: '6 digits' }]} /></>}
      {!isNew && me.role === 'owner' && f.id !== me.id && f.role !== 'shareholder' && (me.is_super || f.role !== 'owner') && (
        <div className="card" style={{ marginTop: 10 }}>
          <b>{f.role === 'cashier' ? 'Set a new PIN' : 'Set a new password'}</b>
          <div className="row" style={{ marginTop: 6 }}>
            <input type={f.role === 'cashier' ? 'text' : 'password'} inputMode={f.role === 'cashier' ? 'numeric' : undefined} value={f.newcred || ''} onChange={(e) => setF({ ...f, newcred: e.target.value })} placeholder={f.role === 'cashier' ? '4 to 6 digits' : '8+ characters'} style={{ maxWidth: 200 }} />
            <button className="btn" disabled={!f.newcred} onClick={async () => { setErr(''); try { await api.post(`/admin/users/${f.id}/reset`, f.role === 'cashier' ? { pin: f.newcred } : { password: f.newcred }); setF({ ...f, newcred: '', pin_length: f.role === 'cashier' ? String(f.newcred).length : f.pin_length }); setErr('Saved. Tell them the new one.'); } catch (e) { setErr(e.message); } }}>Save</button>
          </div>
        </div>)}
      {!isNew && <label style={{ textTransform: 'none', fontSize: 15, color: 'var(--text)' }}><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} style={{ width: 20, height: 20, minHeight: 0, marginRight: 8 }} />Active</label>}
      {err && <div className="error">{err}</div>}
      <div className="modal-foot">
        <button className="btn primary big" style={{ flex: 1 }} onClick={save}>Save</button>
        {!isNew && u.id !== me.id && !u.is_super && (me.is_super || u.role !== 'owner') && <button className="btn big" style={{ color: '#c0392b' }} onClick={remove}>Delete person</button>}
      </div>
    </Modal>
  );
}

function CatBlock({ c, run }) {
  const [sub, setSub] = useState('');
  return (
    <div style={{ border: '1px solid var(--line)', borderRadius: 14, padding: '10px 12px' }}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <b>{c.name}</b>
        {c.name !== 'Salary' && <button className="btn" style={{ padding: '0 10px', minHeight: 30 }} onClick={() => window.confirm(`Delete category “${c.name}”? Old expenses keep their label.`) && run(() => api.post(`/expense-categories/${c.id}/delete`))}><Ic k="x" h={8} s={16} /></button>}
      </div>
      <div className="row wrap" style={{ margin: '8px 0' }}>
        {(c.subs || []).map((x) => <span key={x} className="chip" style={{ minHeight: 32, padding: '2px 4px 2px 6px' }}>{SUB_ICON[String(x).toLowerCase()] && <MiniIcon k={SUB_ICON[String(x).toLowerCase()][0]} h={SUB_ICON[String(x).toLowerCase()][1]} />}<span style={{ marginLeft: 6 }}>{x}</span><button className="btn" style={{ marginLeft: 6, padding: '0 8px', minHeight: 0, border: 0 }} onClick={() => window.confirm(`Remove sub-category “${x}”?`) && run(() => api.post(`/expense-categories/${c.id}/subs/delete`, { name: x }))}><Ic k="x" h={8} s={16} /></button></span>)}
        {!(c.subs || []).length && <span className="muted small">No sub-categories yet.</span>}
      </div>
      <div className="row"><input placeholder={`Add sub-category to ${c.name}`} value={sub} onChange={(e) => setSub(e.target.value)} className="grow" /><button className="btn" onClick={() => run(async () => { await api.post(`/expense-categories/${c.id}/subs`, { name: sub }); setSub(''); })}>Add</button></div>
    </div>
  );
}

function Categories() {
  const [rows, setRows] = useState([]); const [name, setName] = useState(''); const [err, setErr] = useState(''); const [req, setReq] = useState('50');
  const load = () => { api.get('/expense-categories').then(setRows); api.get('/expense-settings').then((d) => setReq(String(d.photo_required_cents / 100))).catch(() => {}); };
  useEffect(() => { load(); }, []);
  const run = async (fn) => { setErr(''); try { await fn(); load(); } catch (e) { setErr(e.message); } };
  return (
    <div className="card" style={{ maxWidth: 620 }}>
      <h3>Receipt photo rule</h3><p className="muted small">Expenses at or above this amount must have a receipt photo (0 = never required).</p>
      <div className="row" style={{ margin: '8px 0 18px' }}><span>$</span><MoneyInput value={req} onChange={(e) => setReq(e.target.value)} style={{ width: 120 }} /><button className="btn" onClick={() => run(() => api.post('/expense-settings', { photo_required_usd: Number(req) }))}>Save</button></div>
      <h3>Expense categories</h3><p className="muted small">These appear in the Expenses screen. Add sub-categories under a category (for example Delivery → Grab). “Salary” is needed by payroll and stays.</p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, margin: '10px 0' }}>{rows.map((c) => <CatBlock key={c.id} c={c} run={run} />)}</div>
      <div className="row"><input placeholder="New category" value={name} onChange={(e) => setName(e.target.value)} className="grow" /><button className="btn primary" onClick={() => run(async () => { await api.post('/expense-categories', { name }); setName(''); })}>Add category</button></div>
      {err && <div className="error">{err}</div>}
    </div>
  );
}

function Rate() {
  const { me, reload } = useApp(); const [v, setV] = useState(me.rate); const [err, setErr] = useState(''); const [toast, show] = useToast();
  return (<div className="card" style={{ maxWidth: 420 }}><label>Riel per 1 US dollar (used on new sales)</label><MoneyInput decimals={0} value={v} onChange={(e) => setV(e.target.value)} />{err && <div className="error">{err}</div>}
    <button className="btn primary" style={{ marginTop: 12 }} disabled={!me.perms.includes('rates.set')} onClick={async () => { try { await api.post('/rates', { khr_per_usd: Number(v) }); show('Rate saved'); reload(); } catch (e) { setErr(e.message); } }}>Save rate</button>{toast}</div>);
}

function AuditActions() {
  const [rows, setRows] = useState(null); const { me } = useApp();
  useEffect(() => { api.get('/admin/audit?limit=200').then(setRows).catch(() => setRows([])); }, []);
  if (!me.perms.includes('audit.view')) return <p className="muted">Not available for your role.</p>;
  return (<div className="card" style={{ overflow: 'auto' }}><table><thead><tr><th>When</th><th>Who</th><th>What</th></tr></thead><tbody>{(rows || []).map((r) => <tr key={r.id}><td>{dt(r.ts)}</td><td>{r.user_name}</td><td>{r.action}<div className="small muted">{r.detail && String(r.detail).slice(0, 120)}</div></td></tr>)}</tbody></table></div>);
}

const COL = { sales: 'sale', returns: 'return', expenses: 'expense', income: 'income entry', incomePending: 'invoice waiting for approval', attendance: 'attendance record', shifts: 'cash shift', transfers: 'stock transfer', approvals: 'approval', customers: 'customer', alterations: 'alteration job', balances: 'customer balance', balancePayments: 'balance payment', designs: 'product', items: 'product size/colour', costs: 'product cost', users: 'staff account', staffDirectory: 'staff profile', stores: 'shop', settings: 'setting', expenseCategories: 'expense category', shareholders: 'shareholder', capitalPayments: 'capital payment', profitPayouts: 'profit payout', profitCloses: 'profit close', brands: 'brand', types: 'type', colours: 'colour', stocktakes: 'stock count' };
const ACT = { delete: { verb: 'deleted', icon: 'trash', h: 5 }, update: { verb: 'edited', icon: 'edit', h: 45 }, create: { verb: 'added', icon: 'plus', h: 140 } };
// Written by the server itself, so nobody can fake it or erase it from the app. Owners only.
function ChangeLog() {
  const { me } = useApp(); const [rkey, setRkey] = useState('today'); const [custom, setCustom] = useState({ from: addDays(todayISO(), -6), to: todayISO() });
  const [act, setAct] = useState('all'); const [who, setWho] = useState('all'); const [rows, setRows] = useState(null); const [err, setErr] = useState('');
  const rng = rangeOf(rkey, todayISO().slice(0, 7), custom); const stores = me.stores;
  useEffect(() => { if (rkey === 'custom' && !(rng.from && rng.to && rng.from <= rng.to)) return; setRows(null); api.get(`/change-log?from=${rng.from}&to=${rng.to}`).then((d) => setRows(d.rows)).catch((e) => { setErr(e.message); setRows([]); }); }, [rkey, rng.from, rng.to]); // eslint-disable-line react-hooks/exhaustive-deps
  const names = [...new Set((rows || []).map((r) => r.user_name))];
  const shown = (rows || []).filter((r) => (act === 'all' || r.action === act) && (who === 'all' || r.user_name === who));
  const count = (k) => (rows || []).filter((r) => r.action === k).length;
  return (
    <div className="card">
      <p className="muted small">Every record that was added, edited or deleted, with who did it and when. The server writes this, so it cannot be changed or removed from the app.</p>
      <div className="xp-ranges"><div className="xp-seg"><Choice small value={rkey} onChange={(v) => setRkey(String(v))} label="Period" options={RANGES.filter((x) => ['today', 'yesterday', 'week', 'month', 'custom'].includes(x[0])).map(([k, en]) => ({ value: k, label: en }))} /></div>
        {rkey === 'custom' && <div className="row xp-custom"><span className="muted small">From</span><input type="date" value={custom.from} max={custom.to} onChange={(e) => setCustom({ ...custom, from: e.target.value })} /><span className="muted small">To</span><input type="date" value={custom.to} min={custom.from} onChange={(e) => setCustom({ ...custom, to: e.target.value })} /></div>}</div>
      <div className="row" style={{ gap: 12, flexWrap: 'wrap', margin: '4px 0 10px' }}>
        <Choice small value={act} onChange={(v) => setAct(String(v))} label="What" options={[{ value: 'all', label: `All (${(rows || []).length})` }, { value: 'delete', label: `Deleted (${count('delete')})`, icon: 'trash', h: 5 }, { value: 'update', label: `Edited (${count('update')})`, icon: 'edit', h: 45 }, { value: 'create', label: `Added (${count('create')})`, icon: 'plus', h: 140 }]} />
        {names.length > 1 && <Choice small value={who} onChange={(v) => setWho(String(v))} label="Person" options={[{ value: 'all', label: 'Everyone' }, ...names.map((n) => ({ value: n, label: n }))]} />}
      </div>
      {err && <div className="error">{err}</div>}
      {rows === null && !err && <p className="muted">Loading…</p>}
      {shown.map((r) => { const a = ACT[r.action] || ACT.update; const shop = stores.find((x) => x.id === r.store_id)?.name; return (
        <div className="xp-row" key={r.id} style={{ alignItems: 'flex-start' }}>
          <span className="ico" style={{ '--h': a.h, flex: 'none' }}><NavIcon k={a.icon} /></span>
          <div className="xp-rowmain"><div><b>{r.user_name}</b> <span style={r.action === 'delete' ? { color: 'var(--danger, #c0392b)', fontWeight: 600 } : undefined}>{a.verb}</span> {COL[r.col] || r.col}</div>
            <div className="muted small">{r.summary}{shop ? ` · ${shop}` : ''}</div>
            {r.changes.length > 0 && <details className="small"><summary>{r.changes.length} change{r.changes.length > 1 ? 's' : ''}</summary>{r.changes.map((c) => <div key={c.f}><b>{c.f}</b>: <span className="muted">{c.b ?? '—'}</span> → {c.a ?? '—'}</div>)}</details>}
          </div>
          <span className="muted small" style={{ whiteSpace: 'nowrap' }}>{dt(r.ts)}</span>
        </div>); })}
      {rows && !shown.length && !err && <p className="muted">Nothing in this period.</p>}
    </div>
  );
}

function Audit() {
  const { me } = useApp(); const [view, setView] = useState('changes'); const owner = me.perms.includes('settings.manage');
  if (!me.perms.includes('audit.view')) return <p className="muted">Not available for your role.</p>;
  return (<div>
    {owner && <div style={{ margin: '0 0 10px' }}><Choice small value={view} onChange={(v) => setView(String(v))} label="Log" options={[{ value: 'changes', label: 'Edits & deletes', icon: 'edit', h: 45 }, { value: 'actions', label: 'All actions', icon: 'history', h: 210 }]} /></div>}
    {owner && view === 'changes' ? <ChangeLog /> : <AuditActions />}
  </div>);
}

// TESTING ONLY: remove this tab, the /admin/reset-test route and the testReset() rule when the app goes live.
function TestReset() {
  const [word, setWord] = useState(''); const [cat, setCat] = useState(false); const [capx, setCapx] = useState(false); const [err, setErr] = useState(''); const [ok, setOk] = useState(''); const [busy, setBusy] = useState(false);
  const go = async () => {
    setErr(''); setOk(''); setBusy(true);
    try { const r = await api.post('/admin/reset-test', { confirm: word, catalogue: cat, capital: capx }); setOk(`Done. ${r.removed} records cleared.`); setWord(''); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <div className="card" style={{ maxWidth: 520 }}>
      <h3>Reset test data</h3>
      <p className="muted">Sets the app back to zero: sales, receipts, shifts, stock counts, transfers, customers, expenses, income, attendance, daily tasks, profit shares and the activity log. Stores, staff accounts, exchange rate and settings are kept.</p>
      <label className="row" style={{ textTransform: 'none', fontSize: 14, color: 'var(--text)' }}><input type="checkbox" style={{ width: 20, minHeight: 20 }} checked={cat} onChange={(e) => setCat(e.target.checked)} />Also delete all products (the catalogue)</label>
      <label className="row" style={{ textTransform: 'none', fontSize: 14, color: 'var(--text)' }}><input type="checkbox" style={{ width: 20, minHeight: 20 }} checked={capx} onChange={(e) => setCapx(e.target.checked)} />Also delete shareholders and capital payments</label>
      <p className="small muted">This cannot be undone. Type RESET to confirm.</p>
      <input value={word} onChange={(e) => setWord(e.target.value)} placeholder="RESET" />
      {err && <div className="error">{err}</div>}{ok && <p style={{ color: 'var(--ok)' }}>{ok}</p>}
      <button className="btn danger" style={{ marginTop: 12 }} disabled={word !== 'RESET' || busy} onClick={go}>{busy ? 'Clearing…' : 'Reset now'}</button>
    </div>
  );
}

function Telegram() {
  const [f, setF] = useState(null); const [msg, setMsg] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => { api.get('/telegram').then((d) => setF({ enabled: d.enabled, chat_id: d.chat_id })).catch((e) => setErr(e.message)); }, []);
  if (!f) return err ? <div className="error">{err}</div> : null;
  const save = async () => { setErr(''); setMsg(''); setBusy(true); try { await api.post('/telegram', f); setMsg('Saved.'); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  const test = async () => { setErr(''); setMsg(''); setBusy(true); try { await api.post('/telegram', f); await api.post('/telegram/test'); setMsg('Test message sent. Check Telegram.'); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  return (
    <div className="card" style={{ maxWidth: 560 }}>
      <h3>Daily sales summary on Telegram</h3>
      <p className="muted small">Every night at 9:30 PM the server sends the day’s sales, cash, KHQR and expenses for each shop to your Telegram chat. Warehouses are not included.</p>
      <label style={{ display: 'flex', gap: 10, alignItems: 'center', textTransform: 'none', fontSize: 15, color: 'var(--text)' }}><input type="checkbox" checked={f.enabled} onChange={(e) => setF({ ...f, enabled: e.target.checked })} style={{ width: 22, height: 22, minHeight: 0 }} /><b>Send it every night</b></label>
      <label>Telegram chat ID</label><input inputMode="numeric" value={f.chat_id} onChange={(e) => setF({ ...f, chat_id: e.target.value })} placeholder="e.g. 123456789 or -1001234567890" />
      {err && <div className="error">{err}</div>}{msg && <div className="muted small" style={{ marginTop: 8 }}>{msg}</div>}
      <div className="row" style={{ marginTop: 12 }}><button className="btn primary" disabled={busy} onClick={save}>Save</button><button className="btn" disabled={busy} onClick={test}>Send a test now</button></div>
    </div>
  );
}


// Owner only: bring in old expenses from a reviewed sheet saved as CSV (Date, What, Category, Amount, Currency, Paid by, Import).
function parseCsv(text) {
  const out = []; let row = []; let cell = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); out.push(row); row = []; cell = ''; } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); out.push(row); }
  return out;
}
const isoDate = (v) => { const t = String(v || '').trim(); if (/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(0, 10); const m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : ''; };
function rowsFromCsv(text) {
  const all = parseCsv(text); const hi = all.findIndex((r) => r.map((x) => x.trim().toLowerCase()).includes('date') && r.map((x) => x.trim().toLowerCase()).includes('amount'));
  if (hi < 0) throw new Error('This file has no Date and Amount columns.');
  const h = all[hi].map((x) => x.trim().toLowerCase()); const ix = (n) => h.indexOf(n);
  const get = (r, n) => (ix(n) >= 0 ? String(r[ix(n)] ?? '').trim() : '');
  if (ix('category') < 0) return all.slice(hi + 1).filter((r) => get(r, 'date')).map((r) => ({ kind: 'income', date: isoDate(get(r, 'date')), amount: Number(get(r, 'amount').replace(/,/g, '')), ref: get(r, 'ref'), note: get(r, 'note') }));
  return all.slice(hi + 1).filter((r) => get(r, 'import').toUpperCase() === 'TRUE' && get(r, 'date')).map((r) => ({ date: isoDate(get(r, 'date')), category: get(r, 'category'), amount: Number(get(r, 'amount').replace(/,/g, '')), currency: get(r, 'currency').toUpperCase() === 'KHR' ? 'KHR' : 'USD', paid_by: get(r, 'paid by'), note: get(r, 'what') }));
}
function ImportOld() {
  const [stores, setStores] = useState([]); const [sid, setSid] = useState(null); const [rows, setRows] = useState(null); const [prev, setPrev] = useState(null); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [done, setDone] = useState(null);
  useEffect(() => { api.get('/public/stores').then((s) => { setStores(s); setSid((x) => x ?? s[0]?.id); }); }, []);
  const check = async (r, store) => { setErr(''); setPrev(null); if (!r || !store) return; try { setPrev(await api.post(r[0]?.kind === 'income' ? '/income/import' : '/expenses/import', { store_id: store, rows: r, dry_run: true })); } catch (e) { setErr(e.message); } };
  const pick = async (e) => { const f = e.target.files?.[0]; if (!f) return; setDone(null); try { const r = rowsFromCsv(await f.text()); setRows(r); await check(r, sid); } catch (x) { setRows(null); setPrev(null); setErr(x.message); } e.target.value = ''; };
  const go = async () => { setBusy(true); setErr(''); try { setDone(await api.post(rows[0]?.kind === 'income' ? '/income/import' : '/expenses/import', { store_id: sid, rows })); setPrev(null); setRows(null); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  const usd = (n) => `$${Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })}`; const khr = (n) => `${Number(n).toLocaleString('en-US')}៛`;
  return (
    <div className="card" style={{ maxWidth: 620 }}>
      <h3>Import old records</h3>
      <p className="muted small">Bring old expenses into one shop from a reviewed sheet saved as CSV. Only rows with Import ticked are used. Rows that are already in Expenses (same day, category and amount) are skipped, so it is safe to run twice.</p>
      <label>Shop</label><Choice value={sid} onChange={(v) => { setSid(v); check(rows, v); }} label="Store" options={stores.map((s) => ({ value: s.id, label: s.name }))} />
      <div className="row" style={{ margin: '14px 0' }}><label className="btn" style={{ cursor: 'pointer' }}>Choose the CSV file<input type="file" accept=".csv,text/csv" onChange={pick} style={{ display: 'none' }} /></label></div>
      {prev && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, margin: '10px 0' }}>
          <div><b>{prev.to_add}</b> to add · <b>{prev.skipped}</b> already there (skipped)</div>
          <div className="muted small">Total to add: {usd(prev.total_usd)}{prev.total_khr ? ` and ${khr(prev.total_khr)}` : ''}</div>
          {prev.new_categories.length > 0 && <div className="muted small">New categories: {prev.new_categories.join(', ')}</div>}
          <div className="row"><button className="btn primary" disabled={busy || !prev.to_add} onClick={go}>Import {prev.to_add} rows</button></div>
        </div>
      )}
      {done && <div className="muted" style={{ margin: '10px 0' }}>Done. Added {done.added}, skipped {done.skipped}. They are in Expenses or Income, and in the Activity log.</div>}
      {err && <div className="error">{err}</div>}
    </div>
  );
}

// Owner only: pick the exported photos plus the map file, and each photo set is attached to the matching income row (same shop, day and amount).
function AttachPhotos() {
  const [stores, setStores] = useState([]); const [sid, setSid] = useState(null); const [msg, setMsg] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => { api.get('/public/stores').then((s) => { setStores(s); setSid((x) => x ?? s[0]?.id); }); }, []);
  const run = async (e) => {
    const files = [...(e.target.files || [])]; e.target.value = ''; setErr(''); setMsg('');
    const mapFile = files.find((f) => /\.json$/i.test(f.name)); if (!mapFile) { setErr('Select the map .json file together with the photos.'); return; }
    setBusy(true);
    try {
      const map = JSON.parse(await mapFile.text()); const byName = new Map(files.map((f) => [f.name, f])); let ok = 0, miss = 0, nofile = 0;
      for (const [i, it] of map.entries()) {
        setMsg(`Working… ${i + 1} / ${map.length}`);
        const fs = (it.files || []).map((n) => byName.get(n)).filter(Boolean); if (!fs.length) { nofile += 1; continue; }
        const photos = await shrinkAll(fs); const r = await api.post('/income/attach', { store_id: sid, date: it.date, amount: it.amount, photos }); if (r.attached) ok += 1; else miss += 1;
      }
      setMsg(`Done. Photos attached to ${ok} rows. No matching row for ${miss}. Photo files missing for ${nofile}.`);
    } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  return (
    <div className="card" style={{ maxWidth: 620, marginTop: 16 }}>
      <h3>Attach photos to imported income</h3>
      <p className="muted small">Choose the shop, then select the photo files and the map file together. Each row gets its receipt and bank photos (up to 3).</p>
      <label>Shop</label><Choice value={sid} onChange={setSid} label="Store" options={stores.map((s) => ({ value: s.id, label: s.name }))} />
      <div className="row" style={{ margin: '14px 0' }}><label className="btn" style={{ cursor: 'pointer' }}>Choose photos + map<input type="file" multiple accept="image/*,.json,application/json" onChange={run} disabled={busy} style={{ display: 'none' }} /></label></div>
      {msg && <div className="muted">{msg}</div>}{err && <div className="error">{err}</div>}
    </div>
  );
}

// Which Telegram group belongs to which shop, which AI reads the invoice photos, and the 10 PM totals.
function InvoiceSettings() {
  const { me } = useApp(); const [f, setF] = useState(null); const [msg, setMsg] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [conn, setConn] = useState(null);
  const connect = async (check) => { setBusy(true); setErr(''); try { setConn(await api.post('/invoice-settings/connect', { check })); } catch (e) { if (!check) setErr(e.message); } finally { setBusy(false); } };
  useEffect(() => { connect(true); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const shops = me.stores.filter((s) => s.kind !== 'warehouse');
  const load = () => api.get('/invoice-settings').then(setF).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  if (!f) return err ? <div className="error">{err}</div> : null;
  const link = (chat, v) => { const g = { ...f.groups }; delete g[chat]; let og = f.ownerGroup === chat ? '' : f.ownerGroup; if (v === 'owner') og = chat; else if (v) g[chat] = Number(v); setF({ ...f, groups: g, ownerGroup: og }); };
  const save = async () => { setErr(''); setMsg(''); setBusy(true); try { await api.post('/invoice-settings', f); setMsg('Saved.'); return true; } catch (e) { setErr(e.message); return false; } finally { setBusy(false); } };
  const test = async () => { if (!(await save())) return; setBusy(true); try { await api.post('/invoice-settings/test'); setMsg('Test totals sent to the linked groups. Check Telegram.'); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  const known = new Set(f.seen.map((g) => g.chat_id)); const extra = [...Object.keys(f.groups), ...(f.ownerGroup ? [f.ownerGroup] : [])].filter((k) => !known.has(k));
  const rows = [...f.seen.map((g) => ({ id: g.chat_id, title: g.title })), ...extra.map((k) => ({ id: k, title: k }))];
  return (
    <div className="card" style={{ maxWidth: 680 }}>
      <h3>Invoices from the shop Telegram groups</h3>
      <p className="muted small">The bot reads invoice photos posted in each shop’s group. Each one waits on the Income page (“Waiting for approval”) until a manager or owner approves it. At 9:45 PM approvers are reminded, and at 10:00 PM each group gets its own shop’s total of approved sales.</p>
      <div className="row" style={{ alignItems: 'center', gap: 12, marginBottom: 12 }}><button className="btn primary" disabled={busy} onClick={() => connect(false)}>{conn && conn.connected ? 'Reconnect Telegram' : 'Connect Telegram'}</button><span className="muted small">{conn ? (conn.connected ? `Connected${conn.pending ? ` · ${conn.pending} waiting` : ''}${conn.last_error ? ` · last error: ${conn.last_error}` : ''}` : 'Not connected yet') : 'One press links the bot to the app. Nothing to type.'}</span></div>
      <label style={{ display: 'flex', gap: 10, alignItems: 'center', textTransform: 'none', fontSize: 15, color: 'var(--text)' }}><input type="checkbox" checked={f.enabled} onChange={(e) => setF({ ...f, enabled: e.target.checked })} style={{ width: 22, height: 22 }} />Read invoices from the groups</label>
      <label style={{ display: 'flex', gap: 10, alignItems: 'center', textTransform: 'none', fontSize: 15, color: 'var(--text)' }}><input type="checkbox" checked={f.totals} onChange={(e) => setF({ ...f, totals: e.target.checked })} style={{ width: 22, height: 22 }} />Send reminder and 10 PM shop totals</label>
      <label>Which AI reads the photos</label>
      <Choice value={f.provider} onChange={(v) => setF({ ...f, provider: String(v) })} label="AI" options={[{ value: 'gemini', label: 'Gemini (Google)' }, { value: 'claude', label: 'Claude' }]} />
      <label>Telegram groups the bot can see</label>
      {!rows.length && <p className="muted small">None yet. Add the bot to each shop group and post any message there, then come back and press Refresh.</p>}
      {rows.map((g) => <div key={g.id} style={{ marginBottom: 12 }}><b>{g.title || g.id}</b> <span className="muted small">{g.id}</span>
        <Choice small value={f.ownerGroup === g.id ? 'owner' : f.groups[g.id] ? String(f.groups[g.id]) : ''} onChange={(v) => link(g.id, String(v))} label="Shop" options={[{ value: '', label: 'Not linked' }, ...shops.map((s) => ({ value: String(s.id), label: s.name })), { value: 'owner', label: 'Owner team (gets all 4 reports)' }]} /></div>)}
      {err && <div className="error">{err}</div>}{msg && <div className="muted small" style={{ marginTop: 8 }}>{msg}</div>}
      <div className="row" style={{ marginTop: 12 }}><button className="btn primary" disabled={busy} onClick={save}>Save</button><button className="btn" disabled={busy} onClick={load}>Refresh</button><button className="btn" disabled={busy} onClick={test}>Save and send a test total now</button></div>
    </div>
  );
}

function ChecklistSettings() {
  const [f, setF] = useState(null); const [msg, setMsg] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => { api.get('/checklist/config').then((d) => setF({ enabled: d.enabled, chat_id: d.chat_id, tasks: d.tasks, from: d.from, to: d.to })).catch((e) => setErr(e.message)); }, []);
  if (!f) return err ? <div className="error">{err}</div> : null;
  const setTask = (i, k, v) => setF({ ...f, tasks: f.tasks.map((t, j) => (j === i ? { ...t, [k]: v } : t)) });
  const save = async () => { setErr(''); setMsg(''); setBusy(true); try { await api.post('/checklist/config', f); setMsg('Saved.'); return true; } catch (e) { setErr(e.message); return false; } finally { setBusy(false); } };
  const test = async () => { if (!(await save())) return; setBusy(true); setMsg(''); try { await api.post('/checklist/test'); setMsg('Test messages sent. Check the managers’ Telegram group.'); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  return (
    <div className="card" style={{ maxWidth: 680 }}>
      <h3>Daily checklist for shop managers</h3>
      <p className="muted small">Managers tick these tasks in the app every day (menu: Daily tasks). The server posts to ONE Telegram group: at 8:00 AM the late alterations of every shop plus today’s task list, and at 7:00 PM a reminder if any shop has not ticked everything yet (nothing is sent when all shops are done).</p>
      <label style={{ display: 'flex', gap: 10, alignItems: 'center', textTransform: 'none', fontSize: 15, color: 'var(--text)' }}><input type="checkbox" checked={f.enabled} onChange={(e) => setF({ ...f, enabled: e.target.checked })} style={{ width: 22, height: 22, minHeight: 0 }} /><b>Send to the managers’ group every day</b></label>
      <label>Managers’ Telegram group ID</label><input inputMode="numeric" value={f.chat_id} onChange={(e) => setF({ ...f, chat_id: e.target.value })} placeholder="e.g. -1001234567890" />
      <label>Ticking is allowed between</label><div className="row"><input type="time" value={f.from || '07:00'} onChange={(e) => setF({ ...f, from: e.target.value })} style={{ width: 130 }} /><span>and</span><input type="time" value={f.to || '21:30'} onChange={(e) => setF({ ...f, to: e.target.value })} style={{ width: 130 }} /></div><p className="muted small" style={{ margin: '4px 0 0' }}>Outside these hours managers cannot tick (Cambodia time).</p>
      <label>Tasks (Khmer)</label>
      {f.tasks.map((t, i) => <div key={t.id} className="row" style={{ marginBottom: 8, alignItems: 'flex-start' }}>
        <span className="muted" style={{ width: 22, paddingTop: 12 }}>{i + 1}.</span>
        <div className="grow"><input value={t.km || ''} onChange={(e) => setTask(i, 'km', e.target.value)} placeholder="ខ្មែរ" /><label style={{ display: 'flex', gap: 8, alignItems: 'center', textTransform: 'none', fontSize: 13, color: 'var(--text)', margin: '6px 0 0' }}><input type="checkbox" checked={!!t.photo} onChange={(e) => setTask(i, 'photo', e.target.checked)} style={{ width: 18, height: 18, minHeight: 0 }} /><Ic k="camera" h={200} s={18} />Photo needed to tick</label></div>
        <button className="btn" style={{ minHeight: 44 }} disabled={f.tasks.length < 2} onClick={() => setF({ ...f, tasks: f.tasks.filter((_, j) => j !== i) })} title="Remove this task from the list"><Ic k="x" h={8} s={16} /></button>
      </div>)}
      <button className="btn" disabled={f.tasks.length >= 15} onClick={() => setF({ ...f, tasks: [...f.tasks, { id: `t${Date.now().toString(36)}`, en: '', km: '' }] })}>+ Add a task</button>
      {err && <div className="error">{err}</div>}{msg && <div className="muted small" style={{ marginTop: 8 }}>{msg}</div>}
      <div className="row" style={{ marginTop: 12 }}><button className="btn primary" disabled={busy} onClick={save}>Save</button><button className="btn" disabled={busy} onClick={test}>Save and send a test now</button></div>
      <p className="muted small" style={{ marginTop: 10 }}>To get the group ID: add your Telegram bot to the managers’ group, then send a message in the group and open the bot’s getUpdates page, or add a helper bot such as @RawDataBot to read the group ID (it starts with -100).</p>
    </div>
  );
}

function Backup() {
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [ok, setOk] = useState('');
  const go = async () => {
    setBusy(true); setErr(''); setOk('');
    try {
      const { sheets } = await api.get('/export'); const XLSX = await import('xlsx'); const wb = XLSX.utils.book_new();
      for (const [name, rows] of Object.entries(sheets)) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows.length ? rows : [{ Info: 'No records' }]), name.slice(0, 31));
      const file = `angkor-formal-backup-${new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10)}.xlsx`; XLSX.writeFile(wb, file); setOk(`Saved ${file}`);
    } catch (e) { setErr(e.message || 'Could not export.'); } finally { setBusy(false); }
  };
  return (
    <div className="card" style={{ maxWidth: 520 }}>
      <h3><Ic k="crown" h={45} s={18} />Recovery &amp; backup (super admin only)</h3>
      <p className="muted">Only you, the super admin, see this page. If anyone changes or deletes something by mistake, the <b>Activity log</b> tab shows who did what and when. For big recoveries, Google keeps a daily backup plus a 7-day undo history of the whole database. Only the Google/Firebase account that owns this project can use it (Firebase → Firestore → Disaster recovery). Keep that Google account protected with 2-step verification.</p>
      <h3>Download everything</h3>
      <p className="muted">One Excel file with sales, sale lines, stock, products with cost, expenses, attendance, customers, shareholders, capital payments, balances, alterations and stock counts. Keep a copy somewhere safe, for example once a week. </p>
      {err && <div className="error">{err}</div>}{ok && <p style={{ color: 'var(--ok)' }}>{ok}</p>}
      <button className="btn primary" disabled={busy} onClick={go}>{busy ? 'Preparing…' : <><Ic k="download" h={200} s={18} />Download Excel file</>}</button>
    </div>
  );
}
