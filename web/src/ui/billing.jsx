// شاشة الحساب والدفع، الإيصال، سداد الدين، شحن الرصيد
import { h } from 'preact';
import { useState, useMemo } from 'preact/hooks';
import { Modal, Field, Money, NumIn, Icon, toast, Seg, useNow } from './kit';
import { initials } from '../lib/util';
import { get, can, settings, S } from '../lib/store';
import { money, r2, num, fmtDateTime, waLink, fmtDur } from '../lib/util';
import { invoiceTotals, autoDiscounts, findCode, discountValue, customerWallet, customerDebt, METHOD_LABEL } from '../lib/logic';
import { checkout, previewSessionLine, payDebt, topup, withdraw } from '../lib/actions';

export const providers = (m) => (m === 'bank' ? settings().bank_providers : settings().wallet_providers) || [];

const METHODS = [['cash', 'كاش', 'cash'], ['bank', 'تطبيق بنكي', 'card'], ['ewallet', 'محفظة إلكترونية', 'card'], ['wallet', 'رصيد العميل', 'wallet']];

// مبالغ نقدية سريعة: المطلوب بالضبط ثم أقرب فئات الشيكل
const quickCash = (due) => {
  if (!(due > 0)) return [];
  const out = [due];
  for (const step of [5, 10, 20, 50, 100, 200]) { const v = Math.ceil(due / step) * step; if (v > due && !out.includes(v)) out.push(v); }
  return out.slice(0, 5);
};

function PayPanel({ pays, setPays, wallet, due, nonCash }) {
  const methods = METHODS.filter(([m]) => m !== 'wallet' || wallet > 0);
  const others = (m) => Object.entries(pays).filter(([k]) => k !== m).reduce((t, [k, p]) => t + (k === 'cash' && p.auto ? 0 : num(p.amount)), 0);
  const pick = (m) => {
    if (pays[m]) return;
    let v = Math.max(0, r2(due - others(m)));
    if (m === 'wallet') v = Math.min(v, wallet);
    const next = { ...pays, [m]: { amount: String(v) } };
    if (m !== 'cash' && next.cash?.auto) delete next.cash; // اختيار طريقة أخرى يلغي الكاش التلقائي
    setPays(next);
  };
  const set = (m, k, v) => setPays({ ...pays, [m]: { ...(pays[m] || {}), [k]: v, ...(k === 'amount' ? { auto: false } : {}) } });
  const drop = (m) => { const n = { ...pays }; delete n[m]; setPays(n); };
  const cashShown = (p) => (p.auto ? String(Math.max(0, r2(due - nonCash))) : p.amount);
  return (
    <div class="stack" style="gap:10px">
      <div class="paytiles">{methods.map(([m, l, i]) => (
        <button type="button" key={m} class={`paytile ${pays[m] ? 'on' : ''}`} onClick={() => pick(m)} aria-pressed={!!pays[m]}>
          <Icon n={i} /><span>{l}</span>{m === 'wallet' && <small>متاح <Money v={wallet} /></small>}
        </button>))}</div>
      {METHODS.filter(([m]) => pays[m]).map(([m, l]) => (
        <div class="payline" key={m}>
          <div class="head"><b>{l}</b>
            <button class="btn icon sm ghost" onClick={() => drop(m)} aria-label={`إزالة ${l}`}><Icon n="x" /></button></div>
          <NumIn class="amt" value={m === 'cash' ? cashShown(pays[m]) : pays[m].amount} placeholder="0" onInput={v => set(m, 'amount', v)} aria-label={`مبلغ ${l}`} />
          {m === 'cash' && <div class="quick">{quickCash(Math.max(0, r2(due - nonCash))).map(v =>
            <button type="button" key={v} onClick={() => set('cash', 'amount', String(v))}>{money(v)}</button>)}</div>}
          {(m === 'bank' || m === 'ewallet') && <div class="grid2">
            <select value={pays[m].provider || ''} onChange={e => set(m, 'provider', e.target.value)} aria-label="الجهة">
              <option value="">— الجهة —</option>{providers(m).map(p => <option key={p}>{p}</option>)}
            </select>
            <input placeholder="رقم الحركة (اختياري)" value={pays[m].reference || ''} onInput={e => set(m, 'reference', e.target.value)} />
          </div>}
        </div>))}
    </div>
  );
}

export function Checkout({ invoiceId, sessionId, onClose, onDone }) {
  useNow(1000);
  const inv = get('invoices', invoiceId);
  const session = sessionId && get('sessions', sessionId);
  const cust = inv?.customer_id && get('customers', inv.customer_id);
  const [frozen] = useState(() => Date.now());
  const preview = session ? previewSessionLine(session, frozen) : null;
  const base = invoiceTotals(invoiceId);
  const lines = preview ? [...base.lines, preview.line] : base.lines;
  const autosAll = useMemo(() => autoDiscounts(cust, session?.started_at).filter(d => !lines.some(l => l.ref_id === d.id)), [invoiceId]);
  const autos = autosAll.filter(d => discountValue(d, lines) > 0);
  const [picked, setPicked] = useState(() => new Set(autosAll.map(d => d.id)));
  const [code, setCode] = useState('');
  const codeD = findCode(code);
  const [manual, setManual] = useState({ type: 'fixed', value: '' });
  const [pays, setPays] = useState({ cash: { amount: '', auto: true } });
  const [changeToWallet, setCTW] = useState(false);
  const [busy, setBusy] = useState(false);

  const discounts = [
    ...autos.filter(d => picked.has(d.id)).map(d => ({ ref_id: d.id, description: `خصم: ${d.name}`, amount: discountValue(d, lines) })),
    ...(codeD && !autos.some(a => a.id === codeD.id) ? [{ ref_id: codeD.id, description: `كود ${codeD.code}`, amount: discountValue(codeD, lines) }] : []),
  ].filter(d => d.amount > 0);
  const gross = r2(lines.reduce((t, l) => t + Number(l.amount), 0));
  if (num(manual.value) > 0) {
    const a = manual.type === 'percent' ? r2(Math.max(0, gross) * num(manual.value) / 100) : num(manual.value);
    discounts.push({ ref_id: null, description: 'خصم يدوي', amount: r2(a) });
  }
  const discTotal = r2(discounts.reduce((t, d) => t + d.amount, 0));
  const total = r2(Math.max(0, gross - discTotal));
  const alreadyPaid = base.paid;
  const due = r2(Math.max(0, total - alreadyPaid));
  const wallet = cust ? customerWallet(cust.id) : 0;
  const nonCash = r2(['bank', 'ewallet', 'wallet'].reduce((t, m) => t + num(pays[m]?.amount), 0));
  const cash = pays.cash ? (pays.cash.auto ? Math.max(0, r2(due - nonCash)) : num(pays.cash.amount)) : 0;
  const cashApplied = r2(Math.max(0, Math.min(cash, due - nonCash)));
  const change = r2(cash - cashApplied);
  const paidNow = r2(nonCash + cashApplied);
  const remaining = r2(due - paidNow);
  const overNonCash = nonCash > due + 0.001;
  const walletOver = num(pays.wallet?.amount) > wallet + 0.001;
  const debtNeedsCustomer = remaining > 0.001 && !cust;
  const prevDebt = cust ? customerDebt(cust.id) : 0;

  const finish = async () => {
    if (overNonCash) return toast('المبالغ غير النقدية أكبر من المطلوب', 'bad');
    if (walletOver) return toast('رصيد العميل لا يكفي', 'bad');
    if (debtNeedsCustomer) return toast('لا يمكن تسجيل دين على زبون عابر، أكمل الدفع أو اختر عميلًا', 'bad');
    setBusy(true);
    try {
      const payments = [
        ...['bank', 'ewallet', 'wallet'].map(m => ({ method: m, amount: num(pays[m]?.amount), provider: pays[m]?.provider, reference: pays[m]?.reference })),
        { method: 'cash', amount: cashApplied },
      ];
      await checkout({ invoice: inv, session, quote: preview?.q, discounts, payments, change, changeToWallet });
      onDone?.({ invoiceId, change: changeToWallet ? 0 : change });
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };
  if (!inv) return null;
  const label = remaining > 0.001 ? `حفظ · دين ${money(remaining)}` : change > 0 && !changeToWallet ? `تأكيد · باقي ${money(change)}` : 'تأكيد الدفع';
  return (
    <Modal title={session ? 'إنهاء الجلسة والحساب' : 'الحساب'} onClose={onClose} wide
      footer={<>
        <button class="btn" onClick={onClose}>رجوع</button>
        <button class="btn pri" disabled={busy || overNonCash || walletOver || debtNeedsCustomer} onClick={finish}><Icon n="check" />{label}</button></>}>
      <div class="grid2">
        <div class="stack">
          <div class="card flat stack" style="gap:10px">
            <div class="row between nowrap">
              <div class="row nowrap"><div class="avatar">{initials(cust ? cust.name : (inv.guest_name || 'ز'))}</div>
                <div><b>{cust ? cust.name : (inv.guest_name || 'زبون عابر')}</b><div class="small muted num">#{inv.number}</div></div></div>
              {session && <div style="text-align:end"><div class="sumhead"><span class="big num">{fmtDur(preview.q.minutes)}</span></div>
                <div class="small muted">محسوبة {Math.round(preview.q.billed)} د</div></div>}
            </div>
            {session && preview.q.label && <span class="chip pri" style="justify-self:start">{preview.q.label}</span>}
            <div class="lines">
              {lines.map(l => <div class="line" key={l.id}><span>{l.description}{l.qty > 1 && <span class="muted num"> ×{l.qty}</span>}</span><Money v={l.amount} /></div>)}
              {discounts.map((d, i) => <div class="line" key={'d' + i} style="color:var(--ok)"><span>{d.description}</span><Money v={-d.amount} /></div>)}
            </div>
            <div class="total"><span>الإجمالي</span><Money v={total} /></div>
            {alreadyPaid > 0 && <div class="row between small muted"><span>مدفوع مسبقًا</span><Money v={alreadyPaid} /></div>}
            {prevDebt > 0 && <div class="alert bad small"><Icon n="alert" />على العميل دين سابق <b><Money v={prevDebt} /></b> — يُحصَّل من ملفه</div>}
          </div>
          {autos.length > 0 && <div class="row">{autos.map(d => {
            const on = picked.has(d.id);
            return <button type="button" key={d.id} class={`toggle-chip ${on ? 'on' : ''}`} aria-pressed={on}
              onClick={() => { const n = new Set(picked); on ? n.delete(d.id) : n.add(d.id); setPicked(n); }}>
              {on && <Icon n="check" />}{d.name} · {d.type === 'percent' ? `${Number(d.value)}%` : money(d.value)}</button>;
          })}</div>}
          <details class="more" open={!!code || num(manual.value) > 0}>
            <summary>+ كود خصم{can('discounts.apply') ? ' أو خصم يدوي' : ''}</summary>
            <div class="stack" style="gap:8px">
              <input value={code} placeholder="كود الخصم، مثل EXAM10" onInput={e => setCode(e.target.value)} aria-label="كود الخصم" />
              {code && !codeD && <small class="muted">الكود غير صالح</small>}
              {can('discounts.apply') && <div class="row nowrap">
                <NumIn value={manual.value} placeholder="خصم يدوي" onInput={v => setManual({ ...manual, value: v })} aria-label="خصم يدوي" />
                <div style="width:120px;flex:none"><Seg value={manual.type} onChange={t => setManual({ ...manual, type: t })} options={[['fixed', '₪'], ['percent', '%']]} /></div>
              </div>}
            </div>
          </details>
        </div>
        <div class="stack">
          <div class="kpi hero row between nowrap"><span class="k" style="font-size:15px">المطلوب الآن</span><span class="v" style="margin:0"><Money v={due} /></span></div>
          {due > 0 && <PayPanel pays={pays} setPays={setPays} wallet={wallet} due={due} nonCash={nonCash} />}
          {overNonCash && <div class="alert bad"><Icon n="alert" />المبالغ غير النقدية أكبر من المطلوب</div>}
          {change > 0 && <div class="card flat stack" style="gap:8px">
            <div class="row between"><b>الباقي للعميل</b><b><Money v={change} /></b></div>
            {cust ? <Seg value={changeToWallet ? 'w' : 'r'} onChange={v => setCTW(v === 'w')} options={[['r', 'إرجاع نقدًا'], ['w', 'إضافة لرصيده']]} />
              : <small class="muted">أرجع الباقي نقدًا للزبون</small>}
          </div>}
          {remaining > 0.001 && <div class={`alert ${cust ? '' : 'bad'}`}><Icon n="alert" />
            {cust ? <span>سيُسجَّل <b><Money v={remaining} /></b> دينًا على {cust.name}</span> : 'المبلغ غير مكتمل — الدين يتطلب عميلًا مسجّلًا'}</div>}
        </div>
      </div>
    </Modal>
  );
}

export function receiptText(invoiceId) {
  const inv = get('invoices', invoiceId); const t = invoiceTotals(invoiceId);
  const sp = get('spaces', S.meta.space_id); const cust = inv.customer_id && get('customers', inv.customer_id);
  const out = [`${sp?.name || ''} — فاتورة #${inv.number}`, fmtDateTime(inv.closed_at || inv.opened_at)];
  if (cust) out.push(`العميل: ${cust.name}`);
  out.push('', ...t.lines.map(l => `• ${l.description}${l.qty > 1 ? ` ×${l.qty}` : ''}: ${money(l.amount)}`), '');
  out.push(`الإجمالي: ${money(t.total)}`, `المدفوع: ${money(t.paid)}`);
  if (t.balance > 0) out.push(`المتبقي (دين): ${money(t.balance)}`);
  if (settings().receipt_footer) out.push('', settings().receipt_footer);
  return out.join('\n');
}

export function Receipt({ invoiceId, change, onClose, title = 'تم الحفظ' }) {
  const inv = get('invoices', invoiceId); if (!inv) return null;
  const t = invoiceTotals(invoiceId);
  const sp = get('spaces', S.meta.space_id); const cust = inv.customer_id && get('customers', inv.customer_id);
  const pays = (S.tables.payments && [...S.tables.payments.values()].filter(p => p.invoice_id === invoiceId && !p.voided)) || [];
  const text = receiptText(invoiceId);
  return (
    <Modal title={title} onClose={onClose} footer={<>
      {cust?.phone && <a class="btn soft" href={waLink(cust.phone, text)} target="_blank" rel="noopener"><Icon n="msg" />واتساب</a>}
      <button class="btn" onClick={async () => { try { await navigator.clipboard.writeText(text); toast('تم النسخ', 'ok'); } catch { toast('تعذّر النسخ', 'bad'); } }}>نسخ</button>
      <button class="btn" onClick={() => { try { window.print(); } catch { toast('الطباعة غير متاحة هنا', 'bad'); } }}><Icon n="print" />طباعة</button>
      <button class="btn pri" onClick={onClose}>تم</button></>}>
      {change > 0 && <div class="alert" style="margin-bottom:12px"><Icon n="cash" />أرجع للعميل <b><Money v={change} /></b></div>}
      <div class="receipt">
        <div style="text-align:center;margin-bottom:8px"><b style="font-size:17px">{sp?.name}</b><div class="small">{fmtDateTime(inv.closed_at || inv.opened_at)} · <span class="num">#{inv.number}</span></div>
          {cust && <div class="small">{cust.name}</div>}</div>
        <div class="lines">{t.lines.map(l => <div class="line" key={l.id}><span>{l.description}{l.qty > 1 && ` ×${l.qty}`}</span><Money v={l.amount} /></div>)}</div>
        <div class="total"><span>الإجمالي</span><Money v={t.total} /></div>
        {pays.filter(p => p.kind === 'payment').map(p => <div class="row between small" key={p.id}><span>{METHOD_LABEL[p.method]}{p.provider ? ` (${p.provider})` : ''}</span><Money v={p.amount} /></div>)}
        {t.balance > 0 && <div class="row between" style="color:#b33;font-weight:600"><span>المتبقي دين</span><Money v={t.balance} /></div>}
        {settings().receipt_footer && <div class="small" style="text-align:center;margin-top:10px">{settings().receipt_footer}</div>}
      </div>
    </Modal>
  );
}

export function MoneyAction({ customer, mode, onClose }) {
  // mode: 'debt' | 'topup' | 'withdraw'
  const debt = customerDebt(customer.id), wallet = customerWallet(customer.id);
  const [amount, setAmount] = useState(mode === 'debt' ? String(debt) : '');
  const [method, setMethod] = useState('cash');
  const [provider, setProvider] = useState('');
  const [ref, setRef] = useState('');
  const title = mode === 'debt' ? 'سداد دين' : mode === 'topup' ? 'شحن رصيد' : 'سحب من الرصيد';
  const go = async () => {
    const a = num(amount);
    if (!(a > 0)) return toast('أدخل مبلغًا صحيحًا', 'bad');
    if (mode === 'withdraw' && a > wallet) return toast('الرصيد لا يكفي', 'bad');
    if (mode === 'debt' && method === 'wallet' && a > wallet) return toast('الرصيد لا يكفي', 'bad');
    if (mode === 'debt') { const left = await payDebt(customer.id, a, method, provider, ref); toast(left > 0 ? `سُدّد الدين وأُضيف ${money(left)} للرصيد` : 'تم تسجيل السداد', 'ok'); }
    else if (mode === 'topup') { await topup(customer.id, a, method, provider, ref); toast('تم شحن الرصيد', 'ok'); }
    else { await withdraw(customer.id, a); toast('تم السحب، سلّم المبلغ نقدًا', 'ok'); }
    onClose();
  };
  return (
    <Modal title={`${title} — ${customer.name}`} onClose={onClose} footer={<><button class="btn" onClick={onClose}>إلغاء</button><button class="btn pri" onClick={go}>تأكيد</button></>}>
      <div class="stack">
        <div class="row">{debt > 0 && <span class="chip bad">الدين <Money v={debt} /></span>}<span class="chip ok">الرصيد <Money v={wallet} /></span></div>
        <Field label="المبلغ (₪)"><NumIn value={amount} onInput={setAmount} autoFocus /></Field>
        {mode !== 'withdraw' && <Field label="طريقة الدفع"><Seg value={method} onChange={setMethod} options={[['cash', 'كاش'], ['bank', 'تطبيق بنكي'], ['ewallet', 'محفظة'], ...(mode === 'debt' && wallet > 0 ? [['wallet', 'الرصيد']] : [])]} /></Field>}
        {(method === 'bank' || method === 'ewallet') && mode !== 'withdraw' && <div class="grid2">
          <select value={provider} onChange={e => setProvider(e.target.value)}><option value="">— الجهة —</option>{providers(method).map(p => <option key={p}>{p}</option>)}</select>
          <input placeholder="رقم الحركة" value={ref} onInput={e => setRef(e.target.value)} />
        </div>}
      </div>
    </Modal>
  );
}
