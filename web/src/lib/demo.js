// بيانات تجريبية لوضع التجربة (محلية فقط، لا تُرسل لأي خادم)
import { uuid, ymd, addDays, startOfDay } from './util';
import { ALL_PERMS } from './store';

export function seedDemo(put) {
  const now = Date.now();
  const iso = (ms) => new Date(ms).toISOString();
  const space = uuid(), b1 = uuid(), b2 = uuid(), owner = uuid(), recRole = uuid(), mgrRole = uuid();
  const base = (extra) => ({ space_id: space, created_at: iso(now - 40 * 864e5), updated_at: iso(now), ...extra });
  put('spaces', { id: space, code: 'demo', name: 'مساحة النور للدراسة', currency: 'ILS', timezone: 'Asia/Gaza',
    modules: { sessions: true, cafeteria: true, rooms: true, lockers: true, memberships: true, expenses: true, shifts: true, reports: true },
    settings: { round_to: 1, receipt_footer: 'شكرًا لزيارتكم — كهرباء وإنترنت على مدار اليوم', bank_providers: ['بنك فلسطين', 'البنك الإسلامي الفلسطيني', 'بنك القدس'], wallet_providers: ['PalPay', 'Jawwal Pay'] },
    created_at: iso(now - 40 * 864e5), updated_at: iso(now) });
  put('branches', base({ id: b1, name: 'الفرع الرئيسي', seats: 40, phone: '0599000000' }));
  put('branches', base({ id: b2, name: 'فرع الجامعة', seats: 24 }));
  put('roles', base({ id: mgrRole, name: 'مدير فرع', permissions: ALL_PERMS.filter(p => !['staff.manage', 'settings.manage', 'billing.edit_closed'].includes(p)) }));
  put('roles', base({ id: recRole, name: 'موظف استقبال', permissions: ['sessions.manage', 'customers.manage', 'cafeteria.sell', 'rooms.manage', 'lockers.manage', 'memberships.sell', 'payments.collect', 'shifts.manage'] }));
  put('staff', base({ id: owner, username: 'owner', full_name: 'أبو محمد', is_owner: true, active: true }));
  const rec = uuid();
  put('staff', base({ id: rec, username: 'sara', full_name: 'سارة', role_id: recRole, active: true, branch_ids: [b1] }));

  const hourly = uuid(), student = uuid();
  put('rate_plans', base({ id: hourly, name: 'بالساعة', hourly_rate: 4, first_hour_rate: null, rounding_minutes: 15, grace_minutes: 5, min_charge: 2, daily_cap: 20, is_default: true, sort: 1 }));
  put('rate_plans', base({ id: student, name: 'طلاب (مخفّض)', hourly_rate: 3, rounding_minutes: 15, grace_minutes: 5, min_charge: 2, daily_cap: 15, sort: 2 }));
  const mp = [
    { id: uuid(), name: 'اشتراك شهري مفتوح', kind: 'period', price: 250, duration_days: 30, sort: 1 },
    { id: uuid(), name: 'باقة 30 ساعة', kind: 'hours', price: 90, duration_days: 60, hours_quota: 30, sort: 2 },
    { id: uuid(), name: 'باقة 10 أيام', kind: 'visits', price: 150, duration_days: 45, visits_quota: 10, sort: 3 },
    { id: uuid(), name: 'اشتراك مسائي', kind: 'period', price: 150, duration_days: 30, window_start: '16:00', window_end: '23:00', sort: 4 },
  ];
  mp.forEach(p => put('membership_plans', base(p)));

  const products = [
    ['قهوة عربية', 'مشروبات ساخنة', 5, 2, false], ['نسكافيه', 'مشروبات ساخنة', 5, 2, false], ['شاي', 'مشروبات ساخنة', 3, 1, false],
    ['مياه صغيرة', 'مشروبات باردة', 2, 1, true], ['عصير', 'مشروبات باردة', 4, 2.5, true], ['بسكويت', 'سناكس', 3, 2, true],
    ['كعك بالسمسم', 'سناكس', 4, 2.5, true], ['شحن جوال', 'خدمات', 2, 0, false], ['شحن لابتوب', 'خدمات', 4, 0, false], ['طباعة صفحة', 'خدمات', 0.5, 0.2, false],
  ].map(([name, category, price, cost, track], i) => ({ id: uuid(), name, category, price, cost, track_stock: track, low_stock: 8, sort: i }));
  products.forEach(p => put('products', base(p)));
  products.filter(p => p.track_stock).forEach((p, i) => {
    put('stock_moves', base({ id: uuid(), branch_id: b1, product_id: p.id, qty: [30, 18, 24, 12][i] || 20, reason: 'purchase', note: 'رصيد افتتاحي' }));
  });

  const rooms = [{ id: uuid(), name: 'قاعة الاجتماعات', capacity: 8, hourly_rate: 20 }, { id: uuid(), name: 'غرفة الدراسة الجماعية', capacity: 6, hourly_rate: 15 }];
  rooms.forEach((r, i) => put('rooms', base({ ...r, branch_id: b1, sort: i })));
  const lockers = Array.from({ length: 12 }, (_, i) => ({ id: uuid(), code: `L-${String(i + 1).padStart(2, '0')}`, monthly_rate: 30 }));
  lockers.forEach(l => put('lockers', base({ ...l, branch_id: b1 })));
  put('discounts', base({ id: uuid(), name: 'أول زيارة', type: 'percent', value: 20, scope: 'sessions', auto: 'first_visit' }));
  put('discounts', base({ id: uuid(), name: 'الصباح الباكر', type: 'percent', value: 15, scope: 'sessions', auto: 'time_window', window_start: '08:00', window_end: '11:00' }));
  put('discounts', base({ id: uuid(), name: 'كود الامتحانات', code: 'EXAM10', type: 'percent', value: 10, scope: 'all' }));

  const names = ['محمد أبو شعبان', 'سارة الحلو', 'أحمد النجار', 'ريم سكيك', 'يوسف عاشور', 'لينا الشوا', 'خالد أبو ندى', 'دينا الطويل',
    'عمر الحايك', 'نور القدوة', 'إسلام بدوان', 'مريم الغول', 'حمزة أبو رمضان', 'هبة البطش'];
  const custs = names.map((name, i) => ({ id: uuid(), name, phone: `059${String(1000000 + i * 73921).slice(0, 7)}`, code: `C-${10021 + i}`, tags: [] }));
  custs.forEach((c, i) => put('customers', base({ ...c, created_at: iso(now - (30 - i) * 864e5) })));

  // سجل الأيام الماضية
  const t0 = startOfDay().getTime();
  for (let d = 7; d >= 1; d--) {
    const dayStart = t0 - d * 864e5;
    const count = 7 + ((d * 5) % 6);
    for (let k = 0; k < count; k++) {
      const c = custs[(d * 3 + k) % custs.length];
      const start = dayStart + (9 + (k % 9)) * 36e5 + (k * 7 % 50) * 6e4;
      const mins = 75 + (k * 37 % 200);
      const amount = Math.min(20, Math.max(2, Math.ceil(((mins - 5) / 15)) * 15 / 60 * 4));
      const inv = uuid(), ses = uuid();
      const end = start + mins * 6e4;
      put('invoices', base({ id: inv, branch_id: b1, customer_id: c.id, number: `D${d}${k}`, status: 'closed', opened_at: iso(start), closed_at: iso(end), created_at: iso(start), created_by: k % 2 ? rec : owner }));
      put('sessions', base({ id: ses, branch_id: b1, customer_id: c.id, rate_plan_id: hourly, invoice_id: inv, started_at: iso(start), ended_at: iso(end), status: 'closed', billed_minutes: mins, amount, pauses: [], created_at: iso(start) }));
      put('invoice_lines', base({ id: uuid(), invoice_id: inv, kind: 'session', ref_id: ses, description: 'جلسة', qty: 1, unit_price: amount, amount, created_at: iso(end) }));
      let total = amount;
      if (k % 2 === 0) {
        const p = products[k % 6];
        put('invoice_lines', base({ id: uuid(), invoice_id: inv, kind: 'product', product_id: p.id, description: p.name, qty: 1 + (k % 2), unit_price: p.price, amount: p.price * (1 + (k % 2)), created_at: iso(start + 36e5) }));
        total += p.price * (1 + (k % 2));
      }
      const debt = (d === 2 && k === 1) || (d === 5 && k === 3) ? 5 : 0;
      const method = k % 3 === 0 ? 'bank' : k % 5 === 0 ? 'ewallet' : 'cash';
      if (total - debt > 0) put('payments', base({ id: uuid(), branch_id: b1, invoice_id: inv, customer_id: c.id, kind: 'payment', method, provider: method === 'bank' ? 'بنك فلسطين' : method === 'ewallet' ? 'PalPay' : null, amount: total - debt, created_at: iso(end), created_by: k % 2 ? rec : owner }));
    }
    put('expenses', base({ id: uuid(), branch_id: b1, category: 'سولار / مولد', amount: 60 + d * 5, method: 'cash', spent_at: iso(dayStart + 8 * 36e5), created_at: iso(dayStart + 8 * 36e5) }));
  }
  put('expenses', base({ id: uuid(), branch_id: b1, category: 'إنترنت', amount: 180, method: 'bank', spent_at: iso(t0 - 5 * 864e5) }));

  // اشتراكات ومحافظ
  const m1 = uuid();
  put('memberships', base({ id: m1, customer_id: custs[1].id, plan_id: mp[0].id, name: mp[0].name, kind: 'period', starts_on: ymd(addDays(new Date(), -12)), ends_on: ymd(addDays(new Date(), 18)), price: 250, status: 'active' }));
  const m2 = uuid();
  put('memberships', base({ id: m2, customer_id: custs[4].id, plan_id: mp[1].id, name: mp[1].name, kind: 'hours', hours_quota: 30, starts_on: ymd(addDays(new Date(), -20)), ends_on: ymd(addDays(new Date(), 40)), price: 90, status: 'active' }));
  put('payments', base({ id: uuid(), branch_id: b1, customer_id: custs[3].id, kind: 'topup', method: 'cash', amount: 7, note: 'فكّة', created_at: iso(now - 2 * 864e5) }));
  put('payments', base({ id: uuid(), branch_id: b1, customer_id: custs[0].id, kind: 'topup', method: 'bank', provider: 'بنك فلسطين', amount: 50, created_at: iso(now - 3 * 864e5) }));

  // لوكرز مؤجرة
  put('locker_rentals', base({ id: uuid(), branch_id: b1, locker_id: lockers[2].id, customer_id: custs[0].id, starts_on: ymd(addDays(new Date(), -29)), ends_on: ymd(addDays(new Date(), 1)), amount: 30, status: 'active' }));
  put('locker_rentals', base({ id: uuid(), branch_id: b1, locker_id: lockers[5].id, customer_id: custs[6].id, starts_on: ymd(addDays(new Date(), -10)), ends_on: ymd(addDays(new Date(), 20)), amount: 30, status: 'active' }));

  // جلسات نشطة الآن
  const active = [[custs[1], 135, m1], [custs[2], 48, null], [custs[4], 210, m2], [custs[7], 25, null], [custs[9], 92, null]];
  active.forEach(([c, minsAgo, mem], i) => {
    const inv = uuid();
    const st = now - minsAgo * 6e4;
    put('invoices', base({ id: inv, branch_id: b1, customer_id: c.id, number: `A${i}`, status: 'open', opened_at: iso(st), created_at: iso(st) }));
    put('sessions', base({ id: uuid(), branch_id: b1, customer_id: c.id, rate_plan_id: hourly, membership_id: mem, invoice_id: inv, started_at: iso(st), status: i === 3 ? 'paused' : 'active', pauses: i === 3 ? [{ from: iso(now - 10 * 6e4) }] : [], seat: `${12 + i}`, created_at: iso(st) }));
    if (i % 2 === 0) put('invoice_lines', base({ id: uuid(), invoice_id: inv, kind: 'product', product_id: products[1].id, description: products[1].name, qty: 1, unit_price: 5, amount: 5, created_at: iso(st + 20 * 6e4) }));
  });
  // حجز قاعة اليوم
  const bs = startOfDay().getTime() + 15 * 36e5;
  put('room_bookings', base({ id: uuid(), branch_id: b1, room_id: rooms[0].id, customer_id: custs[5].id, title: 'اجتماع فريق تخرّج', starts_at: iso(bs), ends_at: iso(bs + 2 * 36e5), amount: 40, status: 'booked' }));
  return { space, staff: owner, branch: b1 };
}
