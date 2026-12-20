// منطق الأعمال: التسعير، الفواتير، الأرصدة، الاشتراكات، المخزون، التقارير المحلية
import { S, all, live, get, where, settings } from './store';
import { r2, roundTo, sum, inWindow, parseYmd, startOfDay, addDays, daysBetween, ymd, money } from './util';

// ---------- الجلسات ----------
export function elapsedMs(s, now = Date.now()) {
  const start = Date.parse(s.started_at);
  const end = s.ended_at ? Date.parse(s.ended_at) : now;
  let paused = 0;
  for (const p of s.pauses || []) {
    const from = Date.parse(p.from);
    const to = p.to ? Date.parse(p.to) : end;
    paused += Math.max(0, Math.min(to, end) - from);
  }
  return Math.max(0, end - start - paused);
}

export function pricePlan(plan, minutes) {
  if (!plan) return { billed: Math.ceil(minutes), amount: 0 };
  const grace = Number(plan.grace_minutes) || 0;
  const step = Number(plan.rounding_minutes) || 15;
  const net = Math.max(0, minutes - grace);
  const billed = net <= 0 ? 0 : Math.ceil(net / step) * step;
  if (billed === 0) return { billed: 0, amount: 0 };
  const hours = billed / 60;
  const hr = Number(plan.hourly_rate) || 0;
  let amount = plan.first_hour_rate != null && plan.first_hour_rate !== ''
    ? Number(plan.first_hour_rate) + Math.max(0, hours - 1) * hr
    : hours * hr;
  amount = Math.max(amount, Number(plan.min_charge) || 0);
  if (plan.daily_cap) amount = Math.min(amount, Number(plan.daily_cap));
  return { billed, amount: roundTo(amount, settings().round_to || 0.5) };
}

export function defaultPlan() {
  const ps = live('rate_plans').sort((a, b) => (a.sort || 0) - (b.sort || 0));
  return ps.find(p => p.is_default) || ps[0];
}

// عرض سعر الجلسة الآن (مع مراعاة الاشتراك)
export function sessionQuote(s, now = Date.now()) {
  const minutes = elapsedMs(s, now) / 60000;
  const plan = get('rate_plans', s.rate_plan_id) || defaultPlan();
  const m = s.membership_id && get('memberships', s.membership_id);
  if (m) {
    const st = membershipStatus(m, s.id);
    if (m.kind === 'hours') {
      const grace = Number(plan?.grace_minutes) || 0;
      const used = Math.max(0, minutes - grace);
      const covered = Math.min(used, st.remainingMin);
      const over = pricePlan(plan, used - covered + grace);
      return { minutes, billed: Math.ceil(used), amount: over.amount, coveredMin: Math.ceil(covered), plan, membership: m,
        label: over.amount > 0 ? `من الباقة + ${Math.ceil(used - covered)} د زيادة` : 'من باقة الساعات' };
    }
    return { minutes, billed: Math.ceil(minutes), amount: 0, plan, membership: m, label: m.kind === 'visits' ? 'زيارة من الباقة' : 'ضمن الاشتراك' };
  }
  const p = pricePlan(plan, minutes);
  return { minutes, billed: p.billed, amount: p.amount, plan, label: plan?.name || '' };
}

export const openSessions = (branchId) =>
  where('sessions', s => (s.status === 'active' || s.status === 'paused') && (!branchId || s.branch_id === branchId));

export const customerOpenSession = (cid) =>
  cid && all('sessions').find(s => s.customer_id === cid && (s.status === 'active' || s.status === 'paused'));

// ---------- الاشتراكات ----------
export function membershipStatus(m, excludeSessionId) {
  const today = startOfDay();
  const ends = parseYmd(m.ends_on);
  const starts = parseYmd(m.starts_on);
  const sess = where('sessions', s => s.membership_id === m.id && s.status === 'closed' && s.id !== excludeSessionId);
  const usedMin = sum(sess, s => s.billed_minutes);
  const usedVisits = sess.length;
  const remainingDays = daysBetween(today, ends);
  const remainingMin = m.kind === 'hours' ? Math.max(0, (Number(m.hours_quota) || 0) * 60 - usedMin) : Infinity;
  const remainingVisits = m.kind === 'visits' ? Math.max(0, (Number(m.visits_quota) || 0) - usedVisits) : Infinity;
  const inDates = today >= startOfDay(starts) && today <= ends;
  const valid = m.status === 'active' && inDates &&
    (m.kind !== 'hours' || remainingMin > 0) && (m.kind !== 'visits' || remainingVisits > 0);
  const label = m.kind === 'hours' ? `متبقي ${Math.floor(remainingMin / 60)} س ${Math.round(remainingMin % 60)} د`
    : m.kind === 'visits' ? `متبقي ${remainingVisits} زيارة` : `متبقي ${Math.max(0, remainingDays)} يوم`;
  return { valid, inDates, usedMin, usedVisits, remainingDays, remainingMin, remainingVisits, label };
}

export function usableMemberships(cid, at = new Date()) {
  return where('memberships', m => m.customer_id === cid && m.status === 'active')
    .filter(m => membershipStatus(m).valid && inWindow(at, m.window_start, m.window_end));
}
export const customerMemberships = (cid) =>
  where('memberships', m => m.customer_id === cid && m.status === 'active')
    .map(m => ({ m, st: membershipStatus(m) }))
    .sort((a, b) => b.m.ends_on.localeCompare(a.m.ends_on));

// ---------- الفواتير ----------
export const invLines = (invId) => where('invoice_lines', l => l.invoice_id === invId && !l.deleted)
  .sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''));
export const invPayments = (invId) => where('payments', p => p.invoice_id === invId && !p.voided);

export function totalsOf(lines, pays) {
  const subtotal = r2(sum(lines.filter(l => l.kind !== 'discount'), l => l.amount));
  const discount = r2(-sum(lines.filter(l => l.kind === 'discount'), l => l.amount));
  const total = r2(subtotal - discount);
  const paid = r2(sum(pays.filter(p => p.kind === 'payment' || p.kind === 'refund'),
    p => (p.kind === 'refund' ? -p.amount : p.amount)));
  return { lines, subtotal, discount, total, paid, balance: r2(total - paid) };
}
export const invoiceTotals = (invId) => totalsOf(invLines(invId), invPayments(invId));

// فهرس سريع لحساب إجماليات فواتير كثيرة دفعة واحدة (بدل المرور على كل البنود لكل فاتورة)
export function invoiceIndex() {
  const L = new Map(), P = new Map();
  for (const l of all('invoice_lines')) if (!l.deleted) (L.get(l.invoice_id) || L.set(l.invoice_id, []).get(l.invoice_id)).push(l);
  for (const p of all('payments')) if (!p.voided && p.invoice_id) (P.get(p.invoice_id) || P.set(p.invoice_id, []).get(p.invoice_id)).push(p);
  for (const a of L.values()) a.sort((x, y) => (x.created_at || '').localeCompare(y.created_at || ''));
  return { totals: (id) => totalsOf(L.get(id) || [], P.get(id) || []), pays: (id) => P.get(id) || [] };
}
export function invoiceState(inv, t) {
  if (inv.status === 'void') return ['void', 'ملغاة', ''];
  if (inv.status === 'open') return ['open', 'مفتوحة', 'warn'];
  if (t.balance > 0.001) return ['debt', `دين ${money(t.balance)}`, 'bad'];
  return ['paid', 'مدفوعة', 'ok'];
}

export function customerDebt(cid) {
  if (!cid) return 0;
  return r2(sum(where('invoices', i => i.customer_id === cid && i.status === 'closed'),
    i => Math.max(0, invoiceTotals(i.id).balance)));
}
export function debtInvoices(cid) {
  return where('invoices', i => i.customer_id === cid && i.status === 'closed')
    .map(i => ({ inv: i, t: invoiceTotals(i.id) }))
    .filter(x => x.t.balance > 0.001)
    .sort((a, b) => (a.inv.closed_at || '').localeCompare(b.inv.closed_at || ''));
}
export function customerWallet(cid) {
  if (!cid) return 0;
  return r2(sum(where('payments', p => p.customer_id === cid && !p.voided), p =>
    p.kind === 'topup' ? p.amount : p.kind === 'withdraw' ? -p.amount : (p.method === 'wallet' && p.kind === 'payment') ? -p.amount : 0));
}
export const customerOpenInvoice = (cid, branchId) =>
  cid && all('invoices').find(i => i.customer_id === cid && i.status === 'open' && (!branchId || i.branch_id === branchId));

export function customerVisits(cid) {
  return where('sessions', s => s.customer_id === cid && s.status === 'closed');
}

// ---------- الخصومات ----------
export function autoDiscounts(customer, startedAt) {
  const out = [];
  const today = ymd();
  for (const d of live('discounts')) {
    if (!d.auto) continue;
    if (d.valid_from && today < d.valid_from) continue;
    if (d.valid_to && today > d.valid_to) continue;
    if (d.auto === 'first_visit') {
      if (customer && customerVisits(customer.id).length === 0) out.push(d);
    } else if (d.auto === 'birthday') {
      if (customer?.birthday) {
        const b = parseYmd(customer.birthday); const n = new Date();
        const thisYear = new Date(n.getFullYear(), b.getMonth(), b.getDate());
        if (Math.abs(daysBetween(n, thisYear)) <= 3) out.push(d);
      }
    } else if (d.auto === 'time_window') {
      if (inWindow(startedAt || new Date(), d.window_start, d.window_end)) out.push(d);
    }
  }
  return out;
}
export function findCode(code) {
  const c = String(code || '').trim().toLowerCase();
  if (!c) return null;
  const today = ymd();
  return live('discounts').find(d => d.code && d.code.toLowerCase() === c &&
    (!d.valid_from || today >= d.valid_from) && (!d.valid_to || today <= d.valid_to));
}
export function discountValue(d, lines) {
  const base = sum(lines.filter(l => l.kind !== 'discount' && (
    d.scope === 'all' || (d.scope === 'sessions' && l.kind === 'session') ||
    (d.scope === 'cafeteria' && (l.kind === 'product' || l.kind === 'service')))), l => l.amount);
  const v = d.type === 'percent' ? base * (Number(d.value) || 0) / 100 : Math.min(base, Number(d.value) || 0);
  return roundTo(v, settings().round_to || 0.5);
}

// ---------- المخزون ----------
export function stockQty(productId, branchId) {
  const p = get('products', productId);
  if (!p || !p.track_stock) return null;
  const row = all('stock').find(s => s.product_id === productId && s.branch_id === branchId);
  let q = Number(row?.qty) || 0;
  const latest = new Map();
  for (const o of S.outbox) if (o.table === 'invoice_lines' || o.table === 'stock_moves') latest.set(o.table + o.row.id, o);
  for (const o of latest.values()) {
    if (o.row.rv || o.row.deleted || o.row.product_id !== productId) continue; // سجلات وصلت للخادم مسبقًا محسوبة في رصيده
    if (o.table === 'invoice_lines') {
      const inv = get('invoices', o.row.invoice_id);
      if (inv && inv.branch_id === branchId && inv.status !== 'void') q -= Number(o.row.qty) || 0;
    } else if (o.row.branch_id === branchId) q += Number(o.row.qty) || 0;
  }
  if (S.meta.demo) {
    q = sum(where('stock_moves', m => m.product_id === productId && m.branch_id === branchId), m => m.qty)
      - sum(where('invoice_lines', l => l.product_id === productId && !l.deleted && get('invoices', l.invoice_id)?.branch_id === branchId
        && get('invoices', l.invoice_id)?.status !== 'void'), l => l.qty);
  }
  return r2(q);
}

export function lowStock(branchId) {
  return live('products').filter(p => p.track_stock).map(p => ({ p, q: stockQty(p.id, branchId) }))
    .filter(x => x.q != null && x.q <= (Number(x.p.low_stock) || 0));
}

// ---------- الوردية ----------
export const openShift = (branchId, staffId) =>
  all('shifts').find(s => s.status === 'open' && s.branch_id === branchId && (!staffId || s.staff_id === staffId));

export function shiftSummary(sh) {
  const pays = where('payments', p => p.shift_id === sh.id && !p.voided);
  const sign = p => (p.kind === 'refund' || p.kind === 'withdraw' ? -1 : 1) * p.amount;
  const byMethod = {};
  for (const p of pays) { if (p.method === 'wallet') continue; byMethod[p.method] = r2((byMethod[p.method] || 0) + sign(p)); }
  const cashExp = sum(where('expenses', e => e.shift_id === sh.id && !e.deleted && e.method === 'cash'), e => e.amount);
  const expected = r2((Number(sh.opening_cash) || 0) + (byMethod.cash || 0) - cashExp);
  return { byMethod, cashExpenses: r2(cashExp), expected, count: pays.length };
}

// ---------- تقرير محلي (وضع التجربة أو بدون اتصال) ----------
export function localReport(from, to, branchId) {
  const inR = (d) => d && new Date(d) >= from && new Date(d) < to;
  const br = (r) => !branchId || r.branch_id === branchId;
  const inv = where('invoices', i => i.status === 'closed' && inR(i.closed_at) && br(i));
  const tot = new Map(inv.map(i => [i.id, invoiceTotals(i.id)]));
  const lines = inv.flatMap(i => tot.get(i.id).lines);
  const pay = where('payments', p => !p.voided && inR(p.created_at) && br(p));
  const net = p => (p.kind === 'refund' || p.kind === 'withdraw' ? -p.amount : p.amount);
  const ex = where('expenses', e => !e.deleted && inR(e.spent_at) && br(e));
  const ses = where('sessions', s => s.status === 'closed' && inR(s.ended_at) && br(s));
  const group = (arr, k, v) => arr.reduce((o, x) => { const key = typeof k === 'function' ? k(x) : x[k]; o[key] = r2((o[key] || 0) + v(x)); return o; }, {});
  const daily = Object.entries(group(inv, i => ymd(i.closed_at), i => tot.get(i.id).total)).sort()
    .map(([day, revenue]) => ({ day, revenue, count: inv.filter(i => ymd(i.closed_at) === day).length }));
  const prod = {};
  for (const l of lines.filter(l => l.kind === 'product' || l.kind === 'service')) {
    prod[l.description] = prod[l.description] || { name: l.description, qty: 0, amount: 0 };
    prod[l.description].qty += Number(l.qty); prod[l.description].amount = r2(prod[l.description].amount + l.amount);
  }
  const staffMap = {};
  for (const p of pay.filter(p => p.method !== 'wallet')) {
    const n = get('staff', p.created_by)?.full_name || '—';
    staffMap[n] = staffMap[n] || { name: n, collected: 0, n: 0 };
    staffMap[n].collected = r2(staffMap[n].collected + net(p)); staffMap[n].n++;
  }
  const debts = where('invoices', i => i.status === 'closed' && br(i)).map(i => ({ i, b: invoiceTotals(i.id).balance })).filter(x => x.b > 0.001);
  const hours = Object.entries(group(ses, s => new Date(s.started_at).getHours(), () => 1)).map(([hour, count]) => ({ hour: +hour, count }));
  return {
    revenue: r2(sum(inv, i => tot.get(i.id).total)),
    discounts: r2(sum(inv, i => tot.get(i.id).discount)),
    invoices: inv.length,
    unpaid: r2(sum(inv, i => Math.max(0, tot.get(i.id).balance))),
    by_kind: group(lines, 'kind', l => l.amount),
    by_method: group(pay.filter(p => p.method !== 'wallet'), 'method', net),
    collected: r2(sum(pay.filter(p => p.method !== 'wallet'), net)),
    wallet_used: r2(sum(pay.filter(p => p.method === 'wallet' && p.kind === 'payment'), p => p.amount)),
    topups: r2(sum(pay.filter(p => p.kind === 'topup'), p => p.amount)),
    expenses: r2(sum(ex, e => e.amount)),
    expenses_by_cat: group(ex, 'category', e => e.amount),
    cogs: r2(sum(lines.filter(l => l.product_id), l => l.qty * (Number(get('products', l.product_id)?.cost) || 0))),
    sessions: ses.length,
    minutes: sum(ses, s => s.billed_minutes),
    visitors: new Set(ses.map(s => s.customer_id || s.guest_name)).size,
    new_customers: where('customers', c => !c.deleted && inR(c.created_at)).length,
    daily, hours,
    top_products: Object.values(prod).sort((a, b) => b.amount - a.amount).slice(0, 10),
    branches: live('branches').map(b => ({ id: b.id, name: b.name, revenue: r2(sum(inv.filter(i => i.branch_id === b.id), i => tot.get(i.id).total)), invoices: inv.filter(i => i.branch_id === b.id).length })),
    staff: Object.values(staffMap),
    debt_total: r2(sum(debts, x => x.b)),
    debtors: new Set(debts.map(x => x.i.customer_id)).size,
    local: true,
  };
}

export const rangeOf = (key) => {
  const t = startOfDay();
  switch (key) {
    case 'today': return [t, addDays(t, 1)];
    case 'yesterday': return [addDays(t, -1), t];
    case 'week': return [addDays(t, -6), addDays(t, 1)];
    case 'month': return [new Date(t.getFullYear(), t.getMonth(), 1), addDays(t, 1)];
    case 'lastmonth': return [new Date(t.getFullYear(), t.getMonth() - 1, 1), new Date(t.getFullYear(), t.getMonth(), 1)];
    case '30': return [addDays(t, -29), addDays(t, 1)];
    default: return [t, addDays(t, 1)];
  }
};

export const METHOD_LABEL = { cash: 'كاش', bank: 'تطبيق بنكي', ewallet: 'محفظة إلكترونية', wallet: 'رصيد العميل' };
export const KIND_LABEL = { session: 'الجلسات', product: 'الكافيتريا', service: 'الخدمات', room: 'القاعات', locker: 'اللوكرز', membership: 'الاشتراكات', discount: 'الخصومات', other: 'أخرى' };
