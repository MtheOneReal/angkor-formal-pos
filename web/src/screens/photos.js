// Pick one or many pictures at once and shrink each one (max 3 per record).
export const MAX_PHOTOS = 3;
const shrink = (file) => new Promise((res) => { const r = new FileReader(); r.onload = () => { const img = new Image(); img.onload = () => { const k = Math.min(1, 1100 / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = img.width * k; c.height = img.height * k; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); res(c.toDataURL('image/jpeg', 0.6)); }; img.onerror = () => res(null); img.src = r.result; }; r.onerror = () => res(null); r.readAsDataURL(file); });
export const shrinkAll = async (files) => (await Promise.all([...(files || [])].map(shrink))).filter(Boolean);
