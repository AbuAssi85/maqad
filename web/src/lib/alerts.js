// نظام التنبيهات: يحسب التنبيهات من بيانات الجهاز، ويعرضها في الجرس، ويرسلها كإشعارات على الجهاز
import { S, live, get, can, modOn, currentBranch, settings, setMeta, notify, me, pa } from './store';
import { ymd, startOfDay, parseYmd, daysBetween, money, fmtTime, fmtDate, weekday, r2 } from './util';
import { lowStock, openShift, membershipStatus, elapsedMs, invoiceIndex } from './logic';

export const KINDS = {
  sub: ['اشتراك المساحة في المنصة', 'shield'],
  sync: ['مشاكل المزامنة', 'sync'],
  shift: ['فتح الوردية', 'cash'],
  session: ['الجلسات الطويلة', 'clock'],
  booking: ['حجوزات القاعات', 'door'],
  membership: ['اشتراكات العملاء التي تنتهي', 'card'],
  locker: ['اللوكرز التي تنتهي', 'lock'],
  stock: ['المخزون المنخفض', 'box'],
  debt: ['ديون العملاء', 'coins'],
  platform: ['إدارة المنصة', 'shield'],
};
const LEVEL = { bad: 0, warn: 1, info: 2 };

const hoursTxt = (n) => n === 1 ? 'ساعة' : n === 2 ? 'ساعتين' : n <= 10 ? `${n} ساعات` : `${n} ساعة`;
const debtorsTxt = (n) => n === 1 ? 'عميل عليه دين' : n === 2 ? 'عميلان عليهما ديون' : n <= 10 ? `${n} عملاء عليهم ديون` : `${n} عميلًا عليهم ديون`;
export const prefs = () => ({ device: false, long_hours: 8, off: {}, ...(S.meta.notif_prefs || {}) });
export const setPrefs = (p) => setMeta('notif_prefs', { ...prefs(), ...p });

// ---------- عبارات وقوالب ----------
export function whenText(d, ends) {
  if (d < 0) return `انتهى بتاريخ ${fmtDate(parseYmd(ends))}`;
  if (d === 0) return 'ينتهي اليوم';
  if (d === 1) return 'ينتهي غدًا';
  return `ينتهي يوم ${weekday(parseYmd(ends))} ${fmtDate(parseYmd(ends))}`;
}
export const DEFAULT_TPL = {
  tpl_membership: 'مرحبًا {الاسم}، نذكّرك بأن اشتراكك «{الاشتراك}» في {المساحة} {الموعد}. يسعدنا تجديده لك.',
  tpl_locker: 'مرحبًا {الاسم}، نذكّرك بأن استئجار اللوكر رقم {اللوكر} في {المساحة} {الموعد}. للتجديد تواصل معنا.',
  tpl_debt: 'مرحبًا {الاسم}، نذكّرك بوجود مبلغ {المبلغ} مستحق لدى {المساحة}. شكرًا لك.',
};
export const tpl = (k) => (settings()[k] || '').trim() || DEFAULT_TPL[k];
export const fill = (t, vars) => t.replace(/\{([^}]+)\}/g, (m, k) => (vars[k] ?? m));
export const spaceName = () => get('spaces', S.meta.space_id)?.name || 'المساحة';

// ---------- القوائم المشتركة بين التنبيهات وصفحة التذكير ----------
export function membershipsDue(ahead = 3, back = 7) {
  const today = startOfDay();
  const act = live('memberships').filter(m => m.status === 'active');
  return act.map(m => ({ m, d: daysBetween(today, parseYmd(m.ends_on)), c: get('customers', m.customer_id) }))
    .filter(x => x.c && !x.c.deleted && x.d <= ahead && x.d >= -back)
    // جُدّد: للعميل اشتراك آخر فعّال ينتهي بعده
    .filter(x => !act.some(o => o.id !== x.m.id && o.customer_id === x.m.customer_id && o.ends_on > x.m.ends_on))
    .sort((a, b) => a.d - b.d);
}
export function lockersDue(ahead = 3, branchId = null) {
  const today = startOfDay();
  return live('locker_rentals').filter(r => r.status === 'active' && (!branchId || r.branch_id === branchId))
    .map(r => ({ r, d: daysBetween(today, parseYmd(r.ends_on)), c: get('customers', r.customer_id), l: get('lockers', r.locker_id) }))
    .filter(x => x.c && x.d <= ahead)
    .sort((a, b) => a.d - b.d);
}
export function debtors() {
  const idx = invoiceIndex(); const m = new Map();
  for (const i of live('invoices')) {
    if (i.status !== 'closed' || !i.customer_id) continue;
    const b = idx.totals(i.id).balance;
    if (b > 0.001) m.set(i.customer_id, r2((m.get(i.customer_id) || 0) + b));
  }
  return [...m].map(([cid, amount]) => ({ c: get('customers', cid), amount })).filter(x => x.c && !x.c.deleted).sort((a, b) => b.amount - a.amount);
}

// ---------- حساب التنبيهات ----------
let memo = { key: '', list: [] };
export function computeAlerts() {
  if (!S.meta.space_id) return [];
  const minute = Math.floor(Date.now() / 60000);
  const key = `${S.ver}:${minute}:${currentBranch()?.id}`;
  if (memo.key === key) return memo.list;
  const p = prefs(); const out = [];
  const add = (a) => { if (!p.off[a.kind]) out.push(a); };
  const today = ymd(); const b = currentBranch(); const now = Date.now();
  const { staff } = me();

  // اشتراك المساحة في المنصة (للمالك ومن يدير الإعدادات)
  const st = S.meta.space_status;
  if (st && !S.meta.demo && (staff?.is_owner || can('settings.manage'))) {
    if (st.block) add({ id: `sub:${st.state}:${st.ends_on}`, kind: 'sub', level: 'bad', title: st.block, body: 'العمليات الجديدة تبقى على الجهاز حتى تُحل.', route: 'sync' });
    else if (st.state === 'grace') add({ id: `sub:grace:${st.ends_on}`, kind: 'sub', level: 'warn', title: 'انتهى اشتراك المساحة في المنصة', body: 'جدّد الاشتراك قبل انتهاء أيام السماح.', route: 'sync' });
    else if ((st.state === 'trial' || st.state === 'active') && st.days_left <= 7) add({ id: `sub:soon:${st.ends_on}:${st.days_left <= 1 ? 1 : 7}`, kind: 'sub', level: st.days_left <= 1 ? 'warn' : 'info', title: st.state === 'trial' ? 'الفترة التجريبية تنتهي قريبًا' : 'اشتراك المساحة ينتهي قريبًا', body: whenText(st.days_left, st.ends_on), route: 'sync' });
  }
  // المزامنة
  const errs = S.outbox.filter(o => o.error).length;
  if (errs) add({ id: `sync:err:${errs}`, kind: 'sync', level: 'bad', title: `${errs} عملية رفضها الخادم`, body: 'راجعها من صفحة المزامنة.', route: 'sync' });
  else if (S.outbox.length && S.outbox[0]?.at && now - new Date(S.outbox[0].at) > 30 * 60000) add({ id: `sync:old:${S.outbox[0].op_id}`, kind: 'sync', level: 'warn', title: `${S.outbox.length} عملية لم تُرسل منذ أكثر من نصف ساعة`, body: 'تحقق من الاتصال بالإنترنت.', route: 'sync' });
  // الوردية
  if (modOn('shifts') && can('shifts.manage') && b && !openShift(b.id) && !S.meta.demo)
    add({ id: `shift:${today}:${b.id}`, kind: 'shift', level: 'info', title: 'لا توجد وردية مفتوحة', body: 'افتح الوردية لتسجيل الكاش في الصندوق.', route: 'shift' });
  // الجلسات الطويلة
  if (modOn('sessions') && can('sessions.manage') && b) {
    const lim = Math.max(1, Number(p.long_hours) || 8) * 3600000;
    for (const s of live('sessions').filter(x => x.status === 'active' && x.branch_id === b.id)) {
      if (elapsedMs(s, now) < lim) continue;
      const who = get('customers', s.customer_id)?.name || s.guest_name || 'زبون';
      add({ id: `session:${s.id}`, kind: 'session', level: 'warn', title: `جلسة ${who} تجاوزت ${hoursTxt(Number(p.long_hours) || 8)}`, body: `بدأت ${fmtTime(s.started_at)}${s.seat ? ` · مقعد ${s.seat}` : ''} — هل نسي إنهاءها؟`, route: 'home' });
    }
  }
  // حجوزات القاعات
  if (modOn('rooms') && can('rooms.manage') && b) {
    for (const x of live('room_bookings').filter(x => x.branch_id === b.id)) {
      const st0 = new Date(x.starts_at).getTime(), en = new Date(x.ends_at).getTime();
      const room = get('rooms', x.room_id)?.name || 'قاعة'; const who = get('customers', x.customer_id)?.name || x.title || '';
      if (x.status === 'booked' && st0 - now <= 30 * 60000 && st0 - now > -30 * 60000)
        add({ id: `booking:soon:${x.id}`, kind: 'booking', level: 'info', title: `حجز ${room} ${st0 > now ? 'يبدأ' : 'بدأ'} ${fmtTime(x.starts_at)}`, body: who, route: 'rooms' });
      if (x.status === 'in_use' && now > en)
        add({ id: `booking:over:${x.id}`, kind: 'booking', level: 'warn', title: `انتهى وقت حجز ${room}`, body: `${who}${who ? ' · ' : ''}كان حتى ${fmtTime(x.ends_at)}، أنهِ الحجز واحسبه.`, route: 'rooms' });
    }
  }
  // اشتراكات العملاء
  if (modOn('memberships') && can('memberships.sell')) {
    for (const { m, d, c } of membershipsDue(2, 0))
      add({ id: `membership:${m.id}:${m.ends_on}:${d <= 0 ? 0 : d}`, kind: 'membership', level: d <= 0 ? 'warn' : 'info', title: `اشتراك ${c.name} ${whenText(d, m.ends_on)}`, body: m.name, route: 'reminders', tab: 'membership' });
    for (const m of live('memberships').filter(m => m.status === 'active' && (m.kind === 'hours' || m.kind === 'visits'))) {
      const s = membershipStatus(m); const c = get('customers', m.customer_id);
      if (!c || !s.inDates) continue;
      if ((m.kind === 'hours' && s.remainingMin <= 120) || (m.kind === 'visits' && s.remainingVisits <= 1))
        add({ id: `membership:quota:${m.id}:${m.kind === 'hours' ? Math.ceil(s.remainingMin / 60) : s.remainingVisits}`, kind: 'membership', level: 'info', title: `باقة ${c.name} أوشكت على النفاد`, body: `${m.name} · ${s.label}`, route: 'reminders', tab: 'membership' });
    }
  }
  // اللوكرز
  if (modOn('lockers') && can('lockers.manage') && b) {
    for (const { r, d, c, l } of lockersDue(2, b.id))
      add({ id: `locker:${r.id}:${r.ends_on}:${d <= 0 ? 0 : d}`, kind: 'locker', level: d < 0 ? 'warn' : 'info', title: `لوكر ${l?.code || ''} — ${c.name}`, body: whenText(d, r.ends_on), route: 'reminders', tab: 'locker' });
  }
  // المخزون
  if (modOn('cafeteria') && (can('inventory.manage') || can('cafeteria.sell')) && b) {
    for (const x of lowStock(b.id)) add({ id: `stock:${x.p.id}:${today}`, kind: 'stock', level: x.q <= 0 ? 'warn' : 'info', title: `${x.q <= 0 ? 'نفد' : 'مخزون منخفض'}: ${x.p.name}`, body: `المتبقي ${x.q}`, route: can('inventory.manage') ? 'config' : 'cafe' });
  }
  // الديون (ملخص يومي)
  if (can('payments.collect')) {
    const ds = debtors();
    if (ds.length) add({ id: `debt:${today}`, kind: 'debt', level: 'info', title: debtorsTxt(ds.length), body: `المجموع ${money(r2(ds.reduce((t, x) => t + x.amount, 0)))}`, route: 'reminders', tab: 'debt' });
  }
  // مدير المنصة
  if (S.meta.is_pa && !S.meta.demo) for (const a of platformAlerts()) add(a);

  out.sort((a, x) => LEVEL[a.level] - LEVEL[x.level]);
  memo = { key, list: out };
  return out;
}

function platformAlerts() {
  const list = S.meta.pa_spaces || [];
  const out = [];
  for (const s of list) {
    const st = s.status || {};
    if (!s.approved) out.push({ id: `platform:pending:${s.id}`, kind: 'platform', level: 'warn', title: `طلب تسجيل جديد: ${s.name}`, body: `${s.code} · ${s.owner || ''} — بانتظار موافقتك`, route: 'platform' });
    else if (!s.mine && Date.now() - new Date(s.created_at) < 3 * 86400000) out.push({ id: `platform:new:${s.id}`, kind: 'platform', level: 'info', title: `مساحة جديدة: ${s.name}`, body: `${s.code} · ${s.owner || ''}`, route: 'platform' });
    if (st.state === 'grace' || st.state === 'expired') out.push({ id: `platform:exp:${s.id}:${st.ends_on}:${st.state}`, kind: 'platform', level: 'warn', title: `اشتراك ${s.name} ${st.state === 'grace' ? 'في فترة السماح' : 'منتهٍ'}`, body: whenText(st.days_left, st.ends_on), route: 'platform' });
    else if ((st.state === 'trial' || st.state === 'active') && st.days_left <= 3) out.push({ id: `platform:soon:${s.id}:${st.ends_on}`, kind: 'platform', level: 'info', title: `اشتراك ${s.name} ${whenText(st.days_left, st.ends_on)}`, body: st.state === 'trial' ? 'فترة تجربة' : 'اشتراك مدفوع', route: 'platform' });
  }
  return out;
}

// ---------- المقروء ----------
export const unread = (list = computeAlerts()) => list.filter(a => !(S.meta.alerts_read || {})[a.id]);
export async function markRead(ids) {
  const r = { ...(S.meta.alerts_read || {}) }; const t = Date.now();
  for (const id of ids) r[id] = t;
  // تنظيف: نحتفظ بآخر 30 يومًا فقط
  for (const k of Object.keys(r)) if (t - r[k] > 30 * 86400000) delete r[k];
  await setMeta('alerts_read', r);
}

// ---------- إشعارات الجهاز ----------
export const deviceSupport = () => {
  if (typeof Notification === 'undefined') return /iphone|ipad|ipod/i.test(navigator.userAgent) ? 'ios' : 'none';
  return Notification.permission; // granted | denied | default
};
export async function enableDevice() {
  const s = deviceSupport();
  if (s === 'ios' || s === 'none') return s;
  const r = s === 'granted' ? 'granted' : await Notification.requestPermission();
  if (r === 'granted') {
    await setPrefs({ device: true });
    // لا نرسل التنبيهات الحالية دفعة واحدة؛ نعتبرها مُرسلة ونرسل إشعار تأكيد واحد
    const list = computeAlerts(); const n = { ...(S.meta.alerts_notified || {}) };
    for (const a of list) n[a.id] = Date.now();
    await setMeta('alerts_notified', n);
    await show('تم تفعيل إشعارات مقعد ✅', list.length ? `لديك ${list.length} تنبيهات حالية في الجرس` : 'ستصلك التنبيهات الجديدة هنا', '', 'maqad-welcome');
  }
  return r;
}
async function show(title, body, route, tag) {
  const opts = { body, tag: tag || title, icon: 'icon-192.png', badge: 'icon-192.png', lang: 'ar', dir: 'rtl', data: { route } };
  try {
    const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration();
    if (reg?.showNotification) return await reg.showNotification(title, opts);
  } catch { /* */ }
  try { const n = new Notification(title, opts); n.onclick = () => { window.focus(); if (route) location.hash = route; n.close(); }; } catch { /* */ }
}
export const testNotification = () => show('إشعار تجريبي من مقعد', 'الإشعارات تعمل على هذا الجهاز 👍', '', 'maqad-test');

async function tick() {
  if (!S.meta.space_id) return;
  await refreshPlatform();
  const list = computeAlerts();
  const un = unread(list).length;
  try { if (navigator.setAppBadge) un ? navigator.setAppBadge(un) : navigator.clearAppBadge(); } catch { /* */ }
  const p = prefs();
  if (!p.device || deviceSupport() !== 'granted') return;
  const sent = { ...(S.meta.alerts_notified || {}) };
  const fresh = list.filter(a => !sent[a.id] && !(S.meta.alerts_read || {})[a.id]);
  if (!fresh.length) return;
  const t = Date.now();
  if (fresh.length > 3) await show(`لديك ${fresh.length} تنبيهات جديدة`, fresh.slice(0, 3).map(a => a.title).join(' · '), '', 'maqad-many');
  else for (const a of fresh) await show(a.title, a.body, a.route, a.id);
  for (const a of fresh) sent[a.id] = t;
  for (const k of Object.keys(sent)) if (t - sent[k] > 30 * 86400000) delete sent[k];
  await setMeta('alerts_notified', sent);
}

let lastPA = 0;
async function refreshPlatform() {
  if (!S.meta.is_pa || S.meta.demo || !navigator.onLine || Date.now() - lastPA < 5 * 60000) return;
  lastPA = Date.now();
  try {
    const rows = await pa('mq_pa_spaces');
    await setMeta('pa_spaces', rows.map(r => ({ id: r.id, code: r.code, name: r.name, created_at: r.created_at, approved: r.approved, owner: r.owner?.full_name, status: r.status, mine: r.is_mine })));
  } catch { lastPA = Date.now() - 4 * 60000; }
}

let started = false;
export function startAlerts() {
  if (started) return; started = true;
  setTimeout(tick, 3000);
  setInterval(tick, 60000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') tick(); });
  // الضغط على الإشعار: عامل الخدمة يرسل الصفحة المطلوبة
  try { navigator.serviceWorker?.addEventListener('message', (e) => { if (e.data?.type === 'maqad-go') location.hash = e.data.route || 'home'; }); } catch { /* */ }
}
export const refreshNow = () => { lastPA = 0; return tick(); };
