// أدوات عامة: معرفات، أرقام، عملة، تواريخ
export const uuid = () =>
  (crypto.randomUUID ? crypto.randomUUID() :
    'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
      const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 3) | 8).toString(16);
    }));

// تحويل الأرقام العربية/الفارسية إلى لاتينية
export const toLatin = (s) => String(s ?? '')
  .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
  .replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
  .replace(/[٫،]/g, '.');

export const num = (v, d = 0) => {
  const n = parseFloat(toLatin(v));
  return Number.isFinite(n) ? n : d;
};
export const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
export const roundTo = (x, step) => {
  const s = Number(step) || 0.01;
  return r2(Math.round(((Number(x) || 0) + 1e-9) / s) * s);
};

export const money = (x, opts = {}) => {
  const v = r2(x);
  const s = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 });
  return `${v < 0 ? '−' : ''}${s}${opts.bare ? '' : ' ₪'}`;
};

export const pad = (n) => String(n).padStart(2, '0');
export const fmtDur = (min) => {
  const m = Math.max(0, Math.floor(min));
  return `${Math.floor(m / 60)}:${pad(m % 60)}`;
};
export const fmtClock = (ms) => {
  const t = Math.max(0, Math.floor(ms / 1000));
  return `${pad(Math.floor(t / 3600))}:${pad(Math.floor((t % 3600) / 60))}:${pad(t % 60)}`;
};

const tf = new Intl.DateTimeFormat('ar', { hour: 'numeric', minute: '2-digit', numberingSystem: 'latn' });
const df = new Intl.DateTimeFormat('ar', { day: 'numeric', month: 'long', numberingSystem: 'latn' });
const dfy = new Intl.DateTimeFormat('ar', { day: 'numeric', month: 'short', year: 'numeric', numberingSystem: 'latn' });
const wdf = new Intl.DateTimeFormat('ar', { weekday: 'long' });
export const fmtTime = (d) => d ? tf.format(new Date(d)) : '';
export const fmtDate = (d) => d ? df.format(new Date(d)) : '';
export const fmtDateY = (d) => d ? dfy.format(new Date(d)) : '';
export const fmtDateTime = (d) => d ? `${fmtDate(d)} · ${fmtTime(d)}` : '';
export const weekday = (d) => wdf.format(new Date(d));

// تواريخ محلية (الجهاز يعمل بتوقيت غزة)
export const ymd = (d = new Date()) => {
  const x = new Date(d); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
};
export const startOfDay = (d = new Date()) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
export const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
export const parseYmd = (s) => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); };
export const daysBetween = (a, b) => Math.round((startOfDay(b) - startOfDay(a)) / 86400000);
export const minutesOfDay = (d) => { const x = new Date(d); return x.getHours() * 60 + x.getMinutes(); };
export const timeToMin = (t) => { if (!t) return null; const [h, m] = String(t).split(':').map(Number); return h * 60 + (m || 0); };
export const inWindow = (d, start, end) => {
  const s = timeToMin(start), e = timeToMin(end); if (s == null || e == null) return true;
  const m = minutesOfDay(d);
  return s <= e ? m >= s && m < e : m >= s || m < e; // يدعم الفترات التي تمر بمنتصف الليل
};

export const greet = () => {
  const h = new Date().getHours();
  return h < 12 ? 'صباح الخير' : 'مساء الخير';
};

// أرقام غزة: 059/056 → 970
export const waPhone = (p) => {
  let s = toLatin(p).replace(/\D/g, '');
  if (!s) return '';
  if (s.startsWith('00')) s = s.slice(2);
  if (s.startsWith('0')) s = '970' + s.slice(1);
  if (s.length === 9 && /^5/.test(s)) s = '970' + s;
  return s;
};
export const waLink = (phone, text) => `https://wa.me/${waPhone(phone)}?text=${encodeURIComponent(text)}`;

export const shortNo = () => {
  const d = new Date();
  return `${String(d.getFullYear()).slice(2)}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
};
export const custCode = () => `C-${Math.floor(10000 + Math.random() * 90000)}`;

export const by = (k, dir = 1) => (a, b) => ((a[k] ?? '') > (b[k] ?? '') ? dir : (a[k] ?? '') < (b[k] ?? '') ? -dir : 0);
export const sum = (arr, f) => arr.reduce((s, x) => s + (Number(f ? f(x) : x) || 0), 0);
export const norm = (s) => toLatin(s).toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').trim();
export const initials = (name = '') => name.trim().split(/\s+/).slice(0, 2).map(w => w[0]).join(' ');
