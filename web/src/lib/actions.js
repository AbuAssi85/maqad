// العمليات اليومية: كل عملية تُحفظ محليًا فورًا وتُرسل للخادم عند توفر الاتصال
import { save, get, S, currentBranch } from './store';
import { uuid, shortNo, r2, ymd, addDays, parseYmd, fmtDur } from './util';
import { customerOpenInvoice, openShift, debtInvoices, sessionQuote, invoiceTotals, invPayments } from './logic';

export const branchId = () => currentBranch()?.id;
export const shiftId = () => {
  const b = branchId();
  return (openShift(b, S.meta.staff_id) || openShift(b))?.id || null;
};
const nowIso = () => new Date().toISOString();

export function newInvoice({ customer_id = null, guest_name = null, note = null } = {}) {
  return save('invoices', {
    id: uuid(), branch_id: branchId(), customer_id, guest_name: guest_name || null, number: shortNo(),
    status: 'open', opened_at: nowIso(), note,
  });
}
export async function tabFor(customer_id, guest_name) {
  return (customer_id && customerOpenInvoice(customer_id, branchId())) || newInvoice({ customer_id, guest_name });
}

export function addLine(invoiceId, line) {
  const qty = Number(line.qty ?? 1);
  return save('invoice_lines', {
    id: uuid(), invoice_id: invoiceId, qty, ref_id: null, product_id: null, deleted: false, ...line,
    amount: r2(line.amount ?? qty * Number(line.unit_price)),
  });
}

// ---------- الجلسات ----------
export async function startSession({ customer_id, guest_name, rate_plan_id, membership_id, seat }) {
  const inv = await tabFor(customer_id, guest_name);
  return save('sessions', {
    id: uuid(), branch_id: branchId(), customer_id: customer_id || null, guest_name: guest_name || null,
    rate_plan_id: rate_plan_id || null, membership_id: membership_id || null, invoice_id: inv.id, seat: seat || null,
    started_at: nowIso(), status: 'active', pauses: [],
  });
}
export const pauseSession = (s) => save('sessions', { ...s, status: 'paused', pauses: [...(s.pauses || []), { from: nowIso() }] });
export function resumeSession(s) {
  const p = [...(s.pauses || [])];
  const last = p[p.length - 1];
  if (last && !last.to) p[p.length - 1] = { ...last, to: nowIso() };
  return save('sessions', { ...s, status: 'active', pauses: p });
}
export async function voidSession(s) {
  await save('sessions', { ...s, status: 'void', ended_at: nowIso() });
  const inv = get('invoices', s.invoice_id);
  if (inv && inv.status === 'open' && invoiceTotals(inv.id).lines.length === 0) await save('invoices', { ...inv, status: 'void' });
}

// ---------- الكافيتريا ----------
export async function addProducts(invoiceId, cart) {
  for (const { p, qty } of cart) {
    await addLine(invoiceId, { kind: 'product', product_id: p.id, description: p.name, qty, unit_price: Number(p.price) });
  }
}

// ---------- إنهاء وحساب ----------
export async function checkout({ invoice, session, quote, discounts = [], payments = [], change = 0, changeToWallet = false }) {
  const now = nowIso();
  if (session) {
    const pauses = (session.pauses || []).map(p => (p.to ? p : { ...p, to: now }));
    await save('sessions', {
      ...session, status: 'closed', ended_at: now, pauses, billed_minutes: Math.round(quote.billed),
      amount: quote.amount, closed_by: S.meta.staff_id,
    });
    await addLine(invoice.id, {
      kind: 'session', ref_id: session.id, qty: 1, unit_price: quote.amount, amount: quote.amount,
      description: `جلسة ${fmtDur(quote.minutes)} — ${quote.label || ''}`.trim(),
    });
  }
  for (const d of discounts) {
    if (!(d.amount > 0)) continue;
    await addLine(invoice.id, { kind: 'discount', ref_id: d.ref_id || null, description: d.description, qty: 1, unit_price: -d.amount, amount: -d.amount });
  }
  const sh = shiftId();
  for (const p of payments) {
    if (!(p.amount > 0)) continue;
    await save('payments', {
      id: uuid(), branch_id: invoice.branch_id, invoice_id: invoice.id, customer_id: invoice.customer_id || null,
      kind: 'payment', method: p.method, provider: p.provider || null, reference: p.reference || null,
      amount: r2(p.amount), shift_id: sh, voided: false,
    });
  }
  if (changeToWallet && change > 0 && invoice.customer_id) {
    await save('payments', {
      id: uuid(), branch_id: invoice.branch_id, customer_id: invoice.customer_id, kind: 'topup', method: 'cash',
      amount: r2(change), note: 'الباقي أُضيف للرصيد (فكّة)', shift_id: sh, voided: false,
    });
  }
  await save('invoices', { ...get('invoices', invoice.id), status: 'closed', closed_at: now, closed_by: S.meta.staff_id });
}

export function previewSessionLine(session, now = Date.now()) {
  const q = sessionQuote(session, now);
  return { q, line: { id: 'preview', kind: 'session', description: `جلسة ${fmtDur(q.minutes)} — ${q.label || ''}`, qty: 1, amount: q.amount } };
}

// ---------- الديون والمحفظة ----------
export async function payDebt(customer_id, amount, method, provider, reference) {
  let left = r2(amount);
  const sh = shiftId();
  for (const { inv, t } of debtInvoices(customer_id)) {
    if (left <= 0) break;
    const a = r2(Math.min(left, t.balance));
    await save('payments', {
      id: uuid(), branch_id: branchId(), invoice_id: inv.id, customer_id, kind: 'payment', method,
      provider: provider || null, reference: reference || null, amount: a, shift_id: sh, note: 'سداد دين', voided: false,
    });
    left = r2(left - a);
  }
  if (left > 0 && method !== 'wallet') await topup(customer_id, left, method, provider, reference, 'زيادة عن الدين');
  return left;
}
// تحصيل المتبقي على فاتورة محددة (يعمل للعميل المسجّل والزبون العابر)
export async function collectInvoice(inv, amount, method, provider, reference) {
  const t = invoiceTotals(inv.id);
  const a = r2(Math.min(amount, t.balance));
  if (!(a > 0)) throw new Error('لا يوجد مبلغ متبقٍ على هذه الفاتورة');
  await save('payments', {
    id: uuid(), branch_id: inv.branch_id, invoice_id: inv.id, customer_id: inv.customer_id || null, kind: 'payment', method,
    provider: provider || null, reference: reference || null, amount: a, shift_id: shiftId(), note: `تحصيل متبقي فاتورة #${inv.number}`, voided: false,
  });
  return a;
}

// إلغاء فاتورة: يُرجَع ما دُفع منها (الرصيد يعود للمحفظة، والباقي استرداد بنفس الطريقة في الوردية الحالية)
export async function voidInvoice(inv, reason) {
  const refunded = [];
  for (const p of invPayments(inv.id).filter(x => x.kind === 'payment')) {
    if (p.method === 'wallet') await save('payments', { ...p, voided: true });
    else {
      await save('payments', {
        id: uuid(), branch_id: inv.branch_id, invoice_id: inv.id, customer_id: inv.customer_id || null, kind: 'refund', method: p.method,
        provider: p.provider || null, amount: p.amount, shift_id: shiftId(), note: `استرداد عند إلغاء الفاتورة #${inv.number}`, voided: false,
      });
    }
    refunded.push(p);
  }
  await save('invoices', { ...get('invoices', inv.id), status: 'void', note: [inv.note, reason && `سبب الإلغاء: ${reason}`].filter(Boolean).join(' · ') || null });
  return refunded;
}

export const topup = (customer_id, amount, method, provider, reference, note) => save('payments', {
  id: uuid(), branch_id: branchId(), customer_id, kind: 'topup', method, provider: provider || null,
  reference: reference || null, amount: r2(amount), shift_id: shiftId(), note: note || 'شحن رصيد', voided: false,
});
export const withdraw = (customer_id, amount) => save('payments', {
  id: uuid(), branch_id: branchId(), customer_id, kind: 'withdraw', method: 'cash', amount: r2(amount),
  shift_id: shiftId(), note: 'سحب من الرصيد', voided: false,
});

// ---------- الاشتراكات ----------
export async function sellMembership(customer_id, plan, startsOn) {
  const inv = await newInvoice({ customer_id });
  const start = startsOn || ymd();
  const m = await save('memberships', {
    id: uuid(), branch_id: null, customer_id, plan_id: plan.id, name: plan.name, kind: plan.kind,
    starts_on: start, ends_on: ymd(addDays(parseYmd(start), Math.max(1, Number(plan.duration_days) || 30) - 1)),
    hours_quota: plan.hours_quota ?? null, visits_quota: plan.visits_quota ?? null,
    window_start: plan.window_start || null, window_end: plan.window_end || null,
    price: Number(plan.price), invoice_id: inv.id, status: 'active',
  });
  await addLine(inv.id, { kind: 'membership', ref_id: m.id, description: `اشتراك: ${plan.name}`, qty: 1, unit_price: Number(plan.price) });
  return inv;
}

// ---------- اللوكرز ----------
export async function rentLocker(locker, customer_id, months, existing) {
  const start = existing ? existing.ends_on : ymd();
  const ends = new Date(parseYmd(start)); ends.setMonth(ends.getMonth() + months);
  const amount = r2(Number(locker.monthly_rate) * months);
  const inv = await newInvoice({ customer_id });
  let rental;
  if (existing) rental = await save('locker_rentals', { ...existing, ends_on: ymd(ends), amount: r2(Number(existing.amount) + amount) });
  else rental = await save('locker_rentals', {
    id: uuid(), branch_id: locker.branch_id, locker_id: locker.id, customer_id, starts_on: start, ends_on: ymd(ends),
    amount, invoice_id: inv.id, status: 'active',
  });
  await addLine(inv.id, { kind: 'locker', ref_id: rental.id, description: `لوكر ${locker.code} — ${months} شهر`, qty: months, unit_price: Number(locker.monthly_rate), amount });
  return inv;
}

// ---------- القاعات ----------
export async function finishBooking(b, toTab) {
  const room = get('rooms', b.room_id);
  const inv = toTab ? await tabFor(b.customer_id, null) : await newInvoice({ customer_id: b.customer_id || null, guest_name: b.customer_id ? null : (b.title || 'حجز قاعة') });
  await save('room_bookings', { ...b, status: 'done', invoice_id: inv.id });
  const hrs = r2((Date.parse(b.ends_at) - Date.parse(b.starts_at)) / 36e5);
  await addLine(inv.id, { kind: 'room', ref_id: b.id, description: `${room?.name || 'قاعة'} — ${hrs} ساعة`, qty: 1, unit_price: Number(b.amount), amount: Number(b.amount) });
  return inv;
}

// ---------- الورديات والمصروفات ----------
export const openShiftNow = (opening_cash) => save('shifts', {
  id: uuid(), branch_id: branchId(), staff_id: S.meta.staff_id, opened_at: nowIso(), opening_cash: r2(opening_cash), status: 'open',
});
export const closeShiftNow = (sh, counted, expected, note) => save('shifts', {
  ...sh, status: 'closed', closed_at: nowIso(), counted_cash: r2(counted), expected_cash: r2(expected), note: note || null,
});
export const addExpense = (e) => save('expenses', {
  id: uuid(), branch_id: branchId(), shift_id: e.method === 'cash' ? shiftId() : null, spent_at: nowIso(), deleted: false, ...e, amount: r2(e.amount),
});
