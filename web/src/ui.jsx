import { createPortal } from 'react-dom';
import React, { createContext, useContext, useState, useEffect, useRef, useCallback, useLayoutEffect } from 'react';
import { tr } from './i18n.js';

export const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);
export function useT() { const { lang } = useApp(); return (k) => tr(lang, k); }

export function Modal({ title, onClose, children, wide }) {
  // Keep the page behind still while the pop-up is open (scrolling then moves the pop-up, not the page).
  useEffect(() => { const b = document.body; const prev = b.style.overflow; b.style.overflow = 'hidden'; return () => { b.style.overflow = prev; }; }, []);
  useEffect(() => { const h = (e) => e.key === 'Escape' && onClose?.(); window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h); }, [onClose]);
  // Drawn straight into <body> so no page container can ever stack it under the bottom menu.
  const themeCls = (document.querySelector('[class*="theme-"]')?.className.match(/theme-\w+/) || [''])[0];
  return createPortal(
    <div className={themeCls} style={{ display: 'contents' }}><div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="modal" style={wide ? { width: 'min(860px,100%)' } : null} role="dialog" aria-modal="true">
        <div className="row between" style={{ marginBottom: 12 }}><h2>{title || ''}</h2><button className="btn" onClick={onClose} aria-label="Close"><BI k="x" h={20} /></button></div>
        {children}
      </div>
    </div></div>,
    document.body
  );
}

// length > 0: the PIN signs in by itself as soon as that many digits are typed (no OK button).
// length 0 (older accounts whose PIN length is unknown): keep the OK button.
export function PinPad({ onDone, length = 0, error, busy, corner }) {
  const [v, setV] = useState('');
  const auto = length > 0;
  const press = (d) => { if (busy) return; const n = (v + d).slice(0, auto ? length : 6); setV(n); if (auto && n.length === length) setTimeout(() => onDone(n), 120); };
  useEffect(() => {
    const h = (e) => { if (/^\d$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') setV((x) => x.slice(0, -1)); else if (e.key === 'Enter' && !auto && v.length >= 4) onDone(v); };
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h);
  });
  useEffect(() => { if (error) setV(''); }, [error]);
  return (
    <div>
      <div className="dots" aria-label="PIN">{Array.from({ length: Math.max(length || 4, v.length) }).map((_, i) => <i key={i} className={i < v.length ? 'f' : ''} />)}</div>
      {error && <div className="error" style={{ textAlign: 'center' }}>{error}</div>}
      <div className="pinpad">
        {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => <button key={d} onClick={() => press(String(d))}>{d}</button>)}
        {auto ? (<>
          {corner || <span />}
          <button onClick={() => press('0')}>0</button>
          <button onClick={() => setV((x) => x.slice(0, -1))} aria-label="Delete">⌫</button>
        </>) : (<>
          <button onClick={() => setV((x) => x.slice(0, -1))} aria-label="Delete">⌫</button>
          <button onClick={() => press('0')}>0</button>
          <button className="btn primary" disabled={v.length < 4 || busy} onClick={() => onDone(v)} style={{ fontSize: 18 }}>OK</button>
        </>)}
      </div>
    </div>
  );
}

// Asks a manager to sign in (email and password) to approve something at the till.
// The two values travel together as "email\npassword"; the till itself stays signed in as the cashier.
export function ManagerPin({ message, onSubmit, onClose }) {
  const [err, setErr] = useState(''); const [email, setEmail] = useState(''); const [pw, setPw] = useState(''); const [busy, setBusy] = useState(false);
  const go = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try { await onSubmit(`${email.trim()}\n${pw}`); } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  return (
    <Modal title="Manager approval" onClose={onClose}>
      <form onSubmit={go}>
        <p className="muted">{message || 'A manager must approve this. Ask a manager to sign in here.'}</p>
        <label>Manager email</label><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus autoComplete="off" />
        <label>Manager password</label><input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="off" />
        {err && <div className="error">{err}</div>}
        <button className="btn primary big" style={{ width: '100%', marginTop: 16 }} disabled={busy || !email || !pw}>Approve</button>
      </form>
    </Modal>
  );
}

export function useToast() {
  const [msg, setMsg] = useState('');
  const t = useRef();
  const show = useCallback((m) => { setMsg(m); clearTimeout(t.current); t.current = setTimeout(() => setMsg(''), 2800); }, []);
  return [msg ? <div className="toast" role="status">{msg}</div> : null, show];
}

export const Spinner = () => <div className="muted" style={{ padding: 20 }}>Loading…</div>;

// Tap-to-pick buttons shown from the start. A long list (more than `max`) falls back to a dropdown.
export function Choice({ value, onChange, options, label, max = 10, small, style }) {
  const cur = String(value ?? '');
  const ref = useRef(null);
  const strip = ['Store', 'Shop', 'Branch'].includes(label); // shop pickers become one slim row on phones
  useEffect(() => { const el = ref.current; const on = el && el.querySelector('.chip.on'); if (strip && on) el.scrollLeft = on.offsetLeft - (el.clientWidth - on.offsetWidth) / 2; }, [cur, strip]);
  if (options.length > max) {
    return (
      <select value={cur} onChange={(e) => { const o = options.find((x) => String(x.value) === e.target.value); if (o) onChange(o.value); }} aria-label={label} style={{ width: 'auto', minWidth: 160, ...style }}>
        {options.map((o) => <option key={String(o.value)} value={String(o.value)}>{o.label}</option>)}
      </select>
    );
  }
  return (
    <div ref={ref} className={`choice${small ? ' sm' : ''}${strip ? ' strip' : ''}`} role="radiogroup" aria-label={label} style={style}>
      {options.map((o) => {
        const on = String(o.value) === cur;
        return <button type="button" key={String(o.value)} role="radio" aria-checked={on} className={`chip${on ? ' on' : ''}${o.icon ? ' withico' : ''}`} onClick={() => onChange(o.value)}>{o.icon && <span className="ico mini" style={{ '--h': o.h ?? 210 }}><NavIcon k={o.icon} /></span>}{o.label}</button>;
      })}
    </div>
  );
}

export function StoreSelect({ value, onChange, stores, all }) {
  const t = useT();
  const options = [...(all ? [{ value: 'all', label: t('all_stores') }] : []), ...stores.map((s) => ({ value: s.id, label: s.name }))];
  return <Choice value={value} onChange={(v) => onChange(String(v))} label="Store" options={options} />;
}

export function LevelBadge({ level }) {
  const t = useT();
  const cls = level === 'in' ? 'ok' : level === 'low' ? 'low' : 'out';
  return <span className={`badge ${cls}`}>{t(level === 'in' ? 'in_stock' : level)}</span>;
}

export function useName() {
  const { lang } = useApp();
  return (o, key = 'name') => (lang === 'km' && o[`${key}_km`]) || o[`${key}_en`] || o[key];
}

// Line icons for the side menu (one colour, drawn with strokes).
const NAV_PATHS = {
  check: 'M5 12.5l4.5 4.5L19 7',
  spark: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z M18.5 15.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z',
  send: 'M4 12l16-8-6 16-3-6.5z M11 13.5L20 4',
  leave: 'M4 7h16v13H4z M4 11h16 M8 4v5 M16 4v5',
  edit: 'M4 20h4L19 9l-4-4L4 16z M13.5 6.5l4 4',
  register: 'M6 3h12v18l-3-2-3 2-3-2-3 2z M9 8h6 M9 12h6',
  inventory: 'M3 7l9-4 9 4v10l-9 4-9-4z M3 7l9 4 9-4 M12 11v10',
  bestsellers: 'M8 4h8v5a4 4 0 0 1-8 0z M8 6H5a2 2 0 0 0 0 4h3 M16 6h3a2 2 0 0 1 0 4h-3 M12 13v4 M8 21h8 M10 17h4',
  jobs: 'M6 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M6 22a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M8.5 7l11 11 M8.5 17l11-11',
  tasks: 'M9 6h11 M9 12h11 M9 18h11 M4 6l1 1 2-2 M4 12l1 1 2-2 M4 18l1 1 2-2',
  checklist: 'M9 11l3 3 8-8 M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9',
  transfers: 'M4 8h14l-3-3 M20 16H6l3 3',
  sales: 'M7 3h8l4 4v14H7z M14 3v5h5 M10 13h6 M10 17h6',
  customers: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z M2.5 20a6.5 6.5 0 0 1 13 0 M16 4.5a3.5 3.5 0 0 1 0 6.5 M18 14a6 6 0 0 1 3.5 6',
  expenses: 'M3 7h18v10H3z M12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4z M6 10v.01 M18 14v.01',
  attendance: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 7v5l3 2',
  payroll: 'M3 7a2 2 0 0 1 2-2h13v4 M3 7v11a2 2 0 0 0 2 2h15V9H5a2 2 0 0 1-2-2z M16 14.5v.01',
  report: 'M3 17l6-6 4 4 8-8 M15 7h6v6',
  capital: 'M12 3v9h9 M20.5 15A9 9 0 1 1 9 3.5',
  orders: 'M3 8l9-5 9 5v8l-9 5-9-5z M3 8l9 5 9-5 M12 13v8',
  dashboard: 'M5 20V10 M12 20V4 M19 20v-7',
  settings: 'M4 6h10 M18 6h2 M4 12h4 M12 12h8 M4 18h12 M16 4v4 M10 10v4 M18 16v4',
  account: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4 21a8 8 0 0 1 16 0',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  logout: 'M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4 M16 8l4 4-4 4 M20 12H9',
  bolt: 'M13 2L4 14h7l-1 8 9-12h-7z',
  drop: 'M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z',
  wifi: 'M5 12.5a10 10 0 0 1 14 0 M8.5 16a5 5 0 0 1 7 0 M12 19.5v.01',
  x: 'M6 6l12 12 M18 6L6 18',
  income: 'M12 3v11 M7.5 10l4.5 4.5 4.5-4.5 M4 17v3h16v-3',
  keyboard: 'M3 6h18v12H3z M7 10v.01 M11 10v.01 M15 10v.01 M19 10v.01 M7 14h10',
  phone: 'M6 3h4l2 5-2.5 1.5a11 11 0 0 0 5 5L16 12l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 4 6a2 2 0 0 1 2-3z',
  mail: 'M3 6h18v12H3z M3 7l9 6 9-6',
  pin: 'M12 21s-7-6-7-11a7 7 0 0 1 14 0c0 5-7 11-7 11z M12 10v.01',
  flag: 'M5 21V4 M5 4h13l-2.5 4.5L18 13H5',
  sofa: 'M5 11V8a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v3 M2.5 14a2 2 0 0 1 4 0v1.5h11V14a2 2 0 0 1 4 0v5h-19z M6 19v1.5 M18 19v1.5',
  hammer: 'M14 6l4 4 M3 21l9-9 M13 4l7 7-2.5 2.5-7-7z M17 3l4 4',
  key: 'M4 12a4 4 0 1 0 8 0a4 4 0 1 0-8 0 M12 12h9 M18 12v3 M15 12v2.5',
  monitor: 'M3 5h18v11H3z M8 20h8 M12 16v4',
  moto: 'M2.5 18.5a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0 M16.5 18.5a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0 M7.5 18.5h6.5l2.5-11h-2.5 M16.5 7.5h2.5 M3 7h6.5v5.5H3z M9.5 12.5h5',
  building: 'M5 21V4h9v17 M14 9h5v12 M3 21h18 M8 8h2 M8 12h2 M8 16h2 M16.5 13v.01 M16.5 17v.01',
  car: 'M5 16l1.5-6h11L19 16 M3 16h18v3H3z M7 19.5v.01 M17 19.5v.01',
  megaphone: 'M3 10v4h4l8 5V5l-8 5z M19 9a4 4 0 0 1 0 6',
  dots: 'M5 12h.01 M12 12h.01 M19 12h.01',
  upload: 'M12 16V4 M7 9l5-5 5 5 M4 20h16',
  camera: 'M4 8h3l2-3h6l2 3h3v11H4z M12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  trash: 'M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13',
  image: 'M4 5h16v14H4z M8 10a1.5 1.5 0 1 0 0-3 M4 17l5-5 4 4 3-3 4 4',
  plus: 'M12 5v14 M5 12h14',
  up: 'M6 15l6-6 6 6',
  down: 'M6 9l6 6 6-6',
  bag: 'M5 8h14l-1 12H6z M9 8a3 3 0 0 1 6 0',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z M21 21l-4.3-4.3',
  catalogue: 'M8 3l-5 3 2 4 3-1v12h8V9l3 1 2-4-5-3a4 4 0 0 1-8 0z',
  telegram: 'M22 2L11 13 M22 2l-7 20-4-9-9-4z',
  backup: 'M7 18a4 4 0 0 1-.5-8A6 6 0 0 1 18 9a4 4 0 0 1 0 9 M12 11v6 M9 14l3 3 3-3',
  test: 'M9 3h6 M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3',
  store: 'M4 9l1-5h14l1 5 M4 9v11h16V9 M4 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 4 0',
  tag: 'M3 12V4h8l10 10-8 8z M7.5 8v.01',
  flipcam: 'M20 11a8 8 0 0 0-14-4.5L4 8.5 M4 4v4.5h4.5 M4 13a8 8 0 0 0 14 4.5l2-2 M20 20v-4.5h-4.5',
  history: 'M3 12a9 9 0 1 0 3-6.7 M3 4v5h5 M12 8v5l3 2',
  chevL: 'M15 6l-6 6 6 6',
  chevR: 'M9 6l6 6-6 6',
  minus: 'M5 12h14',
  warn: 'M12 3l10 18H2z M12 10v4.5 M12 17.5v.01',
  lock: 'M6 11h12v10H6z M8 11V7a4 4 0 0 1 8 0v4',
  crown: 'M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z',
  print: 'M7 9V3h10v6 M7 17H4V9h16v8h-3 M7 14h10v7H7z',
  arrowR: 'M4 12h16 M14 6l6 6-6 6',
  arrowL: 'M20 12H4 M10 6l-6 6 6 6',
  sun: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M12 2.5v2 M12 19.5v2 M2.5 12h2 M19.5 12h2 M5.3 5.3l1.4 1.4 M17.3 17.3l1.4 1.4 M5.3 18.7l1.4-1.4 M17.3 6.7l1.4-1.4',
  moon: 'M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z',
  download: 'M12 4v11 M7 10l5 5 5-5 M4 20h16',
};
export function NavIcon({ k, fallback }) {
  const d = NAV_PATHS[k];
  if (!d) return <span>{fallback}</span>;
  return <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
}

// One distinct starting colour per page, so every menu circle looks different.
// Icons and colours for the sub-categories we suggest.
export const SUB_ICON = { decor: ['sofa', 30], renovation: ['hammer', 200], equipment: ['monitor', 260], deposit: ['key', 150] };
export const PAGE_HUE = { register: 67, inventory: 215, jobs: 318, bestsellers: 335, checklist: 140, transfers: 182, sales: 268, customers: 28, expenses: 161, income: 112, tasks: 352, attendance: 8, payroll: 45, report: 238, capital: 292, orders: 30, dashboard: 198, settings: 250, eye: 300, account: 125, logout: 20 };
export const pageHue = (k, fb = 210) => (PAGE_HUE[k] ?? fb);

// Small round line icon placed in front of a tab label.

// Money / number box that shows thousands separators while typing (1,250,000 / 1,250.50).
// onChange gets { target: { value } } with the plain number text (no commas), so callers work as before.
const fmtMoney = (raw) => { const [i, d] = String(raw).split('.'); const head = i.replace(/\B(?=(\d{3})+(?!\d))/g, ','); return d === undefined ? head : `${head}.${d}`; };
export function MoneyInput({ value, onChange, decimals = 2, ...rest }) {
  const ref = useRef(null); const caret = useRef(null);
  const raw = String(value ?? '');
  const shown = fmtMoney(raw);
  useLayoutEffect(() => {
    const el = ref.current; const n = caret.current; if (!el || n == null || document.activeElement !== el) return;
    let seen = 0; let pos = 0; while (pos < shown.length && seen < n) { if (/[0-9.]/.test(shown[pos])) seen += 1; pos += 1; }
    el.setSelectionRange(pos, pos); caret.current = null;
  });
  const change = (e) => {
    const t = e.target.value; const at = e.target.selectionStart ?? t.length;
    caret.current = (t.slice(0, at).match(/[0-9.]/g) || []).length;
    let v = t.replace(/[^0-9.]/g, '');
    if (decimals === 0) v = v.replace(/\./g, ''); else { const k = v.indexOf('.'); if (k >= 0) v = v.slice(0, k + 1) + v.slice(k + 1).replace(/\./g, '').slice(0, decimals); }
    onChange({ target: { value: v } });
  };
  return <input ref={ref} {...rest} type="text" inputMode={decimals > 0 ? 'decimal' : 'numeric'} autoComplete="off" value={shown} onChange={change} />;
}

// Small gradient icon circle placed inside a button, in front of its label.
export function BI({ k, h = 35 }) { return <span className="bico" style={{ '--h': h }} aria-hidden="true"><NavIcon k={k} /></span>; }

// Small round pastel icon with a one-colour line icon, for use inside text, buttons and headings.
export function Ic({ k, h = 210, s = 18 }) { return <span className="ico mini ic" style={{ '--h': h, width: s, height: s }} aria-hidden="true"><NavIcon k={k} /></span>; }

export function MiniIcon({ k, h = 210 }) {
  return <span className="ico mini" style={{ '--h': h }}><NavIcon k={k} /></span>;
}

export function shortDate(d) { try { const [y, m, day] = String(d).split('-').map(Number); const mon = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][m - 1]; return `${day} ${mon}${y !== new Date().getFullYear() ? ' ' + String(y).slice(2) : ''}`; } catch { return d; } }

// Round person picture; without a photo it shows their first letter in their colour.
export function Avatar({ name, photo, hue = 210, size = 28 }) {
  const first = String(name || '?').trim(); const ch = first ? String.fromCodePoint(first.codePointAt(0)).toUpperCase() : '?';
  return <span className="ico wk-av" style={{ '--h': hue, width: size, height: size, fontSize: Math.round(size * 0.42) }}>{photo ? <img src={photo} alt="" /> : ch}</span>;
}
