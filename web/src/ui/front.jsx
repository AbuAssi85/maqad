// الاستقبال: الجلسات الحية، بدء جلسة، الكافيتريا
import { h } from 'preact';
import { useState } from 'preact/hooks';
import { useStore, useNow, Icon, Modal, Field, Money, Empty, CustomerPicker, toast, confirmBox, Seg, Opt } from './kit';
import { Checkout, Receipt, MoneyAction } from './billing';
import { SampleHomeHint } from './sample';
import { S, live, get, can, modOn, currentBranch, me, save } from '../lib/store';
import { money, fmtClock, fmtTime, greet, norm, initials, sum, startOfDay, r2, weekday, fmtDate, daysBetween, parseYmd } from '../lib/util';
import {
  openSessions, sessionQuote, elapsedMs, invoiceTotals, customerOpenSession, usableMemberships, membershipStatus,
  defaultPlan, customerDebt, stockQty, lowStock, openShift,
} from '../lib/logic';
import { startSession, pauseSession, resumeSession, voidSession, addProducts, newInvoice } from '../lib/actions';

export function useBilling() {
  const [co, setCo] = useState(null);
  const [rc, setRc] = useState(null);
  const ui = <>
    {co && <Checkout {...co} onClose={() => setCo(null)} onDone={(r) => { setCo(null); setRc(r); }} />}
    {rc && <Receipt invoiceId={rc.invoiceId} change={rc.change} onClose={() => setRc(null)} />}
  </>;
  return [setCo, ui];
}

// ---------------- الرئيسية ----------------
export function Home({ go }) {
  useStore(); const now = useNow(1000);
  const b = currentBranch();
  const { staff } = me();
  const [q, setQ] = useState('');
  const [f, setF] = useState('all');
  const [starting, setStarting] = useState(false);
  const [order, setOrder] = useState(null);
  const [openCo, billingUi] = useBilling();
  const all = openSessions(b?.id).sort((a, x) => x.started_at.localeCompare(a.started_at));
  const nq = norm(q);
  const list = all.filter(s => (f === 'all' || s.status === f) && (!nq || norm(sName(s)).includes(nq) || norm(get('customers', s.customer_id)?.phone || '').includes(nq)));
  const today = startOfDay();
  const todayPays = live('payments').filter(p => !p.voided && p.method !== 'wallet' && p.branch_id === b?.id && new Date(p.created_at) >= today);
  const collected = r2(sum(todayPays, p => (p.kind === 'refund' || p.kind === 'withdraw' ? -1 : 1) * p.amount));
  const visits = live('sessions').filter(s => s.branch_id === b?.id && new Date(s.started_at) >= today && s.status !== 'void').length;
  const seats = Number(b?.seats) || 0;
  const active = all.filter(s => s.status === 'active').length;
  const low = modOn('cafeteria') ? lowStock(b?.id) : [];
  const lockSoon = modOn('lockers') ? live('locker_rentals').filter(r => r.status === 'active' && r.branch_id === b?.id && daysBetween(new Date(), parseYmd(r.ends_on)) <= 2) : [];
  const needShift = modOn('shifts') && can('shifts.manage') && !openShift(b?.id);
  const errs = S.outbox.filter(o => o.error).length;

  return (
    <div class="stack" style="gap:16px">
      <div class="row between">
        <div><h1>{greet()} يا {firstName(staff?.full_name)}</h1>
          <div class="muted">{weekday(now)} {fmtDate(now)} · <bdi>{fmtTime(now)}</bdi></div></div>
      </div>
      <SampleHomeHint go={go} />
      {(needShift || errs > 0 || low.length > 0 || lockSoon.length > 0) && <div class="stack" style="gap:8px">
        {needShift && <div class="alert"><Icon n="cash" /><span class="grow">لا توجد وردية مفتوحة — افتح الوردية لتسجيل الكاش في الصندوق</span><button class="btn sm sun" onClick={() => go('shift')}>فتح الوردية</button></div>}
        {errs > 0 && <div class="alert bad"><Icon n="alert" /><span class="grow">{errs} عملية رفضها الخادم</span><button class="btn sm" onClick={() => go('sync')}>عرض</button></div>}
        {lockSoon.length > 0 && <div class="alert"><Icon n="lock" /><span class="grow">{lockSoon.length} لوكر ينتهي خلال يومين</span><button class="btn sm" onClick={() => go('lockers')}>عرض</button></div>}
        {low.length > 0 && <div class="alert"><Icon n="box" /><span class="grow">مخزون منخفض: {low.slice(0, 3).map(x => x.p.name).join('، ')}{low.length > 3 ? '…' : ''}</span></div>}
      </div>}
      <div class="hero-actions">
        {modOn('sessions') && can('sessions.manage') && <button class="btn big pri" onClick={() => setStarting(true)}><Icon n="play" />بدء جلسة</button>}
        {modOn('cafeteria') && can('cafeteria.sell') && <button class="btn big sun" onClick={() => go('cafe')}><Icon n="cup" />بيع سريع</button>}
        <button class="btn big" onClick={() => go('customers')}><Icon n="users" />العملاء</button>
        {modOn('rooms') && can('rooms.manage') && <button class="btn big" onClick={() => go('rooms')}><Icon n="door" />حجز قاعة</button>}
      </div>
      <div class="kpis k3">
        <div class="kpi hero"><div class="k">موجودين الآن</div><div class="v"><span class="num">{active}</span>{seats ? <small style="font-size:14px;opacity:.85;font-weight:500"> من <span class="num">{seats}</span></small> : ''}</div>
          <div class="d">{seats ? `${Math.round(active / seats * 100)}% إشغال` : 'جلسة نشطة'}</div></div>
        <div class="kpi"><div class="k">زيارات اليوم</div><div class="v num">{visits}</div></div>
        <div class="kpi"><div class="k">المُحصّل اليوم</div><div class="v"><Money v={collected} /></div></div>
      </div>
      {modOn('sessions') && <>
        <div class="section-head"><h2>الجلسات الحالية <span class="chip num">{all.length}</span></h2>
          <div style="width:min(100%,280px)"><Seg value={f} onChange={setF} options={[['all', 'الكل'], ['active', 'نشطة'], ['paused', 'متوقفة']]} /></div></div>
        {all.length > 4 && <div class="search"><Icon n="search" /><input value={q} onInput={e => setQ(e.target.value)} placeholder="ابحث بالاسم أو الجوال…" /></div>}
        {list.length === 0 ? <Empty icon="clock">لا توجد جلسات {f === 'paused' ? 'متوقفة' : 'حالية'}. اضغط «بدء جلسة» لتسجيل دخول عميل.</Empty> :
          <div class="sessions">{list.map(s => <SessionCard key={s.id} s={s} now={now} onOrder={() => setOrder(s)} onEnd={() => openCo({ invoiceId: s.invoice_id, sessionId: s.id })} />)}</div>}
      </>}
      <OpenTabs onPay={(id) => openCo({ invoiceId: id })} />
      {starting && <StartSession onClose={() => setStarting(false)} />}
      {order && <Modal title={`طلب لـ ${sName(order)}`} wide onClose={() => setOrder(null)}>
        <POS target={{ invoiceId: order.invoice_id }} onDone={() => { setOrder(null); toast('أُضيف الطلب على الجلسة', 'ok'); }} />
      </Modal>}
      {billingUi}
    </div>
  );
}

function OpenTabs({ onPay }) {
  const b = currentBranch();
  const inSession = new Set(openSessions(b?.id).map(s => s.invoice_id));
  const tabs = live('invoices').filter(i => i.status === 'open' && i.branch_id === b?.id && !inSession.has(i.id));
  if (!tabs.length) return null;
  return <>
    <div class="section-head"><h2>حسابات مفتوحة <span class="chip num">{tabs.length}</span></h2></div>
    <div class="card list">{tabs.map(i => {
      const t = invoiceTotals(i.id); const c = get('customers', i.customer_id);
      return <div class="li" key={i.id}>
        <div class="grow"><div class="t">{c?.name || i.guest_name || 'زبون عابر'}</div><div class="s">{t.lines.length} بند · منذ {fmtTime(i.opened_at)}</div></div>
        <b><Money v={t.total} /></b>
        <button class="btn sm pri" onClick={() => onPay(i.id)}>حساب</button>
        {can('billing.void') && <button class="btn sm ghost" aria-label="إلغاء" onClick={async () => {
          if (await confirmBox('إلغاء هذا الحساب المفتوح؟', { danger: true, ok: 'إلغاء الحساب' })) await save('invoices', { ...i, status: 'void' });
        }}><Icon n="trash" /></button>}
      </div>;
    })}</div>
  </>;
}

const firstName = (n = '') => { const w = n.trim().split(/\s+/); return /^(أبو|ابو|أم|ام|عبد)$/.test(w[0]) ? w.slice(0, 2).join(' ') : w[0]; };

export const sName = (s) => get('customers', s.customer_id)?.name || s.guest_name || 'زبون عابر';

function SessionCard({ s, now, onOrder, onEnd }) {
  const c = get('customers', s.customer_id);
  const q = sessionQuote(s, now);
  const tab = invoiceTotals(s.invoice_id).total;
  const ms = elapsedMs(s, now);
  const m = s.membership_id && get('memberships', s.membership_id);
  const debt = c ? customerDebt(c.id) : 0;
  return (
    <div class={`sess ${s.status === 'paused' ? 'paused' : ''}`}>
      <div class="row between nowrap">
        <div class="row nowrap"><div class="avatar">{initials(sName(s))}</div>
          <div><div style="font-weight:600">{sName(s)}</div><div class="small muted num">{c?.phone || ''}{s.seat ? ` · مقعد ${s.seat}` : ''}</div></div></div>
        <span class={`chip ${s.status === 'paused' ? 'warn' : 'ok'}`}>{s.status === 'paused' ? 'متوقفة' : 'نشطة'}</span>
      </div>
      <div class="row between">
        <div class="timer num">{fmtClock(ms)}</div>
        <div style="text-align:end"><div class="small muted">{m ? m.name : (q.plan?.name || '')}</div>
          <b><Money v={q.amount + tab} /></b>{tab > 0 && <div class="small muted">منها طلبات <Money v={tab} /></div>}</div>
      </div>
      {(m || debt > 0) && <div class="row">{m && <span class="chip pri">{q.label}</span>}{debt > 0 && <span class="chip bad">دين سابق <Money v={debt} /></span>}</div>}
      <div class="acts">
        <button class="btn sm" disabled={!modOn('cafeteria') || !can('cafeteria.sell')} onClick={onOrder}><Icon n="cup" />طلب</button>
        {s.status === 'paused'
          ? <button class="btn sm" onClick={() => resumeSession(s)}><Icon n="play" />استئناف</button>
          : <button class="btn sm" onClick={() => pauseSession(s)}><Icon n="pause" />إيقاف</button>}
        <button class="btn sm pri" onClick={onEnd}><Icon n="stop" />إنهاء وحساب</button>
      </div>
      {can('billing.void') && <button class="btn sm ghost" style="justify-self:start;color:var(--red)" onClick={async () => {
        if (await confirmBox('إلغاء هذه الجلسة بدون محاسبة؟ (للأخطاء فقط)', { danger: true, ok: 'إلغاء الجلسة' })) { await voidSession(s); toast('أُلغيت الجلسة'); }
      }}>إلغاء الجلسة</button>}
    </div>
  );
}

// ---------------- بدء جلسة ----------------
export function StartSession({ onClose, customerId }) {
  useStore();
  const [cid, setCid] = useState(customerId || null);
  const [guest, setGuest] = useState('');
  const [seat, setSeat] = useState('');
  const plans = live('rate_plans').sort((a, b) => (a.sort || 0) - (b.sort || 0));
  const [plan, setPlan] = useState(defaultPlan()?.id || '');
  const mems = cid && modOn('memberships') ? usableMemberships(cid) : [];
  const [memSel, setMemSel] = useState(undefined);
  const memId = memSel === undefined ? (mems[0]?.id || '') : memSel;
  const open = cid && customerOpenSession(cid);
  const debt = cid ? customerDebt(cid) : 0;
  const [debtUi, setDebtUi] = useState(false);
  const go = async () => {
    if (!cid && !guest.trim()) return toast('اختر عميلًا أو اكتب اسم الزبون', 'bad');
    if (open) return toast('هذا العميل لديه جلسة مفتوحة', 'bad');
    await startSession({ customer_id: cid, guest_name: cid ? null : guest.trim(), rate_plan_id: plan, membership_id: memId || null, seat });
    toast('بدأت الجلسة', 'ok'); onClose();
  };
  return (
    <Modal title="بدء جلسة" onClose={onClose} footer={<><button class="btn" onClick={onClose}>إلغاء</button><button class="btn pri" onClick={go} disabled={!!open}><Icon n="play" />ابدأ الآن</button></>}>
      <div class="stack">
        <CustomerPicker value={cid} onChange={(v) => { setCid(v); setMemSel(undefined); }} allowGuest guest={guest} onGuest={setGuest} autoFocus />
        {open && <div class="alert bad"><Icon n="alert" />العميل لديه جلسة مفتوحة منذ {fmtTime(open.started_at)}</div>}
        {debt > 0 && <div class="alert"><Icon n="alert" /><span class="grow">على العميل <b><Money v={debt} /></b> من زيارات سابقة</span>
          {can('payments.collect') && <button class="btn sm sun" onClick={() => setDebtUi(true)}>حصّل الآن</button>}</div>}
        {mems.length > 0 && <Field label="الاحتساب">
          <div class="opts">
            {mems.map(m => <Opt key={m.id} name="mem" on={memId === m.id} onPick={() => setMemSel(m.id)} title={m.name} sub={membershipStatus(m).label} />)}
            <Opt name="mem" on={!memId} onPick={() => setMemSel('')} title="بدون اشتراك" sub="يُحسب حسب سعر الساعة" />
          </div></Field>}
        {!memId && <Field label="نوع التسعير"><div class="opts">
          {plans.map(p => <Opt key={p.id} name="plan" on={plan === p.id} onPick={() => setPlan(p.id)} title={p.name}
            sub={`${p.daily_cap ? `سقف اليوم ${money(p.daily_cap)} · ` : ''}تقريب ${p.rounding_minutes} د`} price={`${money(p.hourly_rate)}/س`} />)}
        </div></Field>}
        <Field label="رقم المقعد (اختياري)"><input value={seat} onInput={e => setSeat(e.target.value)} placeholder="مثال: 12" /></Field>
      </div>
      {debtUi && <MoneyAction customer={get('customers', cid)} mode="debt" onClose={() => setDebtUi(false)} />}
    </Modal>
  );
}

// ---------------- الكافيتريا ----------------
export function POSCore({ label, onSubmitCart, disabled }) {
  useStore();
  const b = currentBranch();
  const prods = live('products').sort((a, x) => (a.sort || 0) - (x.sort || 0));
  const cats = [...new Set(prods.map(p => p.category))];
  const [cat, setCat] = useState('');
  const [cart, setCart] = useState([]);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const add = (p, d = 1) => setCart(c => {
    const i = c.findIndex(x => x.p.id === p.id);
    if (i < 0) return d > 0 ? [...c, { p, qty: d }] : c;
    const n = [...c]; n[i] = { ...n[i], qty: n[i].qty + d };
    return n.filter(x => x.qty > 0);
  });
  const total = r2(sum(cart, x => x.qty * x.p.price));
  const shown = prods.filter(p => (!cat || p.category === cat) && (!q || norm(p.name).includes(norm(q))));
  return (
    <div class="pos">
      <div class="stack">
        <div class="tabs"><button class={!cat ? 'on' : ''} onClick={() => setCat('')}>الكل</button>{cats.map(c => <button key={c} class={cat === c ? 'on' : ''} onClick={() => setCat(c)}>{c}</button>)}</div>
        {prods.length > 12 && <div class="search"><Icon n="search" /><input value={q} onInput={e => setQ(e.target.value)} placeholder="ابحث عن منتج…" /></div>}
        <div class="prods">{shown.map(p => {
          const st = stockQty(p.id, b?.id); const inCart = cart.find(x => x.p.id === p.id)?.qty;
          const low = st != null && st <= (Number(p.low_stock) || 0);
          return <button class={`prod ${st != null && st <= 0 ? 'out' : ''}`} key={p.id} onClick={() => add(p)}>
            {inCart && <span class="q num">{inCart}</span>}
            <span class="n">{p.name}</span><span class="p"><Money v={p.price} /></span>
            {st != null && <span class="small" style={low ? 'color:var(--red)' : 'color:var(--muted)'}>المخزون <span class="num">{st}</span></span>}
          </button>;
        })}</div>
        {prods.length === 0 && <Empty icon="cup">لا توجد منتجات بعد. أضفها من الإعدادات ← المنتجات والمخزون.</Empty>}
      </div>
      <div class="card cart stack">
        <h3>الطلب</h3>
        {cart.length === 0 ? <div class="muted small">اضغط على المنتجات لإضافتها</div> :
          <div class="lines">{cart.map(x => <div class="line" key={x.p.id}>
            <span class="grow">{x.p.name}</span>
            <div class="row nowrap"><button class="btn icon sm" onClick={() => add(x.p, -1)} aria-label="إنقاص">−</button><b class="num">{x.qty}</b>
              <button class="btn icon sm" onClick={() => add(x.p, 1)} aria-label="زيادة">+</button></div>
            <Money v={x.qty * x.p.price} /></div>)}</div>}
        <div class="total"><span>المجموع</span><Money v={total} /></div>
        <button class="btn pri block" disabled={!cart.length || busy || disabled} onClick={async () => {
          setBusy(true); try { await onSubmitCart(cart); setCart([]); } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
        }}>{label}</button>
      </div>
    </div>
  );
}

export const POS = ({ target, onDone }) =>
  <POSCore label={target.label || 'إضافة على الجلسة'} onSubmitCart={async (cart) => { await addProducts(target.invoiceId, cart); onDone?.(); }} />;

export function Cafe() {
  useStore();
  const b = currentBranch();
  const sessions = openSessions(b?.id);
  const [mode, setMode] = useState(sessions.length ? 'session' : 'guest');
  const [sid, setSid] = useState('');
  const [cid, setCid] = useState(null);
  const [guest, setGuest] = useState('');
  const [openCo, billingUi] = useBilling();
  const sess = sid && get('sessions', sid);
  return (
    <div class="stack" style="gap:16px">
      <h1>الكافيتريا</h1>
      <div class="card target-bar">
        <Seg value={mode} onChange={setMode} options={[['session', 'على جلسة'], ['customer', 'عميل'], ['guest', 'زبون عابر']]} />
        {mode === 'session' && (sessions.length ? <select value={sid} onChange={e => setSid(e.target.value)} aria-label="الجلسة">
          <option value="">— اختر الجلسة —</option>{sessions.map(s => <option key={s.id} value={s.id}>{sName(s)}{s.seat ? ` · مقعد ${s.seat}` : ''}</option>)}
        </select> : <div class="muted small">لا توجد جلسات حالية</div>)}
        {mode === 'customer' && <CustomerPicker value={cid} onChange={setCid} />}
        {mode === 'guest' && <input placeholder="اسم الزبون (اختياري)" value={guest} onInput={e => setGuest(e.target.value)} />}
      </div>
      {mode === 'session'
        ? <POSCore label={sess ? `إضافة على جلسة ${sName(sess)}` : 'اختر الجلسة أولًا'} disabled={!sess}
            onSubmitCart={async (cart) => { await addProducts(sess.invoice_id, cart); toast(`أُضيف على جلسة ${sName(sess)}`, 'ok'); }} />
        : <POSCore label={mode === 'customer' && !cid ? 'اختر العميل أولًا' : 'الحساب'} disabled={mode === 'customer' && !cid}
            onSubmitCart={async (cart) => {
              const inv = await newInvoice({ customer_id: mode === 'customer' ? cid : null, guest_name: mode === 'customer' ? null : (guest.trim() || 'زبون عابر') });
              await addProducts(inv.id, cart);
              openCo({ invoiceId: inv.id });
            }} />}
      {billingUi}
    </div>
  );
}
