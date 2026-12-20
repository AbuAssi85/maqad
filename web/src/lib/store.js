// المخزن المحلي + طابور المزامنة (يعمل بدون إنترنت ويزامن عند عودة الاتصال)
import Dexie from 'dexie';
import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_KEY } from '../config';
import { uuid } from './util';

export const TABLES = ['spaces', 'branches', 'roles', 'staff', 'customers', 'rate_plans', 'membership_plans',
  'memberships', 'rooms', 'lockers', 'locker_rentals', 'products', 'stock', 'discounts', 'shifts',
  'invoices', 'invoice_lines', 'payments', 'sessions', 'room_bookings', 'expenses', 'stock_moves'];

export const ALL_PERMS = ['sessions.manage', 'customers.manage', 'cafeteria.sell', 'inventory.manage', 'rooms.manage',
  'lockers.manage', 'memberships.sell', 'payments.collect', 'payments.refund', 'discounts.apply',
  'billing.void', 'billing.edit_closed', 'expenses.manage', 'shifts.manage', 'reports.view',
  'settings.manage', 'staff.manage'];

// مهلة لكل طلب: على الشبكات الضعيفة قد يعلق الطلب دقائق بدون رد
const timedFetch = (input, init = {}) => {
  const url = typeof input === 'string' ? input : input?.url || '';
  const ms = url.includes('/functions/v1/') ? 30000 : url.includes('/auth/v1/') ? 20000 : 25000;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  if (init.signal) {
    if (init.signal.aborted) ctrl.abort();
    else init.signal.addEventListener('abort', () => ctrl.abort(), { once: true });
  }
  return fetch(input, { ...init, signal: ctrl.signal }).finally(() => clearTimeout(timer));
};

let sbClient = null;
export const sb = () => {
  if (!sbClient) {
    sbClient = createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, storageKey: 'maqad-auth' },
      global: { fetch: timedFetch },
    });
  }
  return sbClient;
};

const idb = new Dexie('maqad');
idb.version(1).stores({
  ...Object.fromEntries(TABLES.map(t => [t, 'id'])),
  outbox: '++seq, op_id',
  meta: 'key',
});

export const S = {
  tables: Object.fromEntries(TABLES.map(t => [t, new Map()])),
  outbox: [],
  meta: {},
  ver: 0,
  sync: { state: 'idle', error: null },
  ready: false,
};

const subs = new Set();
export const subscribe = (fn) => { subs.add(fn); return () => subs.delete(fn); };
let pending = 0;
export const notify = () => {
  S.ver++;
  if (pending) return;
  pending = setTimeout(() => { pending = 0; subs.forEach(f => f(S.ver)); }, 0);
};

// ---------- قراءة ----------
export const all = (t) => Array.from(S.tables[t].values());
export const live = (t) => all(t).filter(r => !r.deleted);
export const get = (t, id) => (id ? S.tables[t].get(id) : undefined);
export const where = (t, fn) => all(t).filter(fn);

export async function loadLocal() {
  try {
    const metas = await idb.meta.toArray();
    metas.forEach(m => { S.meta[m.key] = m.value; });
    for (const t of TABLES) {
      const rows = await idb[t].toArray();
      const m = S.tables[t]; m.clear();
      rows.forEach(r => m.set(r.id, r));
    }
    S.outbox = await idb.outbox.orderBy('seq').toArray();
  } catch (e) {
    console.warn('local storage unavailable', e);
    S.meta.no_storage = true;
  }
  if (!S.meta.device_id) await setMeta('device_id', uuid());
  S.ready = true;
  notify();
}

export async function setMeta(key, value) {
  S.meta[key] = value;
  try { await idb.meta.put({ key, value }); } catch { /* تخزين غير متاح */ }
  notify();
}

// ---------- الهوية والصلاحيات ----------
export function me() {
  const staff = get('staff', S.meta.staff_id);
  const space = get('spaces', S.meta.space_id);
  const role = staff && get('roles', staff.role_id);
  const perms = staff?.is_owner ? ALL_PERMS : (role && !role.deleted ? role.permissions || [] : []);
  return { staff, space, role, perms: new Set(perms) };
}
export const can = (p) => me().perms.has(p);
export const canAny = (...ps) => { const s = me().perms; return ps.some(p => s.has(p)); };
export const modOn = (m) => {
  const sp = get('spaces', S.meta.space_id);
  return !sp || !sp.modules || sp.modules[m] !== false;
};
export const settings = () => get('spaces', S.meta.space_id)?.settings || {};

export function myBranches() {
  const st = get('staff', S.meta.staff_id);
  const bs = live('branches');
  if (st && !st.is_owner && st.branch_ids?.length) return bs.filter(b => st.branch_ids.includes(b.id));
  return bs;
}
export function currentBranch() {
  const bs = myBranches();
  return bs.find(b => b.id === S.meta.branch_id) || bs[0];
}

// ---------- كتابة ----------
const LOCAL_ONLY = new Set(['rv', 'updated_at']);
const strip = (row) => Object.fromEntries(Object.entries(row).filter(([k]) => !LOCAL_ONLY.has(k)));

export async function save(table, row) {
  const prev = S.tables[table].get(row.id);
  const now = new Date().toISOString();
  const base = prev || { created_at: now, created_by: S.meta.staff_id, space_id: S.meta.space_id };
  const merged = { ...base, ...row, updated_at: now };
  if (!merged.id) merged.id = uuid();
  if (table !== 'spaces') merged.space_id = S.meta.space_id;
  S.tables[table].set(merged.id, merged);
  try { await idb[table].put(merged); } catch { /* */ }
  if (!S.meta.demo) {
    const op = { op_id: uuid(), table, row: strip(merged), at: now };
    try { op.seq = await idb.outbox.add(op); } catch { op.seq = Date.now(); }
    S.outbox.push(op);
    scheduleSync();
  }
  notify();
  return merged;
}

export async function saveAll(items) {
  const out = [];
  for (const [t, r] of items) out.push(await save(t, r));
  return out;
}

// ---------- المزامنة ----------
let timer = null;
let running = false;
let runningSince = 0;
let failures = 0;
export const scheduleSync = (ms = 700) => { clearTimeout(timer); timer = setTimeout(() => syncNow(), ms); };

export async function syncNow({ full = false } = {}) {
  if (S.meta.demo || !S.meta.space_id) return;
  // حارس: مزامنة عالقة أكثر من دقيقة تُعتبر منتهية
  if (running && Date.now() - runningSince < 60000) { if (full) scheduleSync(3000); return; }
  if (!navigator.onLine) { S.sync = { state: 'offline', error: null }; notify(); return; }
  running = true; runningSince = Date.now();
  let ok = false;
  S.sync = { ...S.sync, state: 'syncing' }; notify();
  try {
    const { data: { session } } = await sb().auth.getSession();
    if (!session) { S.sync = { state: 'auth', error: 'انتهت الجلسة، سجّل الدخول من جديد' }; return; }
    const space = S.meta.space_id;
    const toSend = S.outbox.filter(o => !o.applied);
    for (let i = 0; i < toSend.length; i += 80) {
      const chunk = toSend.slice(i, i + 80);
      const { data, error } = await sb().rpc('mq_sync_push', {
        p_space: space, p_device: S.meta.device_id,
        p_ops: chunk.map(o => ({ op_id: o.op_id, table: o.table, row: o.row })),
      });
      if (error) throw error;
      const res = new Map((data || []).map(r => [r.op_id, r]));
      for (const o of chunk) {
        const r = res.get(o.op_id); if (!r) continue;
        if (r.ok) { o.applied = true; o.error = null; } else { o.error = r.error; o.tries = (o.tries || 0) + 1; }
        try { await idb.outbox.put(o); } catch { /* */ }
      }
    }
    const since = full ? 0 : Math.max(0, (S.meta.cursor || 0) - 200);
    const { data, error } = await sb().rpc('mq_sync_pull', { p_space: space, p_since: since });
    if (error) throw error;
    const blocked = new Set(S.outbox.filter(o => !o.applied).map(o => `${o.table}:${o.row.id}`));
    for (const [t, rows] of Object.entries(data.tables || {})) {
      const m = S.tables[t]; if (!m) continue;
      const puts = [];
      for (const r of rows) {
        if (blocked.has(`${t}:${r.id}`)) continue;
        m.set(r.id, r); puts.push(r);
      }
      if (puts.length) { try { await idb[t].bulkPut(puts); } catch { /* */ } }
    }
    const done = S.outbox.filter(o => o.applied);
    if (done.length) {
      try { await idb.outbox.bulkDelete(done.map(o => o.seq)); } catch { /* */ }
      S.outbox = S.outbox.filter(o => !o.applied);
    }
    // حُذفت البيانات التجريبية (من هذا الجهاز أو غيره): نزيلها من نسخة الجهاز أيضًا
    const smp = get('spaces', space)?.settings?.sample;
    if (smp?.purged_at && smp.purged_at !== S.meta.sample_purged) { await purgeSampleLocal(); await setMeta('sample_purged', smp.purged_at); }
    if (data.status) await setMeta('space_status', data.status);
    await setMeta('cursor', data.cursor || 0);
    await setMeta('last_sync', new Date().toISOString());
    const staff = get('staff', S.meta.staff_id);
    if (staff && staff.active === false) { S.sync = { state: 'auth', error: 'تم إيقاف حسابك' }; return; }
    S.sync = { state: S.outbox.some(o => o.error) ? 'errors' : 'ok', error: null };
    ok = true; failures = 0;
  } catch (e) {
    const raw = e?.message || String(e);
    const net = /abort|fetch|network|load failed|timeout/i.test(raw + (e?.name || ''));
    const msg = net ? 'الاتصال ضعيف أو منقطع — ستُعاد المحاولة تلقائيًا' : raw;
    S.sync = { state: e?.code === 'P0402' ? 'blocked' : !net && /jwt|auth|token|42501/i.test(raw + (e?.code || '')) ? 'auth' : (net ? 'offline' : 'error'), error: msg };
  } finally {
    running = false; notify();
    // إعادة محاولة سريعة بعد الفشل (5 ث ثم تتضاعف حتى دقيقة)، أو إرسال ما أُضيف أثناء المزامنة
    if (!ok && S.sync.state !== 'auth') { failures++; scheduleSync(Math.min(60000, 5000 * 2 ** (failures - 1))); }
    else if (ok && S.outbox.some(o => !o.applied && !o.error)) scheduleSync(300);
  }
}

export async function discardOp(seq) {
  try { await idb.outbox.delete(seq); } catch { /* */ }
  S.outbox = S.outbox.filter(o => o.seq !== seq);
  notify();
  await syncNow({ full: true });
}

export function startAutoSync() {
  window.addEventListener('online', () => syncNow());
  window.addEventListener('offline', () => { S.sync = { state: 'offline', error: null }; notify(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncNow(); });
  setInterval(() => syncNow(), 20000);
  syncNow();
  checkPA();
}

// ---------- الدخول والخروج ----------
export const emailOf = (username, code) => `${username.trim().toLowerCase()}@${code.trim().toLowerCase()}.maqad.app`;

async function clearLocal() {
  for (const t of TABLES) { S.tables[t].clear(); try { await idb[t].clear(); } catch { /* */ } }
  S.outbox = []; try { await idb.outbox.clear(); } catch { /* */ }
  const keep = S.meta.device_id;
  try { await idb.meta.clear(); } catch { /* */ }
  S.meta = {}; await setMeta('device_id', keep || uuid());
}

export async function login(code, username, password) {
  const { error } = await sb().auth.signInWithPassword({ email: emailOf(username, code), password });
  if (error) throw new Error(/invalid/i.test(error.message) ? 'رمز المساحة أو اسم المستخدم أو كلمة المرور غير صحيحة' : error.message);
  const { data, error: e2 } = await sb().rpc('mq_me');
  if (e2) throw new Error(e2.message);
  const mine = (data || []).find(x => x.space.code === code.trim().toLowerCase()) || (data || [])[0];
  if (!mine) { await sb().auth.signOut(); throw new Error('هذا الحساب غير مرتبط بأي مساحة'); }
  if (S.meta.space_id && (S.meta.space_id !== mine.space.id || S.meta.demo)) await clearLocal();
  if (S.meta.staff_id && S.meta.staff_id !== mine.staff.id && S.outbox.length) {
    throw new Error('على هذا الجهاز عمليات لم تُرسل لموظف آخر. اتصل بالإنترنت ودعه يزامن أولًا');
  }
  await setMeta('demo', false);
  await setMeta('space_id', mine.space.id);
  await setMeta('staff_id', mine.staff.id);
  await setMeta('username', mine.staff.username);
  await setMeta('space_code', mine.space.code);
  if (mine.status) await setMeta('space_status', mine.status);
  S.tables.spaces.set(mine.space.id, mine.space);
  S.tables.staff.set(mine.staff.id, mine.staff);
  await checkPA();
  await syncNow({ full: true });
  if (S.sync.state === 'error') throw new Error(S.sync.error);
}

export async function relogin(password) {
  const { error } = await sb().auth.signInWithPassword({ email: emailOf(S.meta.username, S.meta.space_code), password });
  if (error) throw new Error(/invalid/i.test(error.message) ? 'كلمة المرور غير صحيحة' : error.message);
  await syncNow();
}

export async function logout(force = false) {
  if (!force && S.outbox.length && !S.meta.demo) {
    throw new Error(`لديك ${S.outbox.length} عملية لم تُرسل بعد. اتصل بالإنترنت وانتظر المزامنة قبل الخروج`);
  }
  try { await sb().auth.signOut(); } catch { /* */ }
  await clearLocal();
  notify();
}

export async function callAdmin(body) {
  const { data, error } = await sb().functions.invoke('maqad-admin', { body });
  if (error) {
    let msg = error.message;
    try { const j = await error.context.json(); msg = j.error || msg; } catch { /* */ }
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

export async function registerSpace(form) {
  const res = await callAdmin({ action: 'register', ...form });
  await login(res.space_code, res.username, form.password);
  return res;
}

export async function serverReport(branchId, from, to) {
  const { data, error } = await sb().rpc('mq_report', {
    p_space: S.meta.space_id, p_branch: branchId || null, p_from: from.toISOString(), p_to: to.toISOString(),
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function serverAudit(limit = 200) {
  const { data, error } = await sb().rpc('mq_audit', { p_space: S.meta.space_id, p_limit: limit });
  if (error) throw new Error(error.message);
  return data || [];
}

// ---------- وضع التجربة (محلي بالكامل بدون خادم) ----------
export async function enterDemo(seedFn) {
  await clearLocal();
  const ids = seedFn((t, row) => { S.tables[t].set(row.id, row); });
  for (const t of TABLES) { try { await idb[t].bulkPut(all(t)); } catch { /* */ } }
  await setMeta('demo', true);
  await setMeta('space_id', ids.space);
  await setMeta('staff_id', ids.staff);
  await setMeta('branch_id', ids.branch);
  notify();
}


// ---------- إدارة المنصة ----------
export async function checkPA() {
  if (S.meta.demo || !S.meta.space_id || !navigator.onLine) return;
  try {
    const { data, error } = await sb().rpc('mq_pa_check');
    if (!error) { await setMeta('is_pa', !!data); notify(); }
  } catch { /* */ }
}

export async function pa(fn, args = {}) {
  const { data, error } = await sb().rpc(fn, args);
  if (error) {
    const raw = error.message || String(error);
    throw new Error(/fetch|network|load failed|abort|timeout/i.test(raw) ? 'تعذّر الاتصال — تحقق من الإنترنت' : raw);
  }
  return data;
}

export async function regInfo() {
  const { data, error } = await sb().rpc('mq_reg_info');
  if (error) throw new Error(error.message);
  return data || { mode: 'open' };
}


// ---------- البيانات التجريبية داخل المساحة ----------
export const isSample = (id) => typeof id === 'string' && id.startsWith('5a3b1e00');
export async function purgeSampleLocal() {
  const C = new Set(all('customers').filter(c => isSample(c.id)).map(c => c.id));
  const I = new Set(all('invoices').filter(i => isSample(i.id) || C.has(i.customer_id)).map(i => i.id));
  const linked = (r) => isSample(r.id) || C.has(r.customer_id) || I.has(r.invoice_id);
  const rules = {
    invoice_lines: (r) => isSample(r.id) || I.has(r.invoice_id), payments: linked, sessions: linked,
    room_bookings: linked, locker_rentals: linked, memberships: (r) => isSample(r.id) || C.has(r.customer_id),
    invoices: (r) => I.has(r.id), expenses: (r) => isSample(r.id), stock_moves: (r) => isSample(r.id), customers: (r) => C.has(r.id),
  };
  let n = 0;
  for (const [t, fn] of Object.entries(rules)) {
    const ids = all(t).filter(fn).map(r => r.id);
    if (!ids.length) continue;
    ids.forEach(id => S.tables[t].delete(id)); n += ids.length;
    try { await idb[t].bulkDelete(ids); } catch { /* */ }
  }
  const gone = (o) => { const r = o.row || {}; return isSample(r.id) || C.has(r.id) || I.has(r.id) || C.has(r.customer_id) || I.has(r.invoice_id); };
  const drop = S.outbox.filter(gone);
  if (drop.length) { try { await idb.outbox.bulkDelete(drop.map(o => o.seq)); } catch { /* */ } S.outbox = S.outbox.filter(o => !gone(o)); }
  notify();
  return n;
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function settleSync() {
  for (let i = 0; i < 120 && running && Date.now() - runningSince < 60000; i++) await sleep(250);
  await syncNow();
}
export async function sampleData(action) {
  if (!navigator.onLine) throw new Error('هذه العملية تحتاج اتصالًا بالإنترنت');
  await settleSync(); // نرسل العمليات المعلّقة أولًا
  const { data, error } = await sb().rpc('mq_sample_data', { p_space: S.meta.space_id, p_action: action, p_branch: currentBranch()?.id || null });
  if (error) {
    const raw = error.message || String(error);
    throw new Error(/fetch|network|load failed|abort|timeout/i.test(raw) ? 'تعذّر الاتصال — حاول مرة أخرى' : raw);
  }
  if (action === 'delete') { await purgeSampleLocal(); await setMeta('sample_purged', data.purged_at); }
  await settleSync();
  return data;
}
