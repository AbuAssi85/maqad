// القاعات واللوكرز والورديات والمصروفات
import { h } from 'preact';
import { useState } from 'preact/hooks';
import { useStore, Icon, Modal, Field, Money, Empty, CustomerPicker, toast, Seg, NumIn, confirmBox } from './kit';
import { useBilling } from './front';
import { live, get, can, save, currentBranch, S, me } from '../lib/store';
import { fmtTime, fmtDate, fmtDateY, addDays, startOfDay, ymd, parseYmd, daysBetween, r2, num, money, sum, uuid, fmtDateTime } from '../lib/util';
import { customerOpenSession, openShift, shiftSummary, METHOD_LABEL } from '../lib/logic';
import { finishBooking, rentLocker, openShiftNow, closeShiftNow, addExpense, branchId } from '../lib/actions';

// ---------------- القاعات ----------------
export function Rooms() {
  useStore();
  const b = currentBranch();
  const [day, setDay] = useState(startOfDay());
  const [form, setForm] = useState(null);
  const [openCo, billingUi] = useBilling();
  const rooms = live('rooms').filter(r => r.branch_id === b?.id).sort((a, x) => (a.sort || 0) - (x.sort || 0));
  const next = addDays(day, 1);
  const bookings = live('room_bookings').filter(x => x.branch_id === b?.id && x.status !== 'cancelled' && new Date(x.starts_at) < next && new Date(x.ends_at) > day);
  const finish = async (bk) => {
    const inSession = bk.customer_id && customerOpenSession(bk.customer_id);
    const inv = await finishBooking(bk, !!inSession);
    if (inSession) toast('أُضيف الحجز على حساب جلسة العميل', 'ok'); else openCo({ invoiceId: inv.id });
  };
  return (
    <div class="stack" style="gap:16px">
      <div class="row between"><h1>القاعات</h1><button class="btn pri" onClick={() => setForm({})} disabled={!rooms.length}><Icon n="plus" />حجز جديد</button></div>
      <div class="row">
        <button class="btn sm" onClick={() => setDay(addDays(day, -1))} aria-label="اليوم السابق"><Icon n="back" /></button>
        <b class="grow" style="text-align:center">{ymd(day) === ymd() ? 'اليوم · ' : ''}{fmtDateY(day)}</b>
        <button class="btn sm" onClick={() => setDay(addDays(day, 1))} aria-label="اليوم التالي" style="transform:scaleX(-1)"><Icon n="back" /></button>
        {ymd(day) !== ymd() && <button class="btn sm soft" onClick={() => setDay(startOfDay())}>اليوم</button>}
      </div>
      {rooms.length === 0 && <Empty icon="door">لا توجد قاعات في هذا الفرع. أضفها من الإعدادات ← القاعات.</Empty>}
      {rooms.map(r => {
        const bs = bookings.filter(x => x.room_id === r.id).sort((a, x) => a.starts_at.localeCompare(x.starts_at));
        return <div class="card stack" key={r.id}>
          <div class="row between"><div><h3>{r.name}</h3><div class="small muted">{r.capacity ? `${r.capacity} أشخاص · ` : ''}<Money v={r.hourly_rate} /> / ساعة</div></div>
            <button class="btn sm soft" onClick={() => setForm({ room_id: r.id })}><Icon n="plus" />حجز</button></div>
          {bs.length === 0 ? <div class="muted small">لا حجوزات</div> : <div class="list">{bs.map(x => {
            const c = get('customers', x.customer_id);
            const st = { booked: ['محجوز', 'info'], in_use: ['قيد الاستخدام', 'ok'], done: ['انتهى', ''], cancelled: ['ملغي', 'bad'] }[x.status];
            return <div class="li booking" key={x.id} style="cursor:default">
              <div class="row between" style="gap:8px;align-items:flex-start">
                <div class="grow" style="min-width:0"><div class="t"><bdi>{fmtTime(x.starts_at)}</bdi> – <bdi>{fmtTime(x.ends_at)}</bdi></div>
                  <div class="s">{c?.name || x.title || '—'}{x.title && c ? ` · ${x.title}` : ''} · <Money v={x.amount} /></div></div>
                <span class={`chip ${st[1]}`}>{st[0]}</span></div>
              {(x.status === 'booked' || x.status === 'in_use') && <div class="row" style="gap:8px;justify-content:flex-end">
              {x.status === 'booked' && <button class="btn sm" onClick={() => save('room_bookings', { ...x, status: 'in_use' })}>بدء</button>}
              {(x.status === 'booked' || x.status === 'in_use') && <button class="btn sm pri" onClick={() => finish(x)}>إنهاء وحساب</button>}
              {x.status === 'booked' && <button class="btn sm ghost" aria-label="إلغاء الحجز" onClick={async () => { if (await confirmBox('إلغاء هذا الحجز؟', { danger: true, ok: 'إلغاء الحجز' })) save('room_bookings', { ...x, status: 'cancelled' }); }}><Icon n="x" /></button>}
              </div>}
            </div>;
          })}</div>}
        </div>;
      })}
      {form && <BookingForm init={form} day={day} rooms={rooms} onClose={() => setForm(null)} />}
      {billingUi}
    </div>
  );
}

function BookingForm({ init, day, rooms, onClose }) {
  const [room, setRoom] = useState(init.room_id || rooms[0]?.id);
  const [cid, setCid] = useState(null);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(ymd(day));
  const [time, setTime] = useState(() => { const d = new Date(); d.setMinutes(0, 0, 0); d.setHours(d.getHours() + 1); return `${String(d.getHours()).padStart(2, '0')}:00`; });
  const [hours, setHours] = useState('2');
  const r = get('rooms', room);
  const [amount, setAmount] = useState('');
  const calc = r2((Number(r?.hourly_rate) || 0) * num(hours));
  const go = async () => {
    const start = parseYmd(date); const [h, m] = time.split(':').map(Number); start.setHours(h, m || 0, 0, 0);
    const end = new Date(start.getTime() + num(hours) * 36e5);
    if (!(num(hours) > 0)) return toast('المدة غير صحيحة', 'bad');
    const clash = live('room_bookings').find(x => x.room_id === room && ['booked', 'in_use'].includes(x.status) && new Date(x.starts_at) < end && new Date(x.ends_at) > start);
    if (clash) return toast(`القاعة محجوزة من ${fmtTime(clash.starts_at)} إلى ${fmtTime(clash.ends_at)}`, 'bad');
    await save('room_bookings', { id: uuid(), branch_id: branchId(), room_id: room, customer_id: cid, title: title || null, starts_at: start.toISOString(), ends_at: end.toISOString(), status: 'booked', amount: amount === '' ? calc : num(amount) });
    toast('تم الحجز', 'ok'); onClose();
  };
  return (
    <Modal title="حجز قاعة" onClose={onClose} footer={<><button class="btn" onClick={onClose}>إلغاء</button><button class="btn pri" onClick={go}>تأكيد الحجز</button></>}>
      <div class="stack">
        <Field label="القاعة"><select value={room} onChange={e => setRoom(e.target.value)}>{rooms.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
        <Field label="العميل (اختياري)"><CustomerPicker value={cid} onChange={setCid} /></Field>
        <Field label="العنوان / الجهة"><input value={title} onInput={e => setTitle(e.target.value)} placeholder="مثال: دورة برمجة" /></Field>
        <div class="grid2">
          <Field label="التاريخ"><input type="date" value={date} onInput={e => setDate(e.target.value)} /></Field>
          <Field label="وقت البدء"><input type="time" value={time} onInput={e => setTime(e.target.value)} /></Field>
          <Field label="المدة (ساعات)"><NumIn value={hours} onInput={setHours} /></Field>
          <Field label="المبلغ (₪)" hint={`حسب السعر: ${money(calc)}`}><NumIn value={amount} placeholder={String(calc)} onInput={setAmount} /></Field>
        </div>
      </div>
    </Modal>
  );
}

// ---------------- اللوكرز ----------------
export function Lockers() {
  useStore();
  const b = currentBranch();
  const [sel, setSel] = useState(null);
  const [openCo, billingUi] = useBilling();
  const lockers = live('lockers').filter(l => l.branch_id === b?.id).sort((a, x) => a.code.localeCompare(x.code, 'en', { numeric: true }));
  const rentals = live('locker_rentals').filter(r => r.status === 'active');
  const busy = lockers.filter(l => rentals.some(r => r.locker_id === l.id)).length;
  return (
    <div class="stack" style="gap:16px">
      <div class="row between"><h1>اللوكرز</h1><span class="chip">مؤجّر <b class="num">{busy}</b> من <span class="num">{lockers.length}</span></span></div>
      {lockers.length === 0 ? <Empty icon="lock">لا توجد لوكرز. أضفها من الإعدادات ← اللوكرز.</Empty> :
        <div class="lockers">{lockers.map(l => {
          const r = rentals.find(x => x.locker_id === l.id); const c = r && get('customers', r.customer_id);
          const left = r ? daysBetween(new Date(), parseYmd(r.ends_on)) : null;
          const cls = !r ? '' : left < 0 ? 'late' : left <= 3 ? 'soon' : 'busy';
          return <button class={`locker ${cls}`} key={l.id} onClick={() => setSel(l.id)}>
            <span class="c num">{l.code}</span>
            <span class="small">{r ? c?.name : 'متاح'}</span>
            {r && <span class="small muted">{left < 0 ? `متأخر ${-left} يوم` : `باقي ${left} يوم`}</span>}
          </button>;
        })}</div>}
      {sel && <LockerModal locker={get('lockers', sel)} rental={rentals.find(x => x.locker_id === sel)} onClose={() => setSel(null)} onInvoice={(id) => { setSel(null); openCo({ invoiceId: id }); }} />}
      {billingUi}
    </div>
  );
}

function LockerModal({ locker, rental, onClose, onInvoice }) {
  const [cid, setCid] = useState(null);
  const [months, setMonths] = useState('1');
  const c = rental && get('customers', rental.customer_id);
  const m = Math.max(1, Math.round(num(months)));
  const rent = async () => {
    if (!rental && !cid) return toast('اختر العميل', 'bad');
    const inv = await rentLocker(locker, rental ? rental.customer_id : cid, m, rental);
    onInvoice(inv.id);
  };
  return (
    <Modal title={`لوكر ${locker.code}`} onClose={onClose} footer={<>
      {rental && can('lockers.manage') && <button class="btn" onClick={async () => { if (await confirmBox('إنهاء تأجير هذا اللوكر وتفريغه؟')) { await save('locker_rentals', { ...rental, status: 'ended' }); toast('أصبح اللوكر متاحًا', 'ok'); onClose(); } }}>إنهاء التأجير</button>}
      <button class="btn pri" onClick={rent}>{rental ? 'تجديد' : 'تأجير'} · <Money v={m * locker.monthly_rate} /></button></>}>
      <div class="stack">
        {rental ? <div class="card flat"><b>{c?.name}</b><div class="small muted">من {fmtDateY(rental.starts_on)} حتى {fmtDateY(rental.ends_on)}</div></div>
          : <CustomerPicker value={cid} onChange={setCid} autoFocus />}
        <Field label={rental ? 'تمديد لمدة (أشهر)' : 'المدة (أشهر)'} hint={`السعر الشهري ${money(locker.monthly_rate)}`}><NumIn value={months} onInput={setMonths} /></Field>
      </div>
    </Modal>
  );
}

// ---------------- الوردية (الصندوق) ----------------
export function Shift() {
  useStore();
  const b = currentBranch();
  const { staff } = me();
  const sh = openShift(b?.id);
  const [opening, setOpening] = useState('');
  const [counted, setCounted] = useState('');
  const [note, setNote] = useState('');
  const hist = live('shifts').filter(s => s.branch_id === b?.id && s.status === 'closed').sort((a, x) => x.closed_at.localeCompare(a.closed_at)).slice(0, 15);
  const sm = sh && shiftSummary(sh);
  return (
    <div class="stack" style="gap:16px">
      <h1>الوردية والصندوق</h1>
      {!sh ? <div class="card stack">
        <div class="alert info"><Icon n="cash" />افتح الوردية بعدّ النقد الموجود في الدرج. كل دفعة كاش تُسجَّل على ورديتك.</div>
        <Field label="النقد الافتتاحي في الدرج (₪)"><NumIn value={opening} onInput={setOpening} placeholder="0" /></Field>
        <button class="btn pri" onClick={async () => { await openShiftNow(num(opening)); toast('فُتحت الوردية', 'ok'); }}>فتح الوردية</button>
      </div> : <div class="card stack">
        <div class="row between"><div><b>وردية {get('staff', sh.staff_id)?.full_name}</b><div class="small muted">منذ {fmtDateTime(sh.opened_at)}</div></div><span class="chip ok">مفتوحة</span></div>
        <div class="kpis">
          <div class="kpi"><div class="k">نقد افتتاحي</div><div class="v"><Money v={sh.opening_cash} /></div></div>
          {Object.entries(sm.byMethod).map(([k, v]) => <div class="kpi" key={k}><div class="k">{METHOD_LABEL[k]}</div><div class="v"><Money v={v} /></div></div>)}
          <div class="kpi"><div class="k">مصروفات نقدية</div><div class="v"><Money v={sm.cashExpenses} /></div></div>
          <div class="kpi hero"><div class="k">المتوقع في الدرج</div><div class="v"><Money v={sm.expected} /></div></div>
        </div>
        {(sh.staff_id === staff?.id || can('reports.view')) && <>
          <Field label="النقد المعدود فعليًا عند الإغلاق (₪)"><NumIn value={counted} onInput={setCounted} /></Field>
          {counted !== '' && <div class={`alert ${Math.abs(num(counted) - sm.expected) < 0.01 ? 'info' : 'bad'}`}><Icon n="cash" />
            {Math.abs(num(counted) - sm.expected) < 0.01 ? 'الصندوق مطابق' : <>الفرق <b><Money v={num(counted) - sm.expected} /></b></>}</div>}
          <Field label="ملاحظة"><input value={note} onInput={e => setNote(e.target.value)} /></Field>
          <button class="btn danger" disabled={counted === ''} onClick={async () => { if (await confirmBox('إغلاق الوردية؟')) { await closeShiftNow(sh, num(counted), sm.expected, note); setCounted(''); setNote(''); toast('أُغلقت الوردية', 'ok'); } }}>إغلاق الوردية</button>
        </>}
      </div>}
      <h2>الورديات السابقة</h2>
      {hist.length === 0 ? <Empty icon="clock">لا توجد ورديات مغلقة</Empty> :
        <div class="card scroll"><table class="table"><thead><tr><th>الموظف</th><th>الإغلاق</th><th>المتوقع</th><th>المعدود</th><th>الفرق</th></tr></thead>
          <tbody>{hist.map(s => { const d = r2((s.counted_cash || 0) - (s.expected_cash || 0)); return <tr key={s.id}>
            <td>{get('staff', s.staff_id)?.full_name}</td><td>{fmtDateTime(s.closed_at)}</td><td><Money v={s.expected_cash} /></td><td><Money v={s.counted_cash} /></td>
            <td style={Math.abs(d) > 0.01 ? 'color:var(--red);font-weight:600' : ''}><Money v={d} /></td></tr>; })}</tbody></table></div>}
    </div>
  );
}

// ---------------- المصروفات ----------------
export const EXP_CATS = ['سولار / مولد', 'طاقة شمسية وبطاريات', 'إنترنت', 'إيجار', 'رواتب', 'مشتريات كافيتريا', 'مياه', 'صيانة', 'نظافة', 'أخرى'];
export function Expenses() {
  useStore();
  const b = currentBranch();
  const [v, setV] = useState({ category: EXP_CATS[0], amount: '', method: 'cash', note: '' });
  const from = new Date(); from.setDate(1); from.setHours(0, 0, 0, 0);
  const list = live('expenses').filter(e => e.branch_id === b?.id && new Date(e.spent_at) >= from).sort((a, x) => x.spent_at.localeCompare(a.spent_at));
  const byCat = {}; list.forEach(e => { byCat[e.category] = r2((byCat[e.category] || 0) + e.amount); });
  const total = sum(list, e => e.amount);
  const go = async () => {
    if (!(num(v.amount) > 0)) return toast('أدخل المبلغ', 'bad');
    await addExpense({ ...v, amount: num(v.amount) });
    setV({ ...v, amount: '', note: '' }); toast('سُجّل المصروف', 'ok');
  };
  return (
    <div class="stack" style="gap:16px">
      <h1>المصروفات</h1>
      <div class="card stack">
        <div class="grid2">
          <Field label="البند"><select value={v.category} onChange={e => setV({ ...v, category: e.target.value })}>{EXP_CATS.map(c => <option key={c}>{c}</option>)}</select></Field>
          <Field label="المبلغ (₪)"><NumIn value={v.amount} onInput={a => setV({ ...v, amount: a })} /></Field>
        </div>
        <Seg value={v.method} onChange={m => setV({ ...v, method: m })} options={[['cash', 'كاش من الدرج'], ['bank', 'تطبيق بنكي'], ['ewallet', 'محفظة']]} />
        <Field label="ملاحظة"><input value={v.note} onInput={e => setV({ ...v, note: e.target.value })} placeholder="مثال: 20 لتر سولار" /></Field>
        <button class="btn pri" onClick={go}>تسجيل المصروف</button>
      </div>
      <div class="section-head"><h2>هذا الشهر</h2><b><Money v={total} /></b></div>
      {Object.keys(byCat).length > 0 && <div class="card bars">{Object.entries(byCat).sort((a, x) => x[1] - a[1]).map(([k, a]) => (
        <div class="bar" key={k}><span>{k}</span><div class="track"><div class="fill" style={`width:${(a / total) * 100}%;background:var(--sun)`} /></div><Money v={a} /></div>))}</div>}
      {list.length === 0 ? <Empty icon="receipt">لا مصروفات هذا الشهر</Empty> :
        <div class="card list">{list.map(e => <div class="li" key={e.id} style="cursor:default">
          <div class="grow"><div class="t">{e.category}</div><div class="s">{fmtDateTime(e.spent_at)} · {METHOD_LABEL[e.method]}{e.note ? ` · ${e.note}` : ''}</div></div>
          <b><Money v={e.amount} /></b>
          {can('expenses.manage') && <button class="btn sm ghost" aria-label="حذف" onClick={async () => { if (await confirmBox('حذف هذا المصروف؟', { danger: true, ok: 'حذف' })) save('expenses', { ...e, deleted: true }); }}><Icon n="trash" /></button>}
        </div>)}</div>}
    </div>
  );
}
