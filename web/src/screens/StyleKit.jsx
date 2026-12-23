import React from 'react';
import { Avatar } from '../ui.jsx';

// Shared "leaderboard" look: purple hero card, pastel stat cards, ranking bars and a ring chart.
export const hueOf = (name) => { let h = 0; for (const c of String(name || '?')) h = (h * 31 + c.codePointAt(0)) % 360; return h; };
const initials = (n) => String(n || '?').trim().split(/\s+/).slice(0, 2).map((w) => String.fromCodePoint(w.codePointAt(0)).toUpperCase()).join('');

const ICONS = {
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  hourglass: <><path d="M7 4h10M7 20h10M8 4c0 4 4 5 4 8s-4 4-4 8M16 4c0 4-4 5-4 8s4 4 4 8" /></>,
  cash: <><rect x="3" y="7" width="18" height="10" rx="2" /><circle cx="12" cy="12" r="2.5" /><path d="M6.5 10v4M17.5 10v4" /></>,
  check: <><circle cx="12" cy="12" r="8.5" /><path d="M8.5 12.3l2.4 2.4 4.6-5" /></>,
  play: <><circle cx="12" cy="12" r="8.5" /><path d="M10.2 8.8l5 3.2-5 3.2z" /></>,
  list: <><path d="M9 7h10M9 12h10M9 17h10" /><circle cx="5.5" cy="7" r="1" /><circle cx="5.5" cy="12" r="1" /><circle cx="5.5" cy="17" r="1" /></>,
  alert: <><path d="M12 4l9 16H3z" /><path d="M12 10v4M12 17.2v.1" /></>,
  crown: <><path d="M4 18h16l1-10-5 4-4-7-4 7-5-4z" /></>,
};
export function LIcon({ k }) { return <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[k]}</svg>; }

export function Hero({ tag, big, unit, name, sub, hue }) {
  return (
    <div className="lb-hero" style={{ '--h': hue }}>
      <span className="lb-tag"><LIcon k="crown" />{tag}</span>
      <div className="lb-herogrid">
        <div>
          <div className="lb-big">{big}<span>{unit}</span></div>
          <div className="lb-hname">{name}</div>
          <div className="lb-hsub">{sub}</div>
        </div>
        <span className="lb-bigav" style={{ '--h': hue }}>{initials(name)}</span>
      </div>
    </div>
  );
}

export function Stats({ items }) {
  return (
    <div className="lb-stats">
      {items.map((s) => (
        <div className="lb-stat" key={s.label} style={{ '--c': s.hue }}>
          <span className="lb-ico"><LIcon k={s.icon} /></span>
          <span className="lb-slabel">{s.label}</span>
          <b className="lb-sval">{s.value}</b>
        </div>
      ))}
    </div>
  );
}

// rows: [{ id, name, sub, right, value, photo, hue, active, onClick }]
export function Ranking({ title, rows, empty }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="lb-rank">
      <h3 className="lb-h">{title}</h3>
      {rows.length === 0 && <p className="muted small" style={{ margin: 0 }}>{empty}</p>}
      {rows.map((r, i) => {
        const h = r.hue ?? hueOf(r.name);
        const Tag = r.onClick ? 'button' : 'div';
        return (
          <Tag key={r.id} type={r.onClick ? 'button' : undefined} className={`lb-row${r.active ? ' on' : ''}`} onClick={r.onClick} style={{ '--h': h }}>
            <span className={`lb-pos p${i + 1}`}>{i + 1}</span>
            <Avatar name={r.name} photo={r.photo} hue={h} size={44} />
            <span className="lb-rmid">
              <span className="lb-rtop"><b>{r.name}</b><span className="lb-rright">{r.right}</span></span>
              <span className="lb-bar"><i style={{ width: `${Math.max((r.value / max) * 100, r.value > 0 ? 4 : 0)}%` }} /></span>
              <span className="muted small">{r.sub}</span>
            </span>
          </Tag>
        );
      })}
    </div>
  );
}

// slices: [{ name, value, label }]
export function Donut({ title, slices, centerTop, centerBig, centerSub }) {
  const total = slices.reduce((a, s) => a + s.value, 0);
  const r = 70; const c = 2 * Math.PI * r; const gap = slices.length > 1 ? 7 : 0; let off = 0;
  return (
    <div className="lb-donutcard">
      <h3 className="lb-h">{title}</h3>
      <div className="lb-donut">
        <svg viewBox="0 0 200 200" aria-hidden="true">
          <circle cx="100" cy="100" r={r} fill="none" stroke="var(--surface2)" strokeWidth="22" />
          {total > 0 && slices.filter((s) => s.value > 0).map((s) => {
            const len = Math.max((s.value / total) * c - gap, 2); const o = off; off += (s.value / total) * c; const col = `hsl(${hueOf(s.name)} 70% 58%)`;
            return <circle key={s.name} cx="100" cy="100" r={r} fill="none" stroke={col} strokeWidth="22" strokeLinecap="round" strokeDasharray={`${len} ${c}`} strokeDashoffset={-o} transform="rotate(-90 100 100)" />;
          })}
        </svg>
        <div className="lb-dcenter"><span>{centerTop}</span><b>{centerBig}</b>{centerSub && <em>{centerSub}</em>}</div>
      </div>
      <div className="lb-legend">{slices.filter((s) => s.value > 0).map((s) => <span key={s.name} className="lb-lg"><i style={{ background: `hsl(${hueOf(s.name)} 70% 58%)` }} />{s.name.split(' ')[0]} <b>{s.label}</b></span>)}</div>
    </div>
  );
}

// "Who paid" ring: thick rounded slices, a name + amount bubble on each, the total in the middle.
// slices: { name, shop, cents }
export function PotRing({ title, slices, centerTop, centerSub, usd, weights }) {
  const [mode, setMode] = React.useState('pie');
  const rows = slices.filter((x) => x.cents > 0 || (weights && x.w > 0));
  const w = (x) => (x.cents > 0 ? x.cents : (x.w || 0)); const sum = rows.reduce((a, x) => a + w(x), 0);
  const total = slices.reduce((a, x) => a + x.cents, 0);
  const r = 78; const c = 2 * Math.PI * r; const gap = rows.length > 1 ? 15 : 0; let acc = 0;
  const parts = rows.map((x) => { const f = sum ? w(x) / sum : 0; const start = acc; acc += f; const mid = (start + f / 2) * 2 * Math.PI - Math.PI / 2; return { ...x, f, start, px: 50 + (r / 200) * 100 * Math.cos(mid), py: 50 + (r / 200) * 100 * Math.sin(mid), col: `hsl(${hueOf(x.name)} 70% 58%)` }; });
  return (
    <div className="lb-donutcard">
      <div className="lb-pothead"><h3 className="lb-h">{title}</h3>
        <div className="lb-switch" role="group" aria-label="Chart type">
          <button type="button" className={mode === 'pie' ? 'on' : ''} aria-label="Ring chart" title="Ring chart" onClick={() => setMode('pie')}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v9h9" /><path d="M20.5 15A9 9 0 1 1 9 3.5" /></svg></button>
          <button type="button" className={mode === 'bar' ? 'on' : ''} aria-label="Bar chart" title="Bar chart" onClick={() => setMode('bar')}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 20v-7M12 20V5M18 20v-11" /></svg></button>
        </div></div>
      <div className="lb-potwrap">{mode === 'bar' ? <div className="lb-potbars">
        <div className="lb-bartotal"><span>{centerTop}</span><b>{usd(total)}</b>{centerSub && <em>{centerSub}</em>}</div>
        {parts.map((x) => <div key={x.name} className="lb-barrow"><div className="lb-barhead"><span><b>{x.name}</b>{x.shop && <small>{x.shop}</small>}</span><strong>{usd(x.cents)}</strong></div><div className="lb-bartrack"><i style={{ width: `${Math.max((w(x) / Math.max(...rows.map(w), 1)) * 100, 4)}%`, background: x.col }} /></div></div>)}
      </div> : <><div className="lb-pot">
        <svg viewBox="0 0 200 200" aria-hidden="true">
          <circle cx="100" cy="100" r={r} fill="none" stroke="var(--surface2)" strokeWidth="20" strokeDasharray="2 7" />
          {parts.map((x) => <circle key={x.name} cx="100" cy="100" r={r} fill="none" stroke={x.col} strokeWidth="20" strokeLinecap="round" strokeDasharray={`${Math.max(x.f * c - gap, 2)} ${c}`} strokeDashoffset={-x.start * c} transform="rotate(-90 100 100)" />)}
        </svg>
        {parts.filter((x) => x.f >= 0.08).map((x) => <span key={x.name} className="lb-bub" style={{ left: `${x.px}%`, top: `${x.py}%` }}><b>{x.name.split(' ')[0]}</b>{usd(x.cents)}</span>)}
        <div className="lb-dcenter"><span>{centerTop}</span><b>{usd(total)}</b>{centerSub && <em>{centerSub}</em>}</div>
      </div>
      <div className="lb-potlist">{parts.map((x) => <div key={x.name} className="lb-potrow"><i style={{ background: x.col }} /><span><b>{x.name}</b>{x.shop && <small>{x.shop}</small>}</span><strong>{usd(x.cents)}</strong></div>)}</div></>}</div>
    </div>
  );
}
