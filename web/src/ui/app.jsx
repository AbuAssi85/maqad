// هيكل التطبيق: الدخول، الشريط العلوي، التنقل، الصفحات
import { h } from 'preact';
import { useState, useEffect } from 'preact/hooks';
import { useStore, Icon, Toasts, Dialogs, Modal, Field, toast, confirmBox } from './kit';
import { Home, Cafe } from './front';
import { Customers, Memberships } from './people';
import { Rooms, Lockers, Shift, Expenses } from './places';
import { Dashboard, Reports } from './admin';
import { Settings, SyncPage } from './settings';
import { Platform, leftText, dn } from './platform';
import { Invoices } from './invoices';
import { Bell, AlertsPanel, Reminders } from './alerts';
import { S, get, can, canAny, modOn, myBranches, currentBranch, setMeta, login, registerSpace, enterDemo, logout, relogin, me, regInfo } from '../lib/store';
import { waLink } from '../lib/util';
import { seedDemo } from '../lib/demo';

const ROUTES = {
  home: { l: 'الاستقبال', i: 'home', ok: () => true },
  customers: { l: 'العملاء', i: 'users', ok: () => true },
  cafe: { l: 'الكافيتريا', i: 'cup', ok: () => modOn('cafeteria') && can('cafeteria.sell') },
  rooms: { l: 'القاعات', i: 'door', ok: () => modOn('rooms') && can('rooms.manage') },
  lockers: { l: 'اللوكرز', i: 'lock', ok: () => modOn('lockers') && can('lockers.manage') },
  memberships: { l: 'الاشتراكات', i: 'card', ok: () => modOn('memberships') },
  invoices: { l: 'الفواتير', i: 'receipt', ok: () => canAny('payments.collect', 'reports.view', 'billing.void') },
  reminders: { l: 'تذكير العملاء', i: 'msg', ok: () => canAny('customers.manage', 'payments.collect', 'memberships.sell') },
  shift: { l: 'الوردية', i: 'cash', ok: () => modOn('shifts') && can('shifts.manage') },
  expenses: { l: 'المصروفات', i: 'receipt', ok: () => modOn('expenses') && can('expenses.manage') },
  dashboard: { l: 'الإدارة', i: 'chart', ok: () => modOn('reports') && can('reports.view') },
  reports: { l: 'التقارير', i: 'chart', ok: () => modOn('reports') && can('reports.view') },
  config: { l: 'الإعدادات', i: 'gear', ok: () => canAny('settings.manage', 'staff.manage', 'inventory.manage') },
  sync: { l: 'المزامنة والحساب', i: 'sync', ok: () => true },
  platform: { l: 'إدارة المنصة', i: 'shield', ok: () => !!S.meta.is_pa && !S.meta.demo },
};
const MOBILE_BASE = ['home', 'customers', 'cafe', 'rooms', 'lockers', 'memberships'];
const DEMO_ONLY = !!import.meta.env.VITE_DEMO_ONLY;

function Logo() { return <svg viewBox="0 0 32 32" fill="none" aria-hidden="true"><rect width="32" height="32" rx="9" fill="#e59a2f" /><path d="M9 21v-6.5a7 7 0 0 1 14 0V21M7 21h18M11 25v-4M21 25v-4" stroke="#1d4a37" stroke-width="2.4" stroke-linecap="round" /></svg>; }

function SyncChip({ onClick }) {
  const st = S.sync.state;
  const pending = S.outbox.filter(o => !o.applied).length;
  if (S.meta.demo) return <button class="sync ok" onClick={onClick} title="وضع التجربة"><span class="dot warn" /><span class="lbl">تجربة</span></button>;
  const online = navigator.onLine;
  const weak = st === 'offline';
  const cls = !online ? 'off' : st === 'error' || st === 'auth' || st === 'errors' || st === 'blocked' ? 'bad' : (pending || weak) ? 'warn' : '';
  const label = !online ? 'بدون اتصال' : st === 'syncing' ? 'مزامنة…' : st === 'auth' ? 'سجّل الدخول' : st === 'blocked' ? 'الحفظ متوقف' : weak ? (pending ? `${pending} بانتظار` : 'اتصال ضعيف') : pending ? `${pending} بانتظار` : 'متزامن';
  return <button class={`sync ${cls ? '' : 'ok'}`} onClick={onClick} aria-label={`حالة المزامنة: ${label}`} title={label}><span class={`dot ${cls}`} /><span class="lbl">{label}</span></button>;
}

export function App() {
  useStore();
  const [route, setRoute] = useState(() => (location.hash || '').slice(1) || 'home');
  const [alertsOpen, setAlertsOpen] = useState(false);
  useEffect(() => { const f = () => setRoute((location.hash || '').slice(1) || 'home'); window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);
  const go = (r) => { if (location.hash.slice(1) !== r) location.hash = r; setRoute(r); window.scrollTo(0, 0); };
  if (!S.ready) return <div class="auth"><div class="logo"><Logo /><h1>مقعد</h1></div></div>;
  if (!S.meta.space_id || !get('spaces', S.meta.space_id)) return <><Auth /><Toasts /><Dialogs /></>;
  const { staff } = me();
  if (!staff) return <><Auth /><Toasts /><Dialogs /></>;
  const r = ROUTES[route] && ROUTES[route].ok() ? route : 'home';
  const bs = myBranches();
  const b = currentBranch();
  const adminMode = r === 'dashboard' || r === 'reports' || r === 'config' || r === 'expenses' || r === 'platform';
  const navItems = Object.keys(ROUTES).filter(k => ROUTES[k].ok());
  // الجوال: 4 أزرار + المزيد؛ لصاحب صلاحية التقارير تظهر «الإدارة» بدل الزر الرابع
  const base = MOBILE_BASE.filter(k => ROUTES[k].ok());
  const mobile = ROUTES.dashboard.ok() ? [...base.slice(0, 3), 'dashboard'] : base.slice(0, 4);
  const exitDemo = async () => { await logout(true); go('home'); };
  const doLogout = async () => {
    if (S.meta.demo) {
      if (await confirmBox('الخروج من وضع التجربة؟ ستُحذف البيانات التجريبية من هذا الجهاز.', { ok: 'خروج' })) await exitDemo();
      return;
    }
    const who = me()?.full_name || '';
    if (!(await confirmBox(`تسجيل الخروج${who ? ` (${who})` : ''} من هذا الجهاز؟`, { ok: 'تسجيل الخروج' }))) return;
    try { await logout(); } catch (e) {
      if (await confirmBox(`${e.message}\nالخروج الآن سيحذف هذه العمليات نهائيًا.`, { danger: true, ok: 'خروج وحذف' })) await logout(true);
    }
  };
  return (
    <div class="app">
      <header class="top">
        <div class="brand"><Logo /><span>مقعد</span></div>
        <span class="space">{get('spaces', S.meta.space_id)?.name}</span>
        <span class="grow" />
        {bs.length > 1 && <select value={b?.id} onChange={e => setMeta('branch_id', e.target.value)} aria-label="الفرع">{bs.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}
        {can('reports.view') && modOn('reports') && <div class="modes" role="tablist">
          <button class={!adminMode ? 'on' : ''} onClick={() => go('home')}>الاستقبال</button>
          <button class={adminMode ? 'on' : ''} onClick={() => go('dashboard')}>الإدارة</button></div>}
        <Bell onOpen={() => setAlertsOpen(true)} />
        <SyncChip onClick={() => go('sync')} />
        <button class="top-btn" onClick={doLogout} title={S.meta.demo ? 'الخروج من التجربة' : 'تسجيل الخروج'} aria-label={S.meta.demo ? 'الخروج من التجربة' : 'تسجيل الخروج'}>
          <Icon n="logout" /><span class="lbl">{S.meta.demo ? 'خروج' : 'تسجيل الخروج'}</span></button>
      </header>
      <nav class="nav" aria-label="التنقل">
        {navItems.map(k => <button key={k} class={`${r === k && route !== 'more' ? 'on' : ''} ${mobile.includes(k) ? '' : 'side-only'}`} onClick={() => go(k)}><Icon n={ROUTES[k].i} /><span>{ROUTES[k].l}</span></button>)}
        <button class={`more-btn ${route === 'more' || !mobile.includes(r) ? 'on' : ''}`} onClick={() => go('more')}><Icon n="menu" /><span>المزيد</span></button>
      </nav>
      <main class="main">
        {!S.meta.demo && r !== 'platform' && <SubBanner />}
        {route === 'more' ? <More items={navItems.filter(k => !mobile.includes(k))} go={go} /> : <>
          {r === 'home' && <Home go={go} />}
          {r === 'customers' && <Customers />}
          {r === 'cafe' && <Cafe />}
          {r === 'rooms' && <Rooms />}
          {r === 'lockers' && <Lockers />}
          {r === 'memberships' && <Memberships />}
          {r === 'invoices' && <Invoices />}
          {r === 'reminders' && <Reminders />}
          {r === 'shift' && <Shift />}
          {r === 'expenses' && <Expenses />}
          {r === 'dashboard' && <Dashboard go={go} />}
          {r === 'reports' && <Reports />}
          {r === 'config' && <Settings />}
          {r === 'sync' && <SyncPage onExitDemo={exitDemo} />}
          {r === 'platform' && <Platform />}
        </>}
      </main>
      {S.sync.state === 'auth' && !S.meta.demo && <Relogin />}
      {alertsOpen && <AlertsPanel go={go} onClose={() => setAlertsOpen(false)} />}
      <Toasts /><Dialogs />
    </div>
  );
}

// تنبيه اشتراك المساحة في المنصة (انتهاء قريب، سماح، إيقاف، انتظار موافقة)
function SubBanner() {
  const st = S.meta.space_status;
  if (!st) return null;
  const c = st.contact || {};
  const contact = c.phone ? <a class="btn sm" href={waLink(c.phone, `مرحبًا، بخصوص اشتراك مساحة ${get('spaces', S.meta.space_id)?.name || ''} (${S.meta.space_code}) في مقعد`)} target="_blank" rel="noopener"><Icon n="msg" />تواصل مع الإدارة</a> : null;
  const d = st.days_left;
  if (st.block) return <div class="alert bad sub-banner"><Icon n="alert" /><div class="grow"><b>{st.block}</b><div class="small">بياناتك محفوظة وتستطيع تصفحها، لكن العمليات الجديدة لن تُرسل للخادم حتى تُحل المشكلة.{c.phone ? '' : ' تواصل مع إدارة المنصة.'}</div></div>{contact}</div>;
  if (st.state === 'grace') return <div class="alert sub-banner"><Icon n="clock" /><div class="grow"><b>انتهى اشتراك المساحة</b><div class="small">يستمر الحفظ لمدة {dn(d + (st.grace_days || 0) + 1)} أخرى فقط. جدّد الاشتراك لتجنّب توقف الحفظ.</div></div>{contact}</div>;
  if ((st.state === 'trial' && d <= 7) || (st.state === 'active' && d <= 5)) return <div class="alert info sub-banner"><Icon n="cal" /><div class="grow"><b>{st.state === 'trial' ? 'الفترة التجريبية' : 'الاشتراك'}: {leftText(d)}</b>{st.state === 'trial' && <div class="small">تواصل مع الإدارة لاختيار خطة ومتابعة العمل دون انقطاع.</div>}</div>{contact}</div>;
  return null;
}

function More({ items, go }) {
  const { staff, role } = me();
  return (
    <div class="stack" style="gap:16px">
      <h1>المزيد</h1>
      <div class="card row between"><div><b>{staff?.full_name}</b><div class="small muted">{staff?.is_owner ? 'المالك' : role?.name}{S.meta.demo ? ' · وضع التجربة' : ''}</div></div></div>
      <div class="grid3">{items.map(k => <button key={k} class="btn big" onClick={() => go(k)}><Icon n={ROUTES[k].i} />{ROUTES[k].l}</button>)}</div>
    </div>
  );
}

function Relogin() {
  const [p, setP] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal title="سجّل الدخول من جديد" onClose={() => {}} footer={<button class="btn pri" disabled={busy || !p} onClick={async () => {
      setBusy(true); try { await relogin(p); toast('تم', 'ok'); } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
    }}>دخول</button>}>
      <div class="stack"><div class="alert">انتهت جلسة الدخول. عملك محفوظ على الجهاز، أدخل كلمة المرور لمتابعة المزامنة.</div>
        <div class="small muted num">{S.meta.username}@{S.meta.space_code}</div>
        <Field label="كلمة المرور"><input type="password" dir="ltr" value={p} onInput={e => setP(e.target.value)} autoFocus /></Field></div>
    </Modal>
  );
}

// ---------------- الدخول والتسجيل ----------------
function Auth() {
  const [mode, setMode] = useState('login');
  const [busy, setBusy] = useState(false);
  const [v, setV] = useState({ space_code: (() => { try { return localStorage.getItem('maqad-last-code') || ''; } catch { return ''; } })(), username: '', password: '', space_name: '', owner_name: '', branch_name: '', phone: '', seed: true });
  const set = (k) => (e) => setV({ ...v, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const offline = !navigator.onLine;
  const [reg, setReg] = useState(null);
  useEffect(() => { if (mode === 'register' && !reg && !offline) regInfo().then(setReg).catch(() => setReg({ mode: 'open' })); }, [mode]);
  const doLogin = async (e) => {
    e.preventDefault(); setBusy(true);
    try { await login(v.space_code, v.username, v.password); try { localStorage.setItem('maqad-last-code', v.space_code.trim().toLowerCase()); } catch { /* */ } }
    catch (err) { toast(err.message, 'bad'); } finally { setBusy(false); }
  };
  const doRegister = async (e) => {
    e.preventDefault(); setBusy(true);
    try { const r = await registerSpace({ ...v, space_code: v.space_code.trim().toLowerCase(), username: v.username.trim().toLowerCase() }); toast(r.approved === false ? 'أُنشئت مساحتك وهي بانتظار موافقة الإدارة' : 'أُنشئت مساحتك، أهلًا بك', 'ok'); }
    catch (err) { toast(err.message, 'bad'); } finally { setBusy(false); }
  };
  return (
    <div class="auth">
      <div class="logo"><Logo /><h1>مقعد</h1><p>إدارة مساحات العمل والدراسة — بالشيكل، ويعمل بدون إنترنت</p></div>
      <div class="card stack">
        {offline && <div class="alert bad"><Icon n="wifioff" />لا يوجد اتصال. أول تسجيل دخول يحتاج إنترنت، بعدها يعمل التطبيق بدونه.</div>}
        {DEMO_ONLY ? <div class="stack">
          <h2>نسخة معاينة</h2>
          <div class="alert info"><Icon n="shield" />هذه نسخة للتجربة فقط: تعمل على جهازك ببيانات تجريبية ولا تتصل بأي خادم. النسخة الحقيقية المتصلة بقاعدة البيانات تُنشر على رابطك الخاص.</div>
          <button class="btn pri block" onClick={async () => { await enterDemo(seedDemo); }}>ابدأ التجربة</button>
        </div> : mode === 'login' ? <form class="stack" onSubmit={doLogin}>
          <h2>تسجيل الدخول</h2>
          <Field label="رمز المساحة"><input dir="ltr" autocapitalize="none" value={v.space_code} onInput={set('space_code')} placeholder="my-space" required /></Field>
          <Field label="اسم المستخدم"><input dir="ltr" autocapitalize="none" autocomplete="username" value={v.username} onInput={set('username')} required /></Field>
          <Field label="كلمة المرور"><input type="password" dir="ltr" autocomplete="current-password" value={v.password} onInput={set('password')} required /></Field>
          <button class="btn pri block" disabled={busy || offline}>{busy ? 'جارٍ الدخول…' : 'دخول'}</button>
          <div class="row between"><button type="button" class="btn ghost sm" onClick={() => setMode('register')}>إنشاء مساحة جديدة</button>
            <button type="button" class="btn ghost sm" onClick={async () => { await enterDemo(seedDemo); }}>تجربة بدون حساب</button></div>
        </form> : <form class="stack" onSubmit={doRegister}>
          <h2>مساحة جديدة</h2>
          {reg?.mode === 'closed' ? <>
            <div class="alert bad"><Icon n="lock" />التسجيل مغلق حاليًا. تواصل مع إدارة المنصة لتجهيز مساحة لك.</div>
            {reg.contact?.phone && <a class="btn block" href={waLink(reg.contact.phone, 'مرحبًا، أرغب بفتح مساحة على نظام مقعد')} target="_blank" rel="noopener"><Icon n="msg" />تواصل عبر واتساب</a>}
            <button type="button" class="btn ghost sm" onClick={() => setMode('login')}>لدي حساب — تسجيل الدخول</button>
          </> : <>
          {reg?.trial_days > 0 && <div class="alert info"><Icon n="cal" />تجربة مجانية لمدة {dn(Number(reg.trial_days))} بكل المزايا.</div>}
          {reg?.mode === 'approval' && <div class="alert"><Icon n="shield" />تُراجع الإدارة المساحات الجديدة قبل تفعيلها، وسيصلك التفعيل بعد التسجيل.</div>}
          <Field label="اسم المساحة"><input value={v.space_name} onInput={set('space_name')} placeholder="مثال: مساحة النور للدراسة" required /></Field>
          <Field label="رمز المساحة (بالإنجليزية)" hint="يستخدمه موظفوك عند الدخول، مثل: nour-space"><input dir="ltr" autocapitalize="none" value={v.space_code} onInput={set('space_code')} pattern="[a-zA-Z0-9][a-zA-Z0-9\-]{2,29}" required /></Field>
          <Field label="اسم الفرع الأول"><input value={v.branch_name} onInput={set('branch_name')} placeholder="الفرع الرئيسي" /></Field>
          <Field label="اسمك"><input value={v.owner_name} onInput={set('owner_name')} required /></Field>
          <Field label="رقم جوالك"><input inputMode="tel" value={v.phone} onInput={set('phone')} placeholder="059xxxxxxx" /></Field>
          <Field label="اسم المستخدم (بالإنجليزية)"><input dir="ltr" autocapitalize="none" value={v.username} onInput={set('username')} placeholder="owner" required /></Field>
          <Field label="كلمة المرور (8 أحرف على الأقل)"><input type="password" dir="ltr" value={v.password} onInput={set('password')} minLength={8} required /></Field>
          {reg?.mode === 'code' && <Field label="رمز التسجيل" hint="تحصل عليه من إدارة المنصة"><input dir="ltr" autocapitalize="none" value={v.reg_key || ''} onInput={set('reg_key')} required /></Field>}
          <label class="check"><input type="checkbox" checked={v.seed} onChange={set('seed')} />أضف أسعارًا ومنتجات مبدئية أعدّلها لاحقًا</label>
          <button class="btn pri block" disabled={busy || offline}>{busy ? 'جارٍ الإنشاء…' : 'إنشاء المساحة'}</button>
          <button type="button" class="btn ghost sm" onClick={() => setMode('login')}>لدي حساب — تسجيل الدخول</button>
          </>}
        </form>}
      </div>
    </div>
  );
}
