// الفواتير: قائمة بكل فواتير الفرع مع البحث والتصفية، وتفاصيل الفاتورة، وإعادة الإيصال، وتحصيل المتبقي، والإلغاء
import { h } from 'preact';
import { useState } from 'preact/hooks';
import { useStore, Icon, Modal, Field, Money, NumIn, Empty, toast, Seg, confirmBox } from './kit';
import { useBilling } from './front';
import { Receipt, providers } from './billing';
import { S, live, get, can, currentBranch } from '../lib/store';
import { money, r2, num, sum, norm, fmtDateTime, fmtTime, fmtDate, startOfDay, waLink } from '../lib/util';
import { invoiceIndex, invoiceTotals, invoiceState, invPayments, rangeOf, customerWallet, METHOD_LABEL } from '../lib/logic';
import { collectInvoice, voidInvoice } from '../lib/actions';

const PERIODS = [['today', 'اليوم'], ['yesterday', 'أمس'], ['week', '7 أيام'], ['30', '30 يومًا'], ['all', 'الكل']];
const STATES = [['all', 'الكل'], ['open', 'مفتوحة'], ['paid', 'مدفوعة'], ['debt', 'عليها دين'], ['void', 'ملغاة']];
const KIND_ICON = { session: 'clock', product: 'cup', service: 'bolt', room: 'door', locker: 'lock', membership: 'card', discount: 'coins', other: 'receipt' };
const whoName = (inv) => get('customers', inv.customer_id)?.name || inv.guest_name || 'زبون عابر';
const staffName = (id) => (id && get('staff', id)?.full_name) || '';
const activeSessionOf = (invId) => live('sessions').find(s => s.invoice_id === invId && (s.status === 'active' || s.status === 'paused'));

export function Invoices() {
  useStore();
  const b = currentBranch();
  const [period, setPeriod] = useState('today');
  const [st, setSt] = useState('all');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(null);
  const [openCo, billingUi] = useBilling();
  const idx = invoiceIndex();
  const [from, to] = period === 'all' ? [null, null] : rangeOf(period);
  const at = (i) => i.closed_at || i.opened_at || i.created_at;
  const nq = norm(q);
  const base = live('invoices').filter(i => i.branch_id === b?.id)
    .filter(i => !from || i.status === 'open' || (new Date(at(i)) >= from && new Date(at(i)) < to))
    .map(i => { const t = idx.totals(i.id); return { i, t, s: invoiceState(i, t) }; })
    .filter(x => x.t.lines.length > 0 || x.i.status !== 'void');
  const rows = base
    .filter(x => st === 'all' || x.s[0] === st)
    .filter(x => !nq || norm(`${x.i.number} ${whoName(x.i)} ${get('customers', x.i.customer_id)?.phone || ''}`).includes(nq))
    .sort((a, x) => (at(x.i) || '').localeCompare(at(a.i) || ''));
  const counted = rows.filter(x => x.s[0] !== 'void');
  const count = (k) => base.filter(x => x.s[0] === k).length;
  const PAGE = 150;
  const [limit, setLimit] = useState(PAGE);
  return (
    <div class="stack" style="gap:14px">
      <div class="row between"><h1>الفواتير</h1><span class="small muted">{b?.name}</span></div>
      <Seg value={period} onChange={(v) => { setPeriod(v); setLimit(PAGE); }} options={PERIODS} />
      <div class="search"><Icon n="search" /><input value={q} onInput={e => setQ(e.target.value)} placeholder="رقم الفاتورة أو اسم العميل أو الجوال…" /></div>
      <div class="tabs">{STATES.map(([k, l]) => <button key={k} class={st === k ? 'on' : ''} onClick={() => setSt(k)}>
        {l}{k !== 'all' && count(k) > 0 && <span class="chip" style="margin-inline-start:6px;padding:0 7px">{count(k)}</span>}</button>)}</div>
      <div class="kpis k3">
        <div class="kpi"><div class="k">عدد الفواتير</div><div class="v num">{counted.length}</div></div>
        <div class="kpi"><div class="k">الإجمالي</div><div class="v"><Money v={r2(sum(counted, x => x.t.total))} /></div></div>
        <div class="kpi"><div class="k">غير المحصّل</div><div class="v" style={sum(counted, x => Math.max(0, x.t.balance)) > 0 ? 'color:var(--red)' : ''}><Money v={r2(sum(counted, x => Math.max(0, x.t.balance)))} /></div></div>
      </div>
      {rows.length ? <div class="card tight"><div class="list">{rows.slice(0, limit).map(({ i, t, s }) => (
        <button class="li inv-row" key={i.id} onClick={() => setOpen(i.id)}>
          <div class="avatar" aria-hidden="true"><Icon n={KIND_ICON[t.lines.find(l => l.kind !== 'discount')?.kind] || 'receipt'} /></div>
          <div class="grow" style="min-width:0">
            <div class="t">{whoName(i)} <span class="num muted" style="font-weight:400;margin-inline-start:6px">#{i.number}</span></div>
            <div class="s ellipsis">{t.lines.filter(l => l.kind !== 'discount').map(l => l.description).join('، ') || (i.status === 'open' && activeSessionOf(i.id) ? 'جلسة جارية' : 'بدون بنود')}</div>
            <div class="s">{period === 'today' || period === 'yesterday' ? <bdi>{fmtTime(at(i))}</bdi> : fmtDateTime(at(i))}
              {idx.pays(i.id).filter(p => p.kind === 'payment').length > 0 && ` · ${[...new Set(idx.pays(i.id).filter(p => p.kind === 'payment').map(p => METHOD_LABEL[p.method]))].join(' + ')}`}</div>
          </div>
          <div class="inv-end"><b style={s[0] === 'void' ? 'text-decoration:line-through;opacity:.6' : ''}><Money v={t.total} /></b><span class={`chip ${s[2]}`}>{s[1]}</span></div>
        </button>))}</div>
        {rows.length > limit && <button class="btn block ghost" onClick={() => setLimit(limit + PAGE)}>عرض المزيد ({rows.length - limit})</button>}
      </div> : <Empty icon="receipt">{q || st !== 'all' ? 'لا توجد فواتير مطابقة' : 'لا توجد فواتير في هذه الفترة'}</Empty>}
      {period === 'all' && <div class="small muted">يعرض الجهاز فواتير آخر 45 يومًا، إضافة لكل الفواتير المفتوحة وغير المسددة.</div>}
      {open && <InvoiceDetail id={open} onClose={() => setOpen(null)} openCo={openCo} />}
      {billingUi}
    </div>
  );
}

export function InvoiceDetail({ id, onClose, openCo }) {
  useStore();
  const inv = get('invoices', id);
  const [receipt, setReceipt] = useState(false);
  const [collect, setCollect] = useState(false);
  const [voiding, setVoiding] = useState(false);
  if (!inv) return null;
  const t = invoiceTotals(id);
  const s = invoiceState(inv, t);
  const pays = invPayments(id).filter(p => p.kind === 'payment' || p.kind === 'refund').sort((a, x) => (a.created_at || '').localeCompare(x.created_at || ''));
  const cust = inv.customer_id && get('customers', inv.customer_id);
  const sess = activeSessionOf(id);
  const branch = get('branches', inv.branch_id);
  const canVoid = can('billing.void') && inv.status !== 'void' && !sess && (t.paid <= 0.001 || can('payments.refund'));
  return (
    <Modal title={`فاتورة #${inv.number}`} onClose={onClose} wide footer={<>
      <button class="btn" onClick={onClose}>إغلاق</button>
      {inv.status === 'open' && openCo && (can('payments.collect') || can('sessions.manage')) &&
        <button class="btn pri" onClick={() => { onClose(); openCo({ invoiceId: id, sessionId: sess?.id }); }}><Icon n="check" />{sess ? 'إنهاء الجلسة والحساب' : 'إكمال الحساب'}</button>}
      {inv.status === 'closed' && t.balance > 0.001 && can('payments.collect') && <button class="btn pri" onClick={() => setCollect(true)}><Icon n="cash" />تحصيل <Money v={t.balance} /></button>}
      {inv.status !== 'open' && <button class="btn" onClick={() => setReceipt(true)}><Icon n="print" />الإيصال</button>}
    </>}>
      <div class="stack" style="gap:14px">
        <div class="row" style="gap:8px;flex-wrap:wrap"><span class={`chip ${s[2]}`}>{s[1]}</span>{branch && <span class="chip">{branch.name}</span>}</div>
        <div class="sumhead">
          <div><b style="font-size:17px">{cust ? cust.name : inv.guest_name || 'زبون عابر'}</b>
            {cust?.phone && <div class="small muted num">{cust.phone}</div>}</div>
          {cust?.phone && <a class="btn sm soft" href={waLink(cust.phone, `مرحبًا ${cust.name}`)} target="_blank" rel="noopener"><Icon n="msg" />واتساب</a>}
        </div>
        <div class="small muted">
          فُتحت {fmtDateTime(inv.opened_at)}{staffName(inv.created_by) ? ` · ${staffName(inv.created_by)}` : ''}
          {inv.closed_at && <><br />أُغلقت {fmtDateTime(inv.closed_at)}{staffName(inv.closed_by) ? ` · ${staffName(inv.closed_by)}` : ''}</>}
        </div>
        {sess && <div class="alert info"><Icon n="clock" />عليها جلسة {sess.status === 'paused' ? 'متوقفة' : 'جارية'} منذ <bdi>{fmtTime(sess.started_at)}</bdi>{sess.seat ? ` · مقعد ${sess.seat}` : ''}. يُضاف وقت الجلسة عند إنهائها.</div>}

        <div class="receipt" style="margin:0">
          {t.lines.length ? <div class="lines">{t.lines.map(l => <div class="line" key={l.id}>
            <span>{l.description}{l.qty > 1 && <span class="muted"> ×{l.qty}</span>}</span><Money v={l.amount} /></div>)}</div>
            : <div class="small muted">لا توجد بنود بعد</div>}
          {t.discount > 0 && <div class="row between small"><span>قبل الخصم</span><Money v={t.subtotal} /></div>}
          <div class="total"><span>الإجمالي</span><Money v={t.total} /></div>
          <div class="row between small"><span>المدفوع</span><Money v={t.paid} /></div>
          {inv.status !== 'void' && t.balance > 0.001 && <div class="row between" style="color:var(--red);font-weight:600"><span>{inv.status === 'open' ? 'المطلوب' : 'المتبقي دين'}</span><Money v={t.balance} /></div>}
        </div>

        {pays.length > 0 && <div class="stack" style="gap:6px"><h3>الدفعات</h3>
          <div class="list">{pays.map(p => <div class="li" key={p.id} style="cursor:default">
            <div class="grow"><div class="t">{p.kind === 'refund' ? 'استرداد · ' : ''}{METHOD_LABEL[p.method] || p.method}{p.provider ? ` (${p.provider})` : ''}</div>
              <div class="s">{fmtDateTime(p.created_at)}{staffName(p.created_by) ? ` · ${staffName(p.created_by)}` : ''}{p.reference ? <> · <span class="num">{p.reference}</span></> : ''}{p.note ? ` · ${p.note}` : ''}</div></div>
            <b style={p.kind === 'refund' ? 'color:var(--red)' : ''}>{p.kind === 'refund' ? '−' : ''}<Money v={p.amount} /></b></div>)}</div></div>}

        {inv.note && <div class="alert"><Icon n="edit" />{inv.note}</div>}
        {canVoid && <details class="more"><summary class="danger-text">إلغاء الفاتورة</summary>
          <div class="stack" style="margin-top:10px">
            <div class="small muted">{t.paid > 0.001 ? `سيُسجَّل استرداد ${money(t.paid)} للعميل، وتُستبعد الفاتورة من الإيرادات.` : 'تُستبعد الفاتورة من الإيرادات والديون.'}{t.lines.some(l => l.product_id) ? ' وتعود منتجاتها للمخزون.' : ''}</div>
            <button class="btn danger" onClick={() => setVoiding(true)}><Icon n="trash" />إلغاء الفاتورة #{inv.number}</button></div></details>}
        {!canVoid && sess && can('billing.void') && <div class="small muted">لإلغاء هذه الفاتورة ألغِ الجلسة أولًا من شاشة الاستقبال.</div>}
      </div>
      {receipt && <Receipt invoiceId={id} title={`إيصال #${inv.number}`} onClose={() => setReceipt(false)} />}
      {collect && <CollectInvoice inv={inv} balance={t.balance} onClose={() => setCollect(false)} />}
      {voiding && <VoidInvoice inv={inv} paid={t.paid} onClose={() => setVoiding(false)} />}
    </Modal>
  );
}

function CollectInvoice({ inv, balance, onClose }) {
  const wallet = inv.customer_id ? customerWallet(inv.customer_id) : 0;
  const [amount, setAmount] = useState(String(balance));
  const [method, setMethod] = useState('cash');
  const [provider, setProvider] = useState('');
  const [ref, setRef] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    const a = num(amount);
    if (!(a > 0)) return toast('أدخل مبلغًا صحيحًا', 'bad');
    if (method === 'wallet' && a > wallet + 0.001) return toast('رصيد العميل لا يكفي', 'bad');
    setBusy(true);
    try {
      const done = await collectInvoice(inv, a, method, provider, ref);
      toast(a > balance + 0.001 ? `حُصّل ${money(done)} فقط (المتبقي على الفاتورة)` : 'تم تسجيل التحصيل', 'ok'); onClose();
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };
  return (
    <Modal title={`تحصيل متبقي #${inv.number}`} onClose={onClose} footer={<><button class="btn" onClick={onClose}>إلغاء</button>
      <button class="btn pri" disabled={busy} onClick={go}>تأكيد · <Money v={Math.min(num(amount), balance)} /></button></>}>
      <div class="stack">
        <div class="row"><span class="chip bad">المتبقي <Money v={balance} /></span>{wallet > 0 && <span class="chip ok">رصيد العميل <Money v={wallet} /></span>}</div>
        <Field label="المبلغ (₪)"><NumIn class="amt" value={amount} onInput={setAmount} /></Field>
        <Field label="طريقة الدفع"><Seg value={method} onChange={setMethod} options={[['cash', 'كاش'], ['bank', 'تطبيق بنكي'], ['ewallet', 'محفظة'], ...(wallet > 0 ? [['wallet', 'الرصيد']] : [])]} /></Field>
        {(method === 'bank' || method === 'ewallet') && <div class="grid2">
          <select value={provider} onChange={e => setProvider(e.target.value)} aria-label="الجهة"><option value="">— الجهة —</option>{providers(method).map(p => <option key={p}>{p}</option>)}</select>
          <input placeholder="رقم الحركة (اختياري)" value={ref} onInput={e => setRef(e.target.value)} />
        </div>}
      </div>
    </Modal>
  );
}

function VoidInvoice({ inv, paid, onClose }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const pays = invPayments(inv.id).filter(p => p.kind === 'payment');
  return (
    <Modal title={`إلغاء الفاتورة #${inv.number}`} onClose={onClose} footer={<><button class="btn" onClick={onClose}>رجوع</button>
      <button class="btn danger" disabled={busy} onClick={async () => {
        setBusy(true);
        try { await voidInvoice(inv, reason.trim()); toast(paid > 0.001 ? `أُلغيت الفاتورة — أرجع ${money(paid - sum(pays.filter(p => p.method === 'wallet'), p => p.amount))} للعميل` : 'أُلغيت الفاتورة', 'ok'); onClose(); }
        catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
      }}>تأكيد الإلغاء</button></>}>
      <div class="stack">
        {paid > 0.001 ? <div class="alert bad"><Icon n="alert" /><div>
          سيُسجَّل استرداد لما دُفع:
          {pays.map(p => <div key={p.id}>• {METHOD_LABEL[p.method]}: <Money v={p.amount} />{p.method === 'wallet' ? ' (يعود لرصيد العميل)' : ' (تسلّمه للعميل)'}</div>)}
        </div></div> : <div class="alert"><Icon n="alert" />لم يُدفع شيء على هذه الفاتورة.</div>}
        <Field label="سبب الإلغاء (اختياري)"><input value={reason} onInput={e => setReason(e.target.value)} placeholder="مثال: خطأ في التسجيل" /></Field>
        <div class="small muted">لا يمكن التراجع عن الإلغاء، ويُسجّل في سجل العمليات.</div>
      </div>
    </Modal>
  );
}
