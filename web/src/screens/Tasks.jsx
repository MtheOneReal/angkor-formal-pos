import React, { useEffect, useMemo, useState } from 'react';
import { api, qs } from '../api.js';
import { useApp, useToast, Choice, NavIcon, shortDate, Avatar } from '../ui.jsx';
import { todayISO } from '../format.js';
import { addDays } from './Expenses.jsx';
import { Hero, Stats, Ranking, Donut, hueOf } from './StyleKit.jsx';

// Weekly tasks for the Wednesday meeting. One list per week (Monday to Sunday), grouped by person.
const mondayOf = (d) => { const x = new Date(`${d}T00:00:00Z`); return addDays(d, -((x.getUTCDay() + 6) % 7)); };
const fmt = (d) => { const [, m, day] = d.split('-').map(Number); return `${day} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]}`; };

function Ring({ done, total }) {
  const r = 38; const c = 2 * Math.PI * r; const f = total ? done / total : 0;
  return (
    <svg className="wk-ring" viewBox="0 0 100 100" width="96" height="96" aria-hidden="true">
      <circle cx="50" cy="50" r={r} fill="none" stroke="var(--surface2)" strokeWidth="11" />
      <circle cx="50" cy="50" r={r} fill="none" stroke="url(#wkg)" strokeWidth="11" strokeLinecap="round" strokeDasharray={`${c * f} ${c}`} transform="rotate(-90 50 50)" />
      <defs><linearGradient id="wkg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="hsl(140 65% 45%)" /><stop offset="1" stopColor="hsl(175 70% 45%)" /></linearGradient></defs>
      <text x="50" y="57" textAnchor="middle" fontSize="22" fontWeight="700" fill="currentColor">{total ? Math.round(f * 100) : 0}%</text>
    </svg>
  );
}

export default function Tasks() {
  const { me, lang } = useApp(); const [toast, show] = useToast(); const km = lang === 'km'; const L = (en, kh) => (km ? kh : en);
  const [week, setWeek] = useState(mondayOf(todayISO())); const [data, setData] = useState(null); const [hist, setHist] = useState(null); const [err, setErr] = useState('');
  const [showAdd, setShowAdd] = useState(false); const [who, setWho] = useState('all'); const [open, setOpen] = useState(null); const [busy, setBusy] = useState(false); const [shut, setShut] = useState({});
  const blank = { title: '', assignee_id: me.id || me.uid || '', store_id: '', due: '' }; const [f, setF] = useState(blank); const [edit, setEdit] = useState(null);
  const load = () => api.get(`/tasks${qs({ week })}`).then((d) => { setData(d); setErr(''); }).catch((e) => setErr(e.message));
  useEffect(() => { api.get(`/tasks/history${qs({ week })}`).then(setHist).catch(() => setHist(null)); }, [week, data]);
  useEffect(() => { setData(null); load(); }, [week]); // eslint-disable-line react-hooks/exhaustive-deps

  const people = data ? data.people : []; const rows = data ? data.rows : []; const photos = (data && data.photos) || {};
  const meId = (people.find((p) => p.name === me.name) || {}).id || '';
  useEffect(() => { if (data && !f.assignee_id) setF((x) => ({ ...x, assignee_id: meId || (people[0] && people[0].id) || '' })); }, [data]); // eslint-disable-line react-hooks/exhaustive-deps
  const shops = me.stores.filter((s) => s.kind !== 'warehouse'); const shopName = (id) => (shops.find((s) => Number(s.id) === Number(id)) || {}).name || '';
  const done = rows.filter((r) => r.status === 'done').length;
  const groups = useMemo(() => {
    const m = new Map(); for (const r of rows) { const k = r.assignee_id || r.assignee_name; if (!m.has(k)) m.set(k, { id: k, name: r.assignee_name || '?', list: [] }); m.get(k).list.push(r); }
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [rows]);
  const q = f.title.trim().toLowerCase(); const sugg = q ? ((data && data.titles) || []).filter((x) => x.toLowerCase().startsWith(q) && x.toLowerCase() !== q).slice(0, 4) : []; const best = sugg[0] || '';
  const shown = who === 'all' ? groups : groups.filter((g) => g.id === who);
  const thisWeek = mondayOf(todayISO()); const meeting = data ? data.meeting : addDays(week, 2);

  const call = async (fn, okMsg) => { setBusy(true); setErr(''); try { await fn(); if (okMsg) show(okMsg); await load(); } catch (x) { setErr(x.message); } setBusy(false); };
  const add = (e) => { e.preventDefault(); if (!f.title.trim()) return; call(async () => { await api.post('/tasks', { ...f, week }); setF({ ...f, title: '', due: '' }); }, L('Task added', 'បានបន្ថែមការងារ')); };
  const setStatus = (r, status) => call(() => api.post(`/tasks/${r.id}`, { status }));
  const del = (r) => { if (!window.confirm(L(`Delete "${r.title}"?`, `លុប "${r.title}"?`))) return; call(async () => { await api.post(`/tasks/${r.id}/delete`); setOpen(null); }); };
  const saveEdit = () => call(async () => { await api.post(`/tasks/${edit.id}`, { title: edit.title, assignee_id: edit.assignee_id, store_id: edit.store_id === '' ? null : Number(edit.store_id), due: edit.due, note: edit.note }); setEdit(null); }, L('Saved', 'បានរក្សាទុក'));
  const carry = () => { if (!window.confirm(L(`Carry ${data.prev_open} unfinished task(s) from last week into this week?`, `យកការងារមិនទាន់ចប់ ${data.prev_open} ពីសប្តាហ៍មុន មកសប្តាហ៍នេះ?`))) return; call(async () => { const d = await api.post('/tasks/carry', { week }); show(L(`${d.copied} task(s) carried over`, `បានយកមក ${d.copied} ការងារ`)); }); };

  const tap = (r) => { setOpen(open === r.id ? null : r.id); setEdit(null); };
  const stOpts = [{ value: 'todo', label: L('To do', 'ត្រូវធ្វើ') }, { value: 'doing', label: L('Doing', 'កំពុងធ្វើ') }, { value: 'done', label: L('Done', 'រួចរាល់') }];

  return (
    <div className="xp">
      <div className="xp-grid">
        <div className="xp-main">
          <div className="xp-month wk-weeknav">
            <button className="xp-arrow" aria-label="Previous week" onClick={() => setWeek(addDays(week, -7))}><NavIcon k="chevL" /></button>
            <h1 className="wk-h1">{fmt(week)} – {fmt(addDays(week, 6))}</h1>
            <button className="xp-arrow" aria-label="Next week" onClick={() => setWeek(addDays(week, 7))}><NavIcon k="chevR" /></button>
            {week !== thisWeek && <button className="chip wk-now" onClick={() => setWeek(thisWeek)}>{L('This week', 'សប្តាហ៍នេះ')}</button>}
          </div>
          <div className="muted small wk-meet"><NavIcon k="attendance" />{L('Meeting', 'ប្រជុំ')}: {L('Wednesday', 'ថ្ងៃពុធ')} {fmt(meeting)}</div>

          {data && data.prev_open > 0 && (
            <div className="wk-carry"><span>{L(`${data.prev_open} unfinished from last week`, `មិនទាន់ចប់ ${data.prev_open} ពីសប្តាហ៍មុន`)}</span><button type="button" className="chip on" disabled={busy} onClick={carry}>{L('Carry over', 'យកមកបន្ត')}</button></div>
          )}

          {rows.length > 0 && (() => {
            const per = groups.map((g) => ({ g, d: g.list.filter((x) => x.status === 'done').length })).sort((a, b) => b.d - a.d || a.g.name.localeCompare(b.g.name));
            const top = per[0]; const doing = rows.filter((r) => r.status === 'doing').length; const todo = rows.filter((r) => r.status === 'todo').length; const late = rows.filter((r) => r.due && r.due < todayISO() && r.status !== 'done').length;
            return (<>
              {top && <Hero tag={L('Done the most', 'ធ្វើរួចច្រើនជាងគេ')} big={top.d} unit={L(top.d === 1 ? 'task' : 'tasks', 'ការងារ')} name={top.g.name} sub={L(`${done} of ${rows.length} tasks done this week`, `បានធ្វើរួច ${done} / ${rows.length} សប្តាហ៍នេះ`)} hue={hueOf(top.g.name)} />}
              <Stats items={[
                { icon: 'check', hue: 150, label: L('Done', 'រួចរាល់'), value: done },
                { icon: 'play', hue: 215, label: L('Doing', 'កំពុងធ្វើ'), value: doing },
                { icon: late ? 'alert' : 'list', hue: late ? 10 : 40, label: late ? L('Overdue', 'ហួសកំណត់') : L('To do', 'ត្រូវធ្វើ'), value: late || todo },
              ]} />
              <div className="lb-split">
                <Ranking title={L('Who did the most', 'អ្នកធ្វើបានច្រើនជាងគេ')} rows={per.map(({ g, d }) => ({ id: g.id, name: g.name, photo: photos[g.id], sub: L(`${g.list.length - d} left`, `នៅសល់ ${g.list.length - d}`), right: `${d}/${g.list.length}`, value: d, active: who === g.id, onClick: () => setWho(who === g.id ? 'all' : g.id) }))} />
                <Donut title={L('Share of done tasks', 'ចំណែកការងាររួច')} slices={per.map(({ g, d }) => ({ name: g.name, value: d, label: String(d) }))} centerTop={L('Done', 'រួចរាល់')} centerBig={`${rows.length ? Math.round((done / rows.length) * 100) : 0}%`} centerSub={`${done}/${rows.length}`} />
              </div>
            </>); })()}

          {err && <div className="error">{err}</div>}
          {!data && !err && <p className="muted">{L('Loading…', 'កំពុងផ្ទុក…')}</p>}
          {data && !rows.length && <div className="xp-card"><p className="muted" style={{ margin: 0 }}>{L('No tasks for this week yet. Add the first one.', 'មិនទាន់មានការងារសប្តាហ៍នេះទេ។ បន្ថែមមួយដំបូង។')}</p></div>}

          {shown.length > 0 && <div className="xp-card wk-table">
            <div className="wk-thead" aria-hidden="true"><span /><span>{L('Task', 'ការងារ')}</span><span>{L('Who', 'អ្នកធ្វើ')}</span><span>{L('Shop', 'ហាង')}</span><span>{L('Due', 'ត្រូវចប់')}</span><span>{L('Status', 'ស្ថានភាព')}</span></div>
            {shown.map((g) => { const d = g.list.filter((x) => x.status === 'done').length; const h = hueOf(g.name); const pct = g.list.length ? Math.round((d / g.list.length) * 100) : 0; const closed = !!shut[g.id]; return (
              <div className="wk-group" key={g.id} style={{ '--h': h }}>
                <div className="wk-grow" role="button" tabIndex={0} aria-expanded={!closed} onClick={() => setShut({ ...shut, [g.id]: !closed })} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setShut({ ...shut, [g.id]: !closed }); } }}>
                  <span className={`wk-chev${closed ? ' shut' : ''}`} aria-hidden="true"><NavIcon k="down" /></span>
                  <span className="wk-sq" aria-hidden="true" />
                  <Avatar name={g.name} photo={photos[g.id]} hue={h} size={36} />
                  <b className="wk-gname">{g.name}</b>
                  <span className="muted small wk-gcount">{d}/{g.list.length}</span>
                  <span className="wk-pbar" title={`${d}/${g.list.length}`}><i style={{ width: `${pct}%` }} /><em>{pct}%</em></span>
                </div>
                {!closed && g.list.map((r) => (
                  <React.Fragment key={r.id}>
                    <div className={`wk-task wk-trow tap${open === r.id ? ' open' : ''}${r.status === 'done' ? ' done' : ''}`} role="button" tabIndex={0} aria-expanded={open === r.id} onClick={() => tap(r)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tap(r); } }}>
                      <button type="button" className={`wk-check ${r.status}`} aria-label={r.status === 'done' ? 'Mark not done' : 'Mark done'} onClick={(e) => { e.stopPropagation(); setStatus(r, r.status === 'done' ? 'todo' : 'done'); }}>{r.status === 'done' && <NavIcon k="check" />}</button>
                      <div className="wk-body"><div className="wk-title">{r.title}</div>
                        <div className="wk-tags">
                          {r.store_id != null && shopName(r.store_id) && <span className="wk-tag wk-narrow">{shopName(r.store_id)}</span>}
                          {r.due && <span className={`wk-tag wk-narrow${r.due < todayISO() && r.status !== 'done' ? ' late' : ''}`}>{L('Due', 'ត្រូវចប់')} {shortDate(r.due)}</span>}
                          {r.carried && <span className="wk-tag">{L('Carried over', 'យកមកពីមុន')}</span>}
                        </div>
                        {r.note && <div className="muted small">{r.note}</div>}
                      </div>
                      <span className="wk-who"><Avatar name={g.name} photo={photos[g.id]} hue={h} size={26} /><span>{g.name.split(' ')[0]}</span></span>
                      <span className="wk-cell">{r.store_id != null && shopName(r.store_id) ? shopName(r.store_id) : <span className="muted">–</span>}</span>
                      <span className={`wk-cell${r.due && r.due < todayISO() && r.status !== 'done' ? ' late' : ''}`}>{r.due ? shortDate(r.due) : <span className="muted">–</span>}</span>
                      <span className={`wk-pill ${r.status}`}>{(stOpts.find((o) => o.value === r.status) || {}).label}</span>
                    </div>
                    {open === r.id && (edit && edit.id === r.id ? (
                      <div className="wk-edit">
                        <input value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} aria-label="Task" />
                        <Choice value={edit.assignee_id} onChange={(v) => setEdit({ ...edit, assignee_id: v })} label="Person" options={people.map((p) => ({ value: p.id, label: p.name.split(' ')[0] }))} />
                        <Choice value={edit.store_id} onChange={(v) => setEdit({ ...edit, store_id: v })} label="Shop" options={[{ value: '', label: L('No shop', 'គ្មានហាង') }, ...shops.map((s) => ({ value: s.id, label: s.name }))]} />
                        <div className="row"><span className="muted small">{L('Due', 'ត្រូវចប់')}</span><input type="date" className="xp-date" value={edit.due} onChange={(e) => setEdit({ ...edit, due: e.target.value })} aria-label="Due" /></div>
                        <input value={edit.note} placeholder={L('Note (optional)', 'កំណត់ចំណាំ (ជាជម្រើស)')} onChange={(e) => setEdit({ ...edit, note: e.target.value })} />
                        <div className="wk-actions"><button type="button" className="chip" onClick={() => setEdit(null)}>{L('Cancel', 'បោះបង់')}</button><button type="button" className="chip on" disabled={busy} onClick={saveEdit}>{L('Save', 'រក្សាទុក')}</button></div>
                      </div>
                    ) : (
                      <div className="wk-actions">
                        <Choice small value={r.status} onChange={(v) => setStatus(r, v)} label="Status" options={stOpts} />
                        <button type="button" className="chip" onClick={() => setEdit({ id: r.id, title: r.title, assignee_id: r.assignee_id, store_id: r.store_id == null ? '' : String(r.store_id), due: r.due || '', note: r.note || '' })}><NavIcon k="edit" />{L('Edit', 'កែ')}</button>
                        <button type="button" className="xp-delbtn" onClick={() => del(r)}><NavIcon k="trash" />{L('Delete', 'លុប')}</button>
                      </div>
                    ))}
                  </React.Fragment>
                ))}
              </div>); })}
          </div>}

          {hist && hist.people.length > 0 && (
            <div className="xp-card">
              <h3 className="xp-title">{L('Last 4 weeks', '៤ សប្តាហ៍ចុងក្រោយ')}</h3>
              <div className="wk-hist">
                <div className="wk-hrow wk-hhead"><span />{hist.weeks.map((w) => <span key={w} className="muted small">{fmt(w)}</span>)}</div>
                {hist.people.map((p) => { const h = hueOf(p.name); return (
                  <div className="wk-hrow" key={p.id}>
                    <span className="wk-hname"><Avatar name={p.name} photo={photos[p.id]} hue={h} size={26} />{p.name.split(' ')[0]}</span>
                    {p.weeks.map((w, i) => (
                      <span className="wk-hcell" key={i} title={`${w.done}/${w.total}`}>{w.total ? <><span className="xp-track"><i style={{ width: `${Math.max((w.done / w.total) * 100, 4)}%`, background: `linear-gradient(90deg, hsl(${h} 75% 55%), hsl(${(h + 55) % 360} 85% 58%))` }} /></span><span className="muted small">{w.done}/{w.total}</span></> : <span className="muted small">–</span>}</span>
                    ))}
                  </div>); })}
              </div>
            </div>
          )}
        </div>

        <form className={`xp-card xp-add wk-add${showAdd ? ' show' : ''}`} onSubmit={add}>
          <button type="button" className="xp-titlerow wk-addtoggle" onClick={() => setShowAdd(!showAdd)} aria-expanded={showAdd}><h3 className="xp-title">{L('Add task', 'បន្ថែមការងារ')}</h3><span className="wk-plus" aria-hidden="true">{showAdd ? '–' : '+'}</span></button>
          <div className="wk-addbody">
          <div className="wk-auto">
            <input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} onKeyDown={(e) => { if ((e.key === 'Tab' || e.key === 'ArrowRight') && best && e.target.selectionStart === f.title.length) { e.preventDefault(); setF({ ...f, title: best }); } }} placeholder={L('What needs to be done?', 'ត្រូវធ្វើអ្វី?')} aria-label="Task" autoComplete="off" />
            {best && <div className="wk-ghost" aria-hidden="true"><span>{f.title}</span>{best.slice(f.title.length)}</div>}
          </div>
          {sugg.length > 0 && <div className="wk-sugg">{sugg.map((x) => <button type="button" key={x} onClick={() => setF({ ...f, title: x })}>{x}</button>)}</div>}
          <div className="muted small">{L('Who', 'អ្នកធ្វើ')}</div>
          <Choice value={f.assignee_id} onChange={(v) => setF({ ...f, assignee_id: v })} label="Person" options={people.map((p) => ({ value: p.id, label: p.name.split(' ')[0] }))} />
          <div className="muted small">{L('Shop (optional)', 'ហាង (ជាជម្រើស)')}</div>
          <Choice value={f.store_id} onChange={(v) => setF({ ...f, store_id: v })} label="Shop" options={[{ value: '', label: L('No shop', 'គ្មានហាង') }, ...shops.map((s) => ({ value: s.id, label: s.name }))]} />
          <div className="row"><span className="muted small">{L('Due (optional)', 'ត្រូវចប់ (ជាជម្រើស)')}</span><input type="date" className="xp-date" value={f.due} onChange={(e) => setF({ ...f, due: e.target.value })} aria-label="Due" /></div>
          <button className="primary" disabled={busy || !f.title.trim()}>{L('Add task', 'បន្ថែមការងារ')}</button>
          </div>
        </form>
      </div>
      {toast}
    </div>
  );
}
