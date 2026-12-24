import React, { useEffect, useRef, useState } from 'react';
import { api, qs } from '../api.js';
import { useApp, Modal, NavIcon, Ic } from '../ui.jsx';

// Staff phone: take a live selfie to clock in (and be at the shop, if the location check is on). Nothing can be picked from the gallery.
export function ClockInFlow({ storeId, checks, onDone, onClose }) {
  const { lang } = useApp(); const L = (en, km) => (lang === 'km' ? km : en);
  const geoOn = !!checks?.geo; const [pos, setPos] = useState(null); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [denied, setDenied] = useState(false); const [geoTry, setGeoTry] = useState(0);
  useEffect(() => {
    if (!geoOn) return undefined;
    if (!navigator.geolocation) { setErr(L('This phone cannot share its location.', 'ទូរស័ព្ទនេះមិនអាចចែករំលែកទីតាំងបានទេ។')); return undefined; }
    const id = navigator.geolocation.watchPosition((p) => { setPos({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }); setDenied(false); setErr((e) => (/location/i.test(e) ? '' : e)); },
      (ge) => (ge && ge.code === 1 ? (setDenied(true), setErr('')) : setErr(L('Allow location for this site in your phone settings, so the app can see you are at the shop.', 'សូមអនុញ្ញាតទីតាំងសម្រាប់គេហទំព័រនេះក្នុងការកំណត់ទូរស័ព្ទ ដើម្បីបញ្ជាក់ថាអ្នកនៅហាង។'))), { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 });
    return () => navigator.geolocation.clearWatch(id);
  }, [geoOn, geoTry]); // eslint-disable-line react-hooks/exhaustive-deps
  const video = useRef(null); const stream = useRef(null); 
  const stop = () => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; };
  const start = async (facing) => {
    stop(); setErr('');
    try {
      const ask = (fm) => navigator.mediaDevices.getUserMedia({ video: { facingMode: fm, width: { ideal: 960 } }, audio: false });
      try { stream.current = await ask({ exact: facing }); } catch { stream.current = await ask({ ideal: facing }); } // some phones ignore "ideal", so ask for the exact camera first
      if (video.current) { video.current.srcObject = stream.current; await video.current.play(); }
    } catch { setErr(L('The camera is blocked. Allow the camera for this site in your phone settings, then try again.', 'កាមេរ៉ាត្រូវបានបិទ។ សូមអនុញ្ញាតកាមេរ៉ាសម្រាប់គេហទំព័រនេះក្នុងការកំណត់ទូរស័ព្ទ រួចព្យាយាមម្តងទៀត។')); }
  };
  const [flip, setFlip] = useState(false); const facing = flip ? 'environment' : 'user'; // the selfie camera is the front one; flip = the person switched
  useEffect(() => { start(facing); return stop; }, [flip]); // eslint-disable-line react-hooks/exhaustive-deps
  const snap = async () => {
    const v = video.current; if (!v?.videoWidth) return; if (geoOn && !pos) { setErr(L('Still finding your location… wait a moment and try again.', 'កំពុងរកទីតាំង… សូមរង់ចាំបន្តិច រួចព្យាយាមម្តងទៀត។')); return; } setBusy(true); setErr('');
    const w = 320; const h = Math.round((v.videoHeight / v.videoWidth) * w); const cv = document.createElement('canvas'); cv.width = w; cv.height = h; cv.getContext('2d').drawImage(v, 0, 0, w, h);
    try { await api.post('/attendance/clock-in', { store_id: storeId, selfie: cv.toDataURL('image/jpeg', 0.6), ...(pos ? { lat: pos.lat, lng: pos.lng, acc: pos.acc } : {}) }); stop(); onDone(); }
    catch (e) { setErr(e.message); setBusy(false) }
  };
  return (
    <Modal title={L('Take a selfie to clock in', 'ថតរូបខ្លួនឯងដើម្បីចូលធ្វើការ')} onClose={() => { stop(); onClose(); }}>
      <div style={{ position: 'relative', background: '#000', borderRadius: 12, overflow: 'hidden', aspectRatio: '3 / 4', maxHeight: '60vh', margin: '0 auto', width: 'min(100%, 360px)' }}>
        <video ref={video} playsInline muted style={{ width: '100%', height: '100%', objectFit: 'cover', transform: facing === 'user' ? 'scaleX(-1)' : 'none' }} />
        <button type="button" className="xp-up" aria-label={L('Switch camera', 'ប្តូរកាមេរ៉ា')} title={L('Switch camera', 'ប្តូរកាមេរ៉ា')} onClick={() => setFlip((f) => !f)} style={{ position: 'absolute', right: 10, bottom: 10, padding: 6, background: 'var(--surface)', border: '1px solid var(--line)', boxShadow: '0 4px 14px rgba(0,0,0,.3)' }}><span className="ico" style={{ '--h': 200 }}><NavIcon k="flipcam" /></span></button>
      </div>
      {geoOn && <p className="small muted" style={{ textAlign: 'center', margin: '8px 0 0' }}><Ic k="pin" h={150} s={18} />{pos ? L('Location found', 'បានរកឃើញទីតាំង') : L('Finding your location…', 'កំពុងរកទីតាំង…')}</p>}
      {<button className="btn primary big" style={{ width: '100%', marginTop: 12 }} disabled={busy} onClick={snap}>{busy ? '…' : <><Ic k="camera" h={200} s={18} />{L('Take photo and clock in', 'ថតរូប និងចូលធ្វើការ')}</>}</button>}
      {err && <div className="error" style={{ marginTop: 8 }}>{err}</div>}
    </Modal>
  );
}
