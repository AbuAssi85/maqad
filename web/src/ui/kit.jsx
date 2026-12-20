// مكونات واجهة مشتركة
import { h } from 'preact';
import { useEffect, useState, useRef } from 'preact/hooks';
import { subscribe, S, live, save, can } from '../lib/store';
import { norm, initials, custCode, toLatin } from '../lib/util';
import { customerDebt, customerWallet, customerOpenSession } from '../lib/logic';

export function useStore() {
  const [, set] = useState(0);
  useEffect(() => subscribe(v => set(v)), []);
  return S;
}
export function useNow(ms = 1000) {
  const [n, set] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => set(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return n;
}

const P = {
  logo: <g><rect x="3" y="3" width="18" height="18" rx="5" fill="currentColor" stroke="none" opacity=".18" /><path d="M7 16v-5a5 5 0 0 1 10 0v5M5 16h14M8 19v-3M16 19v-3" /></g>,
  home: <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />,
  users: <g><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14a5.5 5.5 0 0 1 3.5 6" /></g>,
  cup: <g><path d="M4 8h13v5a6 6 0 0 1-6 6h-1a6 6 0 0 1-6-6z" /><path d="M17 9h1.5a2.5 2.5 0 0 1 0 5H17M8 3v2M12 3v2" /></g>,
  door: <g><path d="M5 21V4a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v17M3 21h18" /><circle cx="15" cy="12" r="1" fill="currentColor" /></g>,
  lock: <g><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></g>,
  card: <g><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 10h18M7 15h4" /></g>,
  chart: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  gear: <g><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.8 1.2V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-2.8-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3.1 14H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.2-2.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 10 3.1V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.8 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1A1.7 1.7 0 0 0 20.9 10H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></g>,
  menu: <path d="M4 6h16M4 12h16M4 18h16" />,
  plus: <path d="M12 5v14M5 12h14" />,
  play: <path d="M7 4.5v15l12-7.5z" />,
  pause: <path d="M8 5v14M16 5v14" />,
  stop: <rect x="6" y="6" width="12" height="12" rx="2" />,
  search: <g><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></g>,
  x: <path d="M6 6l12 12M18 6 6 18" />,
  check: <path d="m5 12 5 5L20 7" />,
  wallet: <g><path d="M3 7a2 2 0 0 1 2-2h13v4" /><rect x="3" y="7" width="18" height="13" rx="2" /><circle cx="16" cy="13.5" r="1.3" fill="currentColor" /></g>,
  cash: <g><rect x="2" y="6" width="20" height="12" rx="2" /><circle cx="12" cy="12" r="2.6" /><path d="M6 9v6M18 9v6" /></g>,
  msg: <path d="M21 12a8.5 8.5 0 0 1-12.4 7.6L3 21l1.5-5A8.5 8.5 0 1 1 21 12z" />,
  alert: <g><path d="M12 3 2 20h20z" /><path d="M12 10v4M12 17v.5" /></g>,
  sync: <path d="M20 11a8 8 0 0 0-14.6-4.4L4 8M4 4v4h4M4 13a8 8 0 0 0 14.6 4.4L20 16M20 20v-4h-4" />,
  bell: <path d="M6 9a6 6 0 0 1 12 0c0 5 2 6.5 2 6.5H4S6 14 6 9zM10 19.5a2 2 0 0 0 4 0" />,
  logout: <path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l-5-5 5-5M5 12h11" />,
  receipt: <path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6M9 16h3" />,
  clock: <g><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></g>,
  box: <g><path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5z" /><path d="M3 7.5 12 12l9-4.5M12 12v9" /></g>,
  trash: <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />,
  edit: <path d="M4 20h4L19 9l-4-4L4 16zM14 6l4 4" />,
  userplus: <g><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0M19 8v6M16 11h6" /></g>,
  cal: <g><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></g>,
  coins: <g><ellipse cx="9" cy="7" rx="6" ry="3" /><path d="M3 7v5c0 1.7 2.7 3 6 3s6-1.3 6-3V7M3 12v5c0 1.7 2.7 3 6 3 1.2 0 2.3-.2 3.2-.5" /><circle cx="17" cy="16" r="4" /></g>,
  shield: <path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z" />,
  wifioff: <path d="M3 3l18 18M8.5 16.5a5 5 0 0 1 7 0M5 12.5a10 10 0 0 1 5-2.7M19 12.5a10 10 0 0 0-2.3-1.6M2 8.8a15 15 0 0 1 4.5-2.6M22 8.8A15 15 0 0 0 11 5.1M12 20h.01" />,
  bolt: <path d="M13 2 4 14h7l-1 8 9-12h-7z" />,
  flame: <path d="M12 21a6 6 0 0 0 6-6c0-4-3-6-3.5-10-2 1.5-3.5 4-3.5 6-1-1-1.5-2.5-1.5-3.5C7 9 6 11.5 6 15a6 6 0 0 0 6 6z" />,
  print: <g><path d="M6 9V3h12v6" /><rect x="3" y="9" width="18" height="8" rx="2" /><path d="M6 14h12v7H6z" /></g>,
  back: <path d="m9 6 6 6-6 6" />,
  undo: <path d="M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3" />,
};
export function Icon({ n, ...rest }) {
  // حجم افتراضي 20px حتى لا تتمدد الأيقونة إن لم يحدد لها CSS حجمًا
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" {...rest}>{P[n] || P.box}</svg>;
}

// ---------- إشعارات ----------
let pushToast = () => {};
export const toast = (msg, kind = '') => {
  // المساحة موقوفة: ما يُحفظ يبقى على الجهاز حتى يُعاد التفعيل
  if (kind === 'ok' && S.meta?.space_status?.block && !S.meta.demo && location.hash !== '#platform') msg = `${msg} — على الجهاز فقط، الحفظ على الخادم متوقف`;
  pushToast({ msg, kind, id: Math.random() });
};
export function Toasts() {
  const [list, set] = useState([]);
  useEffect(() => {
    pushToast = (t) => { set(l => [...l, t]); setTimeout(() => set(l => l.filter(x => x.id !== t.id)), 3200); };
  }, []);
  return <div class="toasts" role="status" aria-live="polite">{list.map(t => <div key={t.id} class={`toast ${t.kind}`}>{t.msg}</div>)}</div>;
}

// ---------- نوافذ ----------
let pushDialog = () => {};
export function Dialogs() {
  const [d, set] = useState(null);
  useEffect(() => { pushDialog = set; }, []);
  if (!d) return null;
  const close = (v) => { set(null); d.resolve(v); };
  return (
    <Modal title={d.title || 'تأكيد'} onClose={() => close(false)}
      footer={<>{d.cancel !== false && <button class="btn" onClick={() => close(false)}>إلغاء</button>}
        <button class={`btn ${d.danger ? 'danger' : 'pri'}`} onClick={() => close(true)}>{d.ok || 'تأكيد'}</button></>}>
      <p style="margin:0;white-space:pre-line">{d.msg}</p>
    </Modal>
  );
}
export const confirmBox = (msg, opts = {}) => new Promise(resolve => pushDialog({ msg, ...opts, resolve }));

export function Modal({ title, onClose, children, footer, wide }) {
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') onClose?.(); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div class="overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div class={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div class="modal-head"><h2>{title}</h2><button class="btn icon ghost" onClick={onClose} aria-label="إغلاق"><Icon n="x" /></button></div>
        {children}
        {footer && <div class="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export const Field = ({ label, children, hint }) => (
  <label class="field"><span>{label}</span>{children}{hint && <small class="muted">{hint}</small>}</label>
);
export const Money = ({ v, cls = '' }) => <span class={`num ${cls}`}>{fmtMoney(v)}</span>;
import { money as fmtMoney } from '../lib/util';

export function NumIn({ value, onInput, step = 'any', ...rest }) {
  return <input inputMode="decimal" value={value} onInput={(e) => onInput(toLatin(e.target.value))} {...rest} />;
}

export const Empty = ({ icon = 'box', children }) => <div class="empty"><Icon n={icon} /><div>{children}</div></div>;

export const Opt = ({ on, onPick, title, sub, price, name = 'opt' }) => (
  <label class={`opt ${on ? 'on' : ''}`}>
    <input type="radio" name={name} checked={!!on} onChange={onPick} />
    <span class="ring" aria-hidden="true" />
    <span class="txt"><span class="t">{title}</span>{sub && <span class="s">{sub}</span>}</span>
    {price != null && <span class="p">{price}</span>}
  </label>
);

export function Seg({ value, options, onChange }) {
  return <div class="seg">{options.map(([v, l]) => <button type="button" key={v} class={value === v ? 'on' : ''} onClick={() => onChange(v)}>{l}</button>)}</div>;
}

// ---------- اختيار عميل ----------
export function CustomerPicker({ value, onChange, allowGuest, guest, onGuest, autoFocus }) {
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [nn, setNn] = useState({ name: '', phone: '' });
  const ref = useRef();
  useEffect(() => { if (autoFocus) ref.current?.focus(); }, []);
  const sel = value && live('customers').find(c => c.id === value);
  if (sel) {
    const debt = customerDebt(sel.id), wal = customerWallet(sel.id);
    return (
      <div class="card flat tight row between">
        <div class="row nowrap"><div class="avatar">{initials(sel.name)}</div>
          <div><div style="font-weight:600">{sel.name}</div><div class="small muted num">{sel.phone || sel.code}</div></div></div>
        <div class="row">{debt > 0 && <span class="chip bad">عليه <Money v={debt} /></span>}{wal > 0 && <span class="chip ok">رصيد <Money v={wal} /></span>}
          <button class="btn sm ghost" onClick={() => onChange(null)}>تغيير</button></div>
      </div>
    );
  }
  const nq = norm(q);
  const res = nq ? live('customers').filter(c => norm(c.name).includes(nq) || norm(c.phone || '').includes(nq) || norm(c.code || '').includes(nq)).slice(0, 8) : [];
  const create = async () => {
    if (!nn.name.trim()) return toast('اكتب اسم العميل', 'bad');
    const c = await save('customers', { name: nn.name.trim(), phone: toLatin(nn.phone).trim(), code: custCode(), tags: [] });
    setAdding(false); setNn({ name: '', phone: '' }); setQ(''); onChange(c.id);
  };
  if (adding) return (
    <div class="card flat tight stack">
      <Field label="اسم العميل"><input value={nn.name} onInput={e => setNn({ ...nn, name: e.target.value })} autoFocus /></Field>
      <Field label="رقم الجوال"><input inputMode="tel" value={nn.phone} placeholder="059xxxxxxx" onInput={e => setNn({ ...nn, phone: e.target.value })} /></Field>
      <div class="row"><button class="btn pri grow" onClick={create}>حفظ واختيار</button><button class="btn" onClick={() => setAdding(false)}>رجوع</button></div>
    </div>
  );
  return (
    <div class="stack">
      <div class="search"><Icon n="search" /><input ref={ref} value={q} placeholder="ابحث بالاسم أو الجوال…" onInput={e => setQ(e.target.value)} /></div>
      {res.length > 0 && <div class="card flat tight list">{res.map(c => {
        const open = customerOpenSession(c.id);
        return <div class="li" key={c.id} onClick={() => { onChange(c.id); setQ(''); }}>
          <div class="avatar">{initials(c.name)}</div>
          <div class="grow"><div class="t">{c.name}</div><div class="s num">{c.phone || c.code}</div></div>
          {open && <span class="chip pri">داخل الآن</span>}
        </div>;
      })}</div>}
      <div class="row">
        {can('customers.manage') && <button class="btn sm soft" onClick={() => { setAdding(true); setNn({ name: /\d/.test(q) ? '' : q, phone: /\d/.test(q) ? q : '' }); }}><Icon n="userplus" />عميل جديد</button>}
        {allowGuest && <input style="flex:1;min-width:160px" placeholder="أو اسم زبون عابر" value={guest || ''} onInput={e => onGuest(e.target.value)} />}
      </div>
    </div>
  );
}
