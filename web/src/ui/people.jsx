// العملاء والاشتراكات
import { h } from 'preact';
import { useState } from 'preact/hooks';
import { useStore, Icon, Modal, Field, Money, Empty, CustomerPicker, toast, Seg, Opt } from './kit';
import { useBilling, StartSession } from './front';
import { MoneyAction, receiptText } from './billing';
import { InvoiceDetail } from './invoices';
import { tpl, fill, spaceName } from '../lib/alerts';
import { live, get, can, save, modOn, all } from '../lib/store';
import { norm, initials, fmtDate, fmtDateY, money, waLink, custCode, toLatin, ymd, fmtDur } from '../lib/util';
import {
  customerDebt, customerWallet, customerOpenSession, customerMemberships, customerVisits, invoiceTotals,
  membershipStatus, debtInvoices,
} from '../lib/logic';
import { sellMembership } from '../lib/actions';

export function Customers() {
  useStore();
  const [q, setQ] = useState('');
  const [f, setF] = useState('all');
  const [open, setOpen] = useState(null);
  const [adding, setAdding] = useState(false);
  const nq = norm(q);
  const rows = live('customers').map(c => ({
    c, debt: customerDebt(c.id), wallet: customerWallet(c.id), inside: !!customerOpenSession(c.id),
    mem: modOn('memberships') && customerMemberships(c.id).some(x => x.st.valid),
  }));
  const shown = rows.filter(r => (!nq || norm(r.c.name).includes(nq) || norm(r.c.phone || '').includes(nq) || norm(r.c.code || '').includes(nq))
    && (f === 'all' || (f === 'debt' && r.debt > 0) || (f === 'wallet' && r.wallet > 0) || (f === 'in' && r.inside) || (f === 'mem' && r.mem)))
    .sort((a, b) => (b.inside - a.inside) || (b.debt - a.debt) || a.c.name.localeCompare(b.c.name, 'ar'));
  const debtTotal = rows.reduce((s, r) => s + r.debt, 0);
  return (
    <div class="stack" style="gap:16px">
      <div class="row between"><h1>العملاء <span class="chip num">{rows.length}</span></h1>
        {can('customers.manage') && <button class="btn pri" onClick={() => setAdding(true)}><Icon n="userplus" />عميل جديد</button>}</div>
      <div class="search"><Icon n="search" /><input value={q} onInput={e => setQ(e.target.value)} placeholder="ابحث بالاسم أو الجوال أو الرمز…" /></div>
      <div class="tabs">
        {[['all', 'الكل'], ['in', 'داخل الآن'], ['debt', `عليهم دين · ${money(debtTotal)}`], ['wallet', 'لديهم رصيد'], ...(modOn('memberships') ? [['mem', 'مشتركون']] : [])]
          .map(([k, l]) => <button key={k} class={f === k ? 'on' : ''} onClick={() => setF(k)}>{l}</button>)}
      </div>
      {shown.length === 0 ? <Empty icon="users">لا يوجد عملاء مطابقون</Empty> :
        <div class="card list">{shown.slice(0, 300).map(({ c, debt, wallet, inside, mem }) => (
          <div class="li" key={c.id} onClick={() => setOpen(c.id)}>
            <div class="avatar">{initials(c.name)}</div>
            <div class="grow"><div class="t">{c.name}</div><div class="s num">{c.phone || '—'} · {c.code}</div></div>
            <div class="row" style="justify-content:flex-end">
              {inside && <span class="chip pri">داخل</span>}{mem && <span class="chip info">مشترك</span>}
              {debt > 0 && <span class="chip bad"><Money v={debt} /></span>}{wallet > 0 && <span class="chip ok">+<Money v={wallet} /></span>}
            </div>
          </div>))}</div>}
      {adding && <CustomerForm onClose={() => setAdding(false)} onSaved={(id) => { setAdding(false); setOpen(id); }} />}
      {open && <CustomerProfile id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

export function CustomerForm({ customer, onClose, onSaved }) {
  const [v, setV] = useState(customer || { name: '', phone: '', birthday: '', notes: '' });
  const go = async () => {
    if (!v.name?.trim()) return toast('الاسم مطلوب', 'bad');
    const phone = toLatin(v.phone || '').replace(/\s/g, '');
    if (phone && live('customers').some(c => c.phone === phone && c.id !== v.id)) return toast('هذا الرقم مسجّل لعميل آخر', 'bad');
    const c = await save('customers', { ...v, name: v.name.trim(), phone, birthday: v.birthday || null, code: v.code || custCode(), tags: v.tags || [] });
    toast('تم الحفظ', 'ok'); onSaved?.(c.id);
  };
  return (
    <Modal title={customer ? 'تعديل العميل' : 'عميل جديد'} onClose={onClose} footer={<><button class="btn" onClick={onClose}>إلغاء</button><button class="btn pri" onClick={go}>حفظ</button></>}>
      <div class="stack">
        <Field label="الاسم الكامل"><input value={v.name} onInput={e => setV({ ...v, name: e.target.value })} autoFocus /></Field>
        <Field label="رقم الجوال" hint="لإرسال الإيصالات والتذكير عبر واتساب"><input inputMode="tel" value={v.phone || ''} placeholder="059xxxxxxx" onInput={e => setV({ ...v, phone: e.target.value })} /></Field>
        <Field label="تاريخ الميلاد (اختياري)"><input type="date" value={v.birthday || ''} onInput={e => setV({ ...v, birthday: e.target.value })} /></Field>
        <Field label="ملاحظات"><textarea value={v.notes || ''} onInput={e => setV({ ...v, notes: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

export function CustomerProfile({ id, onClose }) {
  useStore();
  const c = get('customers', id);
  const [tab, setTab] = useState('overview');
  const [invOpen, setInvOpen] = useState(null);
  const [act, setAct] = useState(null);
  const [edit, setEdit] = useState(false);
  const [sell, setSell] = useState(false);
  const [start, setStart] = useState(false);
  const [openCo, billingUi] = useBilling();
  if (!c) return null;
  const debt = customerDebt(id), wallet = customerWallet(id), open = customerOpenSession(id);
  const visits = customerVisits(id).sort((a, b) => b.ended_at.localeCompare(a.ended_at));
  const mems = customerMemberships(id);
  const invs = all('invoices').filter(i => i.customer_id === id && i.status !== 'void').sort((a, b) => (b.opened_at || '').localeCompare(a.opened_at || ''));
  const remind = fill(tpl('tpl_debt'), { 'الاسم': c.name, 'المبلغ': money(debt), 'المساحة': spaceName() });
  return (
    <Modal title={c.name} wide onClose={onClose}>
      <div class="stack">
        <div class="row between">
          <div class="row"><span class="num muted">{c.phone || 'بدون رقم'}</span><span class="chip">{c.code}</span>{open && <span class="chip pri">داخل الآن</span>}</div>
          {can('customers.manage') && <button class="btn sm ghost" onClick={() => setEdit(true)}><Icon n="edit" />تعديل</button>}
        </div>
        <div class="kpis k3">
          <div class="kpi"><div class="k">الدين</div><div class="v" style={debt > 0 ? 'color:var(--red)' : ''}><Money v={debt} /></div></div>
          <div class="kpi"><div class="k">الرصيد</div><div class="v" style={wallet > 0 ? 'color:var(--ok)' : ''}><Money v={wallet} /></div></div>
          <div class="kpi"><div class="k">الزيارات</div><div class="v num">{visits.length}</div><div class="d muted">{visits[0] ? fmtDate(visits[0].ended_at) : ''}</div></div>
        </div>
        <div class="actions2">
          {!open && modOn('sessions') && can('sessions.manage') && <button class="btn pri" onClick={() => setStart(true)}><Icon n="play" />بدء جلسة</button>}
          {debt > 0 && can('payments.collect') && <button class="btn sun" onClick={() => setAct('debt')}><Icon n="cash" />سداد الدين</button>}
          {can('payments.collect') && <button class="btn" onClick={() => setAct('topup')}><Icon n="wallet" />شحن رصيد</button>}
          {wallet > 0 && can('payments.refund') && <button class="btn" onClick={() => setAct('withdraw')}>سحب من الرصيد</button>}
          {modOn('memberships') && can('memberships.sell') && <button class="btn" onClick={() => setSell(true)}><Icon n="card" />بيع اشتراك</button>}
          {debt > 0 && c.phone && <a class="btn soft" href={waLink(c.phone, remind)} target="_blank" rel="noopener"><Icon n="msg" />تذكير بالدين</a>}
        </div>
        {c.notes && <div class="alert info"><Icon n="edit" />{c.notes}</div>}
        <div class="tabs">{[['overview', 'الاشتراكات'], ['invoices', 'الفواتير'], ['visits', 'الزيارات']].map(([k, l]) => <button key={k} class={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
        {tab === 'overview' && (mems.length ? <div class="stack">{mems.map(({ m, st }) => (
          <div class="card flat tight row between" key={m.id}>
            <div><b>{m.name}</b><div class="small muted">{fmtDateY(m.starts_on)} ← {fmtDateY(m.ends_on)}</div></div>
            <span class={`chip ${st.valid ? 'ok' : 'bad'}`}>{st.valid ? st.label : 'منتهي'}</span>
          </div>))}</div> : <Empty icon="card">لا توجد اشتراكات</Empty>)}
        {tab === 'invoices' && (invs.length ? <div class="scroll"><table class="table">
          <thead><tr><th>التاريخ</th><th>البنود</th><th>الإجمالي</th><th>المتبقي</th></tr></thead>
          <tbody>{invs.slice(0, 60).map(i => { const t = invoiceTotals(i.id); return <tr key={i.id} style="cursor:pointer" onClick={() => setInvOpen(i.id)}>
            <td>{fmtDate(i.closed_at || i.opened_at)}{i.status === 'open' && <span class="chip warn small">مفتوحة</span>}</td>
            <td class="small">{t.lines.map(l => l.description).join('، ').slice(0, 60)}</td>
            <td><Money v={t.total} /></td><td>{t.balance > 0 ? <span style="color:var(--red)"><Money v={t.balance} /></span> : '—'}</td></tr>; })}</tbody>
        </table></div> : <Empty icon="receipt">لا توجد فواتير</Empty>)}
        {tab === 'visits' && (visits.length ? <div class="list">{visits.slice(0, 60).map(s => (
          <div class="li" key={s.id} style="cursor:default"><div class="grow"><div class="t">{fmtDate(s.started_at)}</div><div class="s">{fmtDur(s.billed_minutes || 0)} ساعة</div></div><Money v={s.amount} /></div>))}</div>
          : <Empty icon="clock">لا توجد زيارات بعد</Empty>)}
      </div>
      {act && <MoneyAction customer={c} mode={act} onClose={() => setAct(null)} />}
      {invOpen && <InvoiceDetail id={invOpen} openCo={openCo} onClose={() => setInvOpen(null)} />}
      {edit && <CustomerForm customer={c} onClose={() => setEdit(false)} onSaved={() => setEdit(false)} />}
      {start && <StartSession customerId={id} onClose={() => setStart(false)} />}
      {sell && <SellMembership customerId={id} onClose={() => setSell(false)} onInvoice={(inv) => { setSell(false); openCo({ invoiceId: inv }); }} />}
      {billingUi}
    </Modal>
  );
}

export function SellMembership({ customerId, onClose, onInvoice }) {
  const [cid, setCid] = useState(customerId || null);
  const plans = live('membership_plans').sort((a, b) => (a.sort || 0) - (b.sort || 0));
  const [pid, setPid] = useState(plans[0]?.id);
  const [start, setStart] = useState(ymd());
  const plan = get('membership_plans', pid);
  const desc = (p) => p.kind === 'hours' ? `${p.hours_quota} ساعة خلال ${p.duration_days} يوم` : p.kind === 'visits' ? `${p.visits_quota} زيارة خلال ${p.duration_days} يوم` : `${p.duration_days} يوم${p.window_start ? ` · من ${p.window_start.slice(0, 5)} إلى ${p.window_end?.slice(0, 5)}` : ''}`;
  const go = async () => {
    if (!cid) return toast('اختر العميل', 'bad');
    if (!plan) return toast('اختر الباقة', 'bad');
    const inv = await sellMembership(cid, plan, start);
    onInvoice(inv.id);
  };
  return (
    <Modal title="بيع اشتراك" onClose={onClose} footer={<><button class="btn" onClick={onClose}>إلغاء</button><button class="btn pri" onClick={go}>متابعة للدفع</button></>}>
      <div class="stack">
        {!customerId && <CustomerPicker value={cid} onChange={setCid} autoFocus />}
        {plans.length === 0 ? <Empty icon="card">لا توجد باقات. أضفها من الإعدادات.</Empty> :
          <div class="opts">{plans.map(p => <Opt key={p.id} name="plan" on={pid === p.id} onPick={() => setPid(p.id)} title={p.name} sub={desc(p)} price={money(p.price)} />)}</div>}
        <Field label="تاريخ البدء"><input type="date" value={start} onInput={e => setStart(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

export function Memberships() {
  useStore();
  const [f, setF] = useState('active');
  const [sell, setSell] = useState(false);
  const [openCo, billingUi] = useBilling();
  const [open, setOpen] = useState(null);
  const rows = live('memberships').filter(m => m.status === 'active').map(m => ({ m, st: membershipStatus(m), c: get('customers', m.customer_id) }));
  const shown = rows.filter(r => f === 'all' || (f === 'active' && r.st.valid) || (f === 'soon' && r.st.valid && (r.st.remainingDays <= 5 || r.st.remainingMin < 300 || r.st.remainingVisits <= 1)) || (f === 'ended' && !r.st.valid))
    .sort((a, b) => a.m.ends_on.localeCompare(b.m.ends_on));
  return (
    <div class="stack" style="gap:16px">
      <div class="row between"><h1>الاشتراكات</h1>{can('memberships.sell') && <button class="btn pri" onClick={() => setSell(true)}><Icon n="plus" />بيع اشتراك</button>}</div>
      <div class="tabs">{[['active', 'سارية'], ['soon', 'تنتهي قريبًا'], ['ended', 'منتهية'], ['all', 'الكل']].map(([k, l]) => <button key={k} class={f === k ? 'on' : ''} onClick={() => setF(k)}>{l}</button>)}</div>
      {shown.length === 0 ? <Empty icon="card">لا توجد اشتراكات هنا</Empty> :
        <div class="card list">{shown.map(({ m, st, c }) => (
          <div class="li" key={m.id} onClick={() => setOpen(c?.id)}>
            <div class="avatar">{initials(c?.name || '?')}</div>
            <div class="grow"><div class="t">{c?.name}</div><div class="s">{m.name} · حتى {fmtDate(m.ends_on)}</div></div>
            <span class={`chip ${st.valid ? ((st.remainingDays <= 5) ? 'warn' : 'ok') : 'bad'}`}>{st.valid ? st.label : 'منتهي'}</span>
          </div>))}</div>}
      {sell && <SellMembership onClose={() => setSell(false)} onInvoice={(inv) => { setSell(false); openCo({ invoiceId: inv }); }} />}
      {open && <CustomerProfile id={open} onClose={() => setOpen(null)} />}
      {billingUi}
    </div>
  );
}
