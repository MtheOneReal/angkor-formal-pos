import React from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import App from './App.jsx';
createRoot(document.getElementById('root')).render(<App />);

// Keep the Home Screen app up to date: when the app is opened or comes back to the front,
// look for a newer build and reload once if there is one.
(function autoUpdate() {
  const running = [...document.scripts].map((s) => s.src).find((s) => /assets\/index-[^/]+\.js/.test(s));
  if (!running) return;
  const check = async () => {
    try {
      const r = await fetch(`./index.html?v=${Date.now()}`, { cache: 'no-store' });
      const m = (await r.text()).match(/assets\/index-[^"']+\.js/);
      if (!m || running.endsWith(m[0])) return;
      if (sessionStorage.getItem('af_reloaded') === m[0]) return; // never loop
      sessionStorage.setItem('af_reloaded', m[0]); location.reload();
    } catch { /* offline: try again next time */ }
  };
  check();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
})();
