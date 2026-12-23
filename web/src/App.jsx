import React, { useEffect, useState, useCallback, useRef } from 'react';
import { setKhmerDom } from './kmdom.js';
import { api } from './api.js';
import { FEATURES } from './features.js';
import { Ctx, useApp, useT, useToast, PinPad, Modal, Spinner, Choice, NavIcon, pageHue } from './ui.jsx';
import { tr } from './i18n.js';
import Register from './screens/Register.jsx';
import Clock from './screens/Clock.jsx';
import ErrorBoundary from './ErrorBoundary.jsx';
import Capital from './screens/Capital.jsx';
import Restock from './screens/Restock.jsx';
import Jobs from './screens/Jobs.jsx';
import Report from './screens/Report.jsx';
import Account, { PinForm } from './screens/Account.jsx';
import Inventory from './screens/Inventory.jsx';
import Transfers from './screens/Transfers.jsx';
import Sales from './screens/Sales.jsx';
import Customers from './screens/Customers.jsx';
import Dashboard from './screens/Dashboard.jsx';
import Settings from './screens/Settings.jsx';
import Expenses from './screens/Expenses.jsx';
import Attendance from './screens/Attendance.jsx';
import Payroll from './screens/Payroll.jsx';
import Checklist from './screens/Checklist.jsx';
import Income from './screens/Income.jsx';
import Tasks from './screens/Tasks.jsx';
import Orders from './screens/Orders.jsx';

const NAV = [
  ['register', 'pos.sell', '🧾'], ['inventory', 'stock.view', '📦'], ['bestsellers', 'rank.view', '🏆'], ['jobs', 'pos.sell', '✂️'], ['checklist', 'checklist.use', '✅'], ['tasks', 'tasks.use', '📋'], ['transfers', 'transfer.request', '🔁'],
  ['sales', 'sales.view', '📄'], ['customers', 'customers.manage', '👥'], ['income', 'income.add', '💵'], ['expenses', 'expenses.manage', '💸'], ['attendance', 'attendance.use', '🕘'], ['payroll', 'payroll.view', '💰'], ['report', 'report.view', '📈'], ['capital', 'capital.view', '🤝'], ['orders', 'orders.view', '🏭'], ['dashboard', 'dashboard.view', '📊'], ['settings', 'users.manage', '⚙️'],
];
const SCREENS = { bestsellers: Restock, register: Register, inventory: Inventory, account: Account, jobs: Jobs, checklist: Checklist, report: Report, capital: Capital, orders: Orders, transfers: Transfers, sales: Sales, customers: Customers, dashboard: Dashboard, settings: Settings, expenses: Expenses, income: Income, tasks: Tasks, attendance: Attendance, payroll: Payroll };

// Cash shifts are switched off (see features.js): quietly keep a zero-cash shift open so every screen that records money keeps working.
function ShiftKeeper({ storeId }) {
  useEffect(() => {
    let dead = false;
    (async () => { try { const cur = await api.get(`/shifts/current?store_id=${storeId}`); if (!dead && !cur) await api.post('/shifts/open', { store_id: storeId, open_usd: 0, open_khr: 0 }); } catch { /* the Register shows any real problem */ } })();
    return () => { dead = true; };
  }, [storeId]);
  return null;
}
// How many invoices from the Telegram groups wait for approval (shown as a small count on the Income menu).
function PendingWatcher({ onCount }) {
  useEffect(() => {
    let dead = false; const run = () => api.get('/income-pending/count').then((d) => { if (!dead) onCount(d.count || 0); }).catch(() => {});
    run(); const iv = setInterval(run, 60000); window.addEventListener('af-pending-changed', run);
    return () => { dead = true; clearInterval(iv); window.removeEventListener('af-pending-changed', run); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
const Dot = ({ n }) => (n > 0 ? <i className="navbadge">{n > 99 ? '99+' : n}</i> : null);
function BgSync({ dark }) { useEffect(() => { document.documentElement.classList.toggle('bg-dark', dark); return () => document.documentElement.classList.remove('bg-dark'); }, [dark]); return null; }

function Login({ onDone }) {
  const [mode, setMode] = useState('till');
  const [stores, setStores] = useState([]);
  const [store, setStore] = useState(null);
  const [staff, setStaff] = useState([]);
  const [who, setWho] = useState(null);
  const [err, setErr] = useState('');
  const [sent, setSent] = useState(false); const [email, setEmail] = useState(''); const [pw, setPw] = useState(''); const [busy, setBusy] = useState(false);
  const lang = localStorage.getItem('af_lang') || 'en';
  const t = (k) => tr(lang, k);
  const [needSetup, setNeedSetup] = useState(null);
  useEffect(() => { api.get('/setup/status').then((r) => setNeedSetup(r.needed)).catch(() => setNeedSetup(false)); }, []);
  useEffect(() => { api.get('/public/stores').then(setStores).catch(() => {}); }, [needSetup]);
  useEffect(() => { if (store) api.get(`/public/stores/${store.id}/staff`).then(setStaff); }, [store]);
  const pinLogin = async (pin) => {
    setBusy(true); setErr('');
    try { await api.post('/auth/pin-login', { store_id: store.id, user_id: who.id, pin }); onDone(); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  const ownerLogin = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try { await api.post('/auth/login', { email, password: pw }); onDone(); } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  if (needSetup === null) return <Spinner />;
  if (needSetup) return <FirstSetup onDone={() => { setNeedSetup(false); onDone(); }} />;
  return (
    <div className="login theme-ivory" style={{ background: '#F2EBDD' }}>
      <div className="box">
        <img src={`./brand/angkor-formal-logo-espresso.svg`} alt="Angkor Formal" style={{ width: 220, display: 'block', margin: '0 auto 24px' }} />
        <div className="tabs" style={{ justifyContent: 'center' }}>
          <button className={`chip ${mode === 'till' ? 'on' : ''}`} onClick={() => { setMode('till'); setErr(''); }}>{t('till_login')}</button>
          <button className={`chip ${mode === 'owner' ? 'on' : ''}`} onClick={() => { setMode('owner'); setErr(''); }}>{t('owner_login')}</button>
        </div>
        <div className="card">
          {mode === 'owner' ? (
            <form onSubmit={ownerLogin}>
              <label>{t('email')}</label><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus autoComplete="username" />
              <label>{t('password')}</label><input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" />
              {err && <div className="error">{err}</div>}
              {sent && <div className="muted small" style={{ marginTop: 8 }}>If that email has an account, a reset link is on its way. Check your inbox and spam.</div>}
              <button className="btn primary big" style={{ width: '100%', marginTop: 16 }} disabled={busy}>{t('sign_in')}</button>
              <button type="button" className="btn" style={{ width: '100%', marginTop: 8 }} onClick={async () => { setErr(''); try { await api.post('/auth/forgot', { email }); setSent(true); } catch (x) { setErr(x.message); } }}>Forgot password?</button>
            </form>
          ) : !store ? (
            <div><h3 style={{ marginBottom: 10 }}>{t('choose_store')}</h3>
              <div className="col">{stores.map((s) => <button key={s.id} className="stafftile" onClick={() => setStore(s)}>{s.name}</button>)}</div></div>
          ) : !who ? (
            <div><div className="row between"><h3>{t('who_are_you')}</h3><button className="btn" onClick={() => setStore(null)}>{t('back')}</button></div>
              <div className="grid g2" style={{ marginTop: 10 }}>{staff.map((u) => <button key={u.id} className="stafftile" onClick={() => setWho(u)}>{u.name}</button>)}</div>{!staff.length && <p className="muted" style={{ textAlign: 'center', margin: '14px 0 4px' }}>No staff have been added for this shop yet. The owner can sign in under “Owner / manager”, then add staff with a PIN in Settings → Staff.</p>}</div>
          ) : (
            <div><div className="row between"><h3>{who.name}</h3>{who.pin_length ? null : <button className="btn" onClick={() => { setWho(null); setErr(''); }}>{t('back')}</button>}</div>
              <p className="muted" style={{ textAlign: 'center' }}>{t('enter_pin')}</p>
              <PinPad key={who.id} length={who.pin_length || 0} corner={who.pin_length ? <button className="btn primary" onClick={() => { setWho(null); setErr(''); }} style={{ fontSize: 13, lineHeight: 1.1, padding: 4 }}>←<br />{t('back')}</button> : null} onDone={pinLogin} error={err} busy={busy} /></div>
          )}
        </div>
      </div>
    </div>
  );
}

function FirstSetup({ onDone }) {
  const [f, setF] = useState({ name: '', email: '', password: '' }); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const go = async (e) => { e.preventDefault(); setBusy(true); setErr(''); try { await api.post('/setup/create', f); onDone(); } catch (x) { setErr(x.message); } finally { setBusy(false); } };
  return (
    <div className="login theme-ivory" style={{ background: '#F2EBDD' }}>
      <div className="box"><div className="card">
        <h2>Welcome. Create the first owner.</h2>
        <p className="muted">This is a one-time step. The account you create here can manage everything. Use a strong password you do not use anywhere else.</p>
        <form onSubmit={go}>
          <label>Your name</label><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus />
          <label>Email</label><input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} autoComplete="username" />
          <label>Password (8 or more characters)</label><input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="new-password" />
          {err && <div className="error">{err}</div>}
          <button className="btn primary big" style={{ width: '100%', marginTop: 16 }} disabled={busy}>Create owner and set up</button>
        </form>
      </div></div>
    </div>
  );
}

function PinGate({ me, lang, onDone, onLogout }) {
  const km = lang === 'km'; const [toast, show] = useToast();
  return (
    <div className="theme-ivory" style={{ minHeight: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', padding: 20 }}>
      <div style={{ maxWidth: 420, width: '100%' }}>
        <h1>{km ? `សួស្តី ${me.name}` : `Welcome, ${me.name}`}</h1>
        <p className="muted">{km ? 'សូមប្តូរលេខ PIN ដែលផ្តល់ឱ្យ (1212) ទៅជា PIN ផ្ទាល់ខ្លួនរបស់អ្នកឥឡូវនេះ។ អ្នកអាចប្តូរម្តងទៀតនៅគណនី។' : 'Please change the PIN you were given (1212) to your own PIN now. You can change it again later in Account.'}</p>
        <PinForm km={km} show={show} onDone={onDone} />
        <button className="btn" style={{ marginTop: 14 }} onClick={onLogout}>{km ? 'ចាកចេញ' : 'Sign out'}</button>
      </div>
      {toast}
    </div>
  );
}

function FinishSetup({ onDone }) {
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const go = async () => { setBusy(true); setErr(''); try { await api.post('/setup/seed'); onDone(); } catch (x) { setErr(x.message); } finally { setBusy(false); } };
  return (
    <div className="login theme-ivory" style={{ background: '#F2EBDD' }}><div className="box"><div className="card">
      <h2>One more step</h2><p className="muted">Your owner account exists, but the stores and lists have not been created yet. Press the button to create your 4 stores, brands, types and colours.</p>
      {err && <div className="error">{err}</div>}
      <button className="btn primary big" style={{ width: '100%', marginTop: 16 }} disabled={busy} onClick={go}>Create stores now</button>
    </div></div></div>
  );
}

function LockScreen({ onUnlock, onLogout }) {
  const { me } = useApp(); const [err, setErr] = useState('');
  const t = useT();
  return (
    <div className="modal-bg" style={{ background: 'rgba(12,10,8,.92)' }}>
      <div className="modal" style={{ textAlign: 'center' }}>
        <h2>{t('locked')}</h2><p className="muted">{t('enter_pin')}</p>
        <PinPad length={me.pin_length || 0} corner={me.pin_length ? <button className="btn primary" onClick={onLogout} style={{ fontSize: 13, lineHeight: 1.1, padding: 4 }}>⎋<br />{t('logout')}</button> : null} error={err} onDone={async (pin) => { try { await api.post('/auth/unlock', { pin }); onUnlock(); } catch (e) { setErr(e.message); } }} />
        {!me.pin_length && <button className="btn primary" style={{ marginTop: 12 }} onClick={onLogout}>⎋ {t('logout')}</button>}
      </div>
    </div>
  );
}

// Owner only: look at the app exactly as another role sees it (nothing can be saved while looking).
const VIEW_ROLES = [
  ['owner', 'Admin', 'dashboard', 198, 'Your own view as the super admin. Sees and changes everything.'],
  ['partner', 'Owner', 'dashboard', 220, 'An ordinary owner like Bunhong: all shops, but not the super admin.'],
  ['manager', 'Manager', 'checklist', 140, 'Runs the shop: sells, stock, income, expenses, attendance, approvals.'],
  ['cashier', 'Cashier', 'register', 67, 'At the till: sells, income, tasks, customers, clock-in. No costs or reports.'],
  ['shareholder', 'Shareholder', 'capital', 292, 'Capital and reports only.'],
];
function ViewAsModal({ current, onPick, onClose }) {
  return (
    <Modal title="View as" onClose={onClose}>
      <p className="muted small" style={{ marginTop: 0 }}>Pick a role to see the menu and pages they get. This is a look only: nothing can be saved while you are viewing as someone else.</p>
      <div className="col" style={{ gap: 8 }}>
        {VIEW_ROLES.map(([k, name, ic, h, desc]) => (
          <button key={k} className={`nav ${current === k ? 'on' : ''}`} style={{ textAlign: 'left', height: 'auto', padding: '10px 12px', alignItems: 'center' }} onClick={() => onPick(k)}>
            <span className="ico" style={{ '--h': h }}><NavIcon k={ic} /></span>
            <span><b>{name}</b>{current === k ? ' · now' : ''}<br /><span className="muted small">{desc}</span></span>
          </button>
        ))}
      </div>
    </Modal>
  );
}

// Phone menu: 4 main pages + a "More" arrow that opens every page in a sheet.
const PRIMARY = ['register', 'income', 'expenses', 'inventory', 'jobs', 'sales', 'checklist', 'customers'];
function BottomNav({ allowed, cur, go, t, lang, logout, pendingN, uid, onView, role }) {
  const [open, setOpen] = useState(false);
  const keys = allowed.map(([k]) => k);
  const defaults = [...PRIMARY.filter((k) => keys.includes(k)), ...keys.filter((k) => !PRIMARY.includes(k))].slice(0, 4);
  // Each person picks their own 4 (remembered on this device).
  const storeKey = `af_nav_${uid}`;
  const [saved, setSaved] = useState(() => { try { return JSON.parse(localStorage.getItem(storeKey)) || null; } catch { return null; } });
  const chosen = saved ? saved.filter((k) => keys.includes(k)) : [];
  let main = chosen.length === 4 ? chosen : defaults;
  // Cashier: Attendance always sits in the middle of the bottom bar (3rd of 5 with More).
  if (role === 'cashier' && keys.includes('attendance')) {
    const rest = main.filter((k) => k !== 'attendance');
    if (main.length >= 4 && !main.includes('attendance')) rest.pop();
    main = [...rest.slice(0, 2), 'attendance', ...rest.slice(2, 3)].slice(0, 4);
    if (main.length < 4) main = [...main, ...keys.filter((k) => !main.includes(k))].slice(0, 4);
  }
  const [editing, setEditing] = useState(false); const [sel, setSel] = useState([]);
  const startEdit = () => { setSel(main); setEditing(true); };
  const toggle = (k) => setSel((a) => a.includes(k) ? a.filter((x) => x !== k) : a.length < 4 ? [...a, k] : a);
  const done = () => { try { localStorage.setItem(storeKey, JSON.stringify(sel)); } catch { /* private mode */ } setSaved(sel); setEditing(false); };
  const hue = (k) => pageHue(k, (Math.max(0, keys.indexOf(k)) * 47 + 210) % 360);
  const icon = (k) => allowed.find(([x]) => x === k)?.[2];
  const pick = (k) => { setOpen(false); go(k); };
  const close = () => { setOpen(false); setEditing(false); };
  const km = lang === 'km';
  return (
    <>
      {open && <div className="moresheet-bg" onClick={close}>
        <div className="moresheet" role="dialog" aria-label="Menu" onClick={(e) => e.stopPropagation()}>
          <div className="moresheet-grip" />
          <div className="more-head">{editing ? <><span>{km ? 'ជ្រើសរើស ៤ សម្រាប់របារខាងក្រោម' : 'Pick 4 for the bottom bar'} · <b>{sel.length}/4</b></span><button className="more-pill go" disabled={sel.length !== 4} onClick={done}>{km ? 'រួចរាល់' : 'Done'}</button></> : <><span /><button className="more-pill" onClick={startEdit}>{km ? 'កែរបារខាងក្រោម' : 'Edit bottom bar'}</button></>}</div>
          <div className="moregrid">
            {allowed.map(([k, , ic]) => <button key={k} className={(editing ? sel.includes(k) : cur === k) ? 'on' : ''} onClick={() => (editing ? toggle(k) : pick(k))}><span className="ico" style={{ '--h': hue(k) }}><NavIcon k={k} fallback={ic} />{editing && sel.includes(k) && <i className="pickno">{sel.indexOf(k) + 1}</i>}{!editing && k === 'income' && <Dot n={pendingN} />}</span>{t(k)}</button>)}
            {!editing && <><button className={cur === 'account' ? 'on' : ''} onClick={() => pick('account')}><span className="ico" style={{ '--h': 150 }}><NavIcon k="account" /></span>{km ? 'គណនី' : 'Account'}</button>
            {onView && <button onClick={() => { setOpen(false); onView(); }}><span className="ico" style={{ '--h': 300 }}><NavIcon k="eye" /></span>{km ? 'មើលជា' : 'View as'}</button>}
            <button onClick={() => { setOpen(false); logout(); }}><span className="ico" style={{ '--h': 20 }}><NavIcon k="logout" /></span>{t('logout')}</button></>}
          </div>
        </div>
      </div>}
      <nav className="bottomnav">
        {main.map((k) => <button key={k} className={cur === k && !open ? 'on' : ''} onClick={() => pick(k)}><span className="ico" style={{ '--h': hue(k) }}><NavIcon k={k} fallback={icon(k)} />{k === 'income' && <Dot n={pendingN} />}</span>{t(k)}</button>)}
        <button className={open || (!main.includes(cur)) ? 'on' : ''} onClick={() => setOpen(!open)} aria-expanded={open}><span className="ico" style={{ '--h': 260 }}><NavIcon k={open ? 'down' : 'up'} /></span>{open ? (km ? 'បិទ' : 'Close') : (km ? 'ផ្សេងទៀត' : 'More')}</button>
      </nav>
    </>
  );
}

export default function App() {
  const [me, setMe] = useState(undefined);
  const [lang, setLang] = useState(localStorage.getItem('af_lang') || 'en');
  const [theme, setTheme] = useState(null);
  const [route, setRoute] = useState(location.hash.slice(2) || '');
  const [locked, setLocked] = useState(false);
  const idle = useRef(Date.now());
  const [pendingN, setPendingN] = useState(0);
  const [showView, setShowView] = useState(false);

  const load = useCallback(async () => {
    try { const u = await api.get('/me'); setMe(u); setLang(u.lang || 'en'); setTheme(u.theme || null); } catch { setMe(null); }
  }, []);
  useEffect(() => { const r = () => load(); window.addEventListener('af-reload-me', r); return () => window.removeEventListener('af-reload-me', r); }, [load]);
  // End-of-day auto leave signs people out on the server; sign out here too while the app is open.
  useEffect(() => { if (!me) return undefined; const chk = () => { api.get('/session/check').catch(() => {}); }; const v = () => { if (document.visibilityState === 'visible') chk(); }; const id = setInterval(chk, 300000); document.addEventListener('visibilitychange', v); return () => { clearInterval(id); document.removeEventListener('visibilitychange', v); }; }, [!!me]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); const h = () => setMe(null); window.addEventListener('af-logged-out', h); return () => window.removeEventListener('af-logged-out', h); }, [load]);
  useEffect(() => { const h = () => setRoute(location.hash.slice(2)); window.addEventListener('hashchange', h); return () => window.removeEventListener('hashchange', h); }, []);
  useEffect(() => { document.documentElement.lang = lang; document.documentElement.className = lang === 'km' ? 'km' : ''; localStorage.setItem('af_lang', lang); setKhmerDom(lang === 'km'); }, [lang]);

  // Auto-lock the till after a few quiet minutes (the setting is per store).
  useEffect(() => {
    if (!me) return undefined;
    const bump = () => { idle.current = Date.now(); };
    ['pointerdown', 'keydown', 'touchstart'].forEach((e) => window.addEventListener(e, bump));
    const iv = setInterval(() => {
      const mins = me.switches?.[me.store_id]?.autolock_minutes ?? 2;
      if (me.role === 'cashier' && !me.preview && mins > 0 && Date.now() - idle.current > mins * 60000) setLocked(true);
    }, 5000);
    return () => { ['pointerdown', 'keydown', 'touchstart'].forEach((e) => window.removeEventListener(e, bump)); clearInterval(iv); };
  }, [me]);

  if (me === undefined) return <Spinner />;
  if (me === null) return <Login onDone={load} />;

  if (me.role === 'owner' && me.stores.length === 0) return <FinishSetup onDone={load} />;
  if (me.must_change_pin && !me.preview) return <PinGate me={me} lang={lang} onDone={load} onLogout={async () => { await api.post('/auth/logout'); setMe(null); }} />;
  const inWh = me.stores.find((s) => s.id === me.store_id)?.kind === 'warehouse';
  const SHOP_ONLY = ['bestsellers', 'register', 'jobs', 'checklist', 'sales', 'customers', 'income', 'expenses', 'attendance'];
  const allowed = NAV.filter(([k, p]) => me.perms.includes(p) && !(k === 'report' && me.perms.includes('dashboard.view')) && !(inWh && SHOP_ONLY.includes(k)) && !(k === 'settings' && !me.perms.includes('settings.manage') && !me.perms.includes('users.manage')));
  const first = allowed[0]?.[0] || 'register'; const home = allowed.some(([k]) => k === 'register') ? 'register' : first;
  const cur = (allowed.find(([k]) => k === route) || route === 'account') ? route : first;
  const Screen = SCREENS[cur];
  const effTheme = theme === 'dark' ? 'dark' : theme === 'light' ? 'ivory' : (me.role === 'cashier' ? 'ivory' : 'dark');
  const go = (k) => { location.hash = '/' + k; };
  const canView = me.real_role === 'owner';
  const viewAs = async (role) => { setShowView(false); try { await api.post('/preview', { role }); await load(); } catch (e) { alert(e.message); } }; // stay on the same page; if the new role cannot open it, cur falls back to its first page
  const logout = async () => { await api.post('/auth/logout'); setMe(null); setLocked(false); };
  const setStore = async (id) => { await api.post('/me/store', { store_id: Number(id) }); await load(); };
  const prefs = async (p) => { await api.post('/me/prefs', p); if (p.lang) setLang(p.lang); if (p.theme) setTheme(p.theme); };
  const store = me.stores.find((s) => s.id === me.store_id);
  const needShift = !FEATURES.shifts && me.perms.includes('shift.use') && store && store.kind !== 'warehouse';
  const t = (k) => tr(lang, k);

  return (
    <Ctx.Provider value={{ me, lang, store, go, reload: load, setStore }}>
      <div className={`theme-${effTheme}`} style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
        <BgSync dark={effTheme === 'dark'} />
        {me.demo && <div className="banner">{t('demo_banner')}</div>}
        {me.preview && <div className="banner" style={{ display: 'flex', gap: 10, alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap' }}>
          <b>Viewing as {me.preview === 'partner' ? 'owner' : me.preview}</b><span>· look only, nothing is saved</span>
          <Choice small value={me.preview} onChange={viewAs} label="View as" options={VIEW_ROLES.filter(([k]) => k !== 'owner').map(([k, n]) => ({ value: k, label: n }))} />
          <button className="chip on" onClick={() => viewAs('owner')}>Exit preview</button>
        </div>}
        <div className="shell" style={{ flex: 1, minHeight: 0 }}>
          <aside className="side">
            <img className="logo" src={`./brand/angkor-formal-logo-${effTheme === 'dark' ? 'gold' : 'bronze'}.svg`} alt="Angkor Formal" role="link" tabIndex={0} title="Register" style={{ cursor: 'pointer' }} onClick={() => go(home)} onKeyDown={(e) => { if (e.key === 'Enter') go(home); }} />
            {allowed.map(([k, , ic], i) => <button key={k} className={`nav ${cur === k ? 'on' : ''}`} onClick={() => go(k)}><span className="ico" style={{ '--h': pageHue(k, (i * 47 + 210) % 360) }}><NavIcon k={k} fallback={ic} />{k === 'income' && <Dot n={pendingN} />}</span>{t(k)}</button>)}
            <div style={{ flex: 1 }} />
            {canView && <button className={`nav ${me.preview ? 'on' : ''}`} onClick={() => setShowView(true)}><span className="ico" style={{ '--h': 300 }}><NavIcon k="eye" /></span>View as</button>}
            <button className={`nav ${cur === 'account' ? 'on' : ''}`} onClick={() => go('account')} style={{ fontSize: 13 }}><span className="ico" style={{ '--h': 150 }}><NavIcon k="account" /></span>{me.name} · {me.role}</button>
            <div className="row" style={{ padding: 8 }}>
              <button className="chip" onClick={() => prefs({ lang: lang === 'en' ? 'km' : 'en' })}>{lang === 'en' ? 'ខ្មែរ' : 'EN'}</button>
              <button className="chip" onClick={() => prefs({ theme: effTheme === 'dark' ? 'light' : 'dark' })} aria-label={t('theme')}>{effTheme === 'dark' ? '☀' : '☾'}</button>
            </div>
            <button className="nav" onClick={logout}><span className="ico" style={{ '--h': 20 }}><NavIcon k="logout" /></span>{t('logout')}</button>
          </aside>
          <main className="main">
            {(me.stores.length > 1 || cur === 'register') && !['dashboard', 'capital', 'orders', 'report', 'account', 'income', 'expenses', 'payroll', 'attendance', 'settings', 'tasks'].includes(cur) && (
              <div className="topbar" style={cur === 'register' ? { flexWrap: 'nowrap' } : undefined}>
                {me.stores.length > 1 && <Choice value={me.store_id} onChange={(v) => setStore(String(v))} label="Store" options={me.stores.map((x) => ({ value: x.id, label: (x.kind === 'warehouse' ? '🏬 ' : '') + x.name }))} />}
                {cur === 'register' && <span style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}><Clock /></span>}
              </div>
            )}
            {cur === 'account' && <div className="row mobileprefs" style={{ marginBottom: 12 }}>
              <button className="chip" onClick={() => prefs({ lang: lang === 'en' ? 'km' : 'en' })}>{lang === 'en' ? 'ខ្មែរ' : 'EN'}</button>
              <button className="chip" onClick={() => prefs({ theme: effTheme === 'dark' ? 'light' : 'dark' })} aria-label={t('theme')}>{effTheme === 'dark' ? '☀' : '☾'}</button>
            </div>}
            {needShift && <ShiftKeeper storeId={store.id} />}
            {me.perms.includes('income.approve') && <PendingWatcher onCount={setPendingN} />}
            {store && <ErrorBoundary key={`${cur}-${me.store_id}`}><Screen /></ErrorBoundary>}
          </main>
        </div>
        <BottomNav allowed={allowed} cur={cur} go={go} t={t} lang={lang} logout={logout} pendingN={pendingN} uid={`${me.id}${me.preview || ''}`} onView={canView ? () => setShowView(true) : null} role={me.role} />
        {showView && <ViewAsModal current={me.preview || 'owner'} onPick={viewAs} onClose={() => setShowView(false)} />}
        {locked && <LockScreen onUnlock={() => { idle.current = Date.now(); setLocked(false); }} onLogout={logout} />}
      </div>
    </Ctx.Provider>
  );
}
