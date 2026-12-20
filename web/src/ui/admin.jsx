// لوحة المالك والتقارير وسجل العمليات
import { h } from 'preact';
import { useState, useEffect } from 'preact/hooks';
import { useStore, Icon, Money, Empty, toast, Modal } from './kit';
import { S, live, get, currentBranch, myBranches, serverReport, serverAudit, can } from '../lib/store';
import { money, r2, sum, fmtDate, fmtDateTime, addDays, startOfDay, ymd, fmtDur, parseYmd, weekday } from '../lib/util';
import { localReport, rangeOf, METHOD_LABEL, KIND_LABEL, openSessions, lowStock } from '../lib/logic';

function useReport(from, to, branchId) {
  const st = useStore();
  const [server, setServer] = useState(null);
  const [err, setErr] = useState(null);
  const key = `${from.getTime()}|${to.getTime()}|${branchId || ''}`;
  useEffect(() => {
    let alive = true; setServer(null); setErr(null);
    if (S.meta.demo || !navigator.onLine) return;
    serverReport(branchId, from, to).then(r => alive && setServer(r)).catch(e => alive && setErr(e.message));
    return () => { alive = false; };
  }, [key, Math.floor(Date.parse(S.meta.last_sync || 0) / 60000)]);
  const local = localReport(from, to, branchId);
  // التقرير المحلي أحدث للعمليات غير المُرسلة؛ تقرير الخادم أشمل للتاريخ القديم
  const r = server && S.outbox.length === 0 ? server : local;
  return { r, source: r === server ? 'server' : 'local', err };
}

const DAYS = ['أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'];
const Bars = ({ data, labels = {}, color }) => {
  const entries = Object.entries(data || {}).filter(([, v]) => Number(v) !== 0).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...entries.map(([, v]) => Math.abs(v)));
  if (!entries.length) return <div class="muted small">لا بيانات</div>;
  return <div class="bars">{entries.map(([k, v]) => <div class="bar" key={k}><span>{labels[k] || k}</span>
    <div class="track"><div class="fill" style={`width:${Math.abs(v) / max * 100}%;${color ? `background:${color}` : ''}`} /></div><Money v={v} /></div>)}</div>;
};

export function Dashboard({ go }) {
  useStore();
  const [branch, setBranch] = useState('');
  const [t0, t1] = rangeOf('today');
  const { r, source } = useReport(t0, t1, branch || null);
  const [w0] = rangeOf('week');
  const week = useReport(w0, t1, branch || null).r;
  const [y0, y1] = rangeOf('yesterday');
  const yest = localReport(y0, y1, branch || null);
  const bs = myBranches();
  const active = openSessions(branch || null).filter(s => s.status === 'active').length;
  const seats = sum(branch ? bs.filter(b => b.id === branch) : bs, b => b.seats);
  // زيارات اليوم = كل الجلسات التي بدأت اليوم (مثل شاشة الاستقبال)، وليس المغلقة فقط
  const myIds = new Set(bs.map(b => b.id));
  const visits = live('sessions').filter(s => s.status !== 'void' && new Date(s.started_at) >= startOfDay() && (branch ? s.branch_id === branch : myIds.has(s.branch_id))).length;
  const days = Array.from({ length: 7 }, (_, i) => ymd(addDays(startOfDay(), i - 6)));
  const dmap = Object.fromEntries((week.daily || []).map(d => [String(d.day).slice(0, 10), Number(d.revenue)]));
  const dmax = Math.max(1, ...days.map(d => dmap[d] || 0));
  const net = r2(week.revenue - week.expenses - (week.cogs || 0));
  const low = lowStock(branch || currentBranch()?.id);
  return (
    <div class="stack" style="gap:16px">
      <div class="row between">
        <div><h1>لوحة المالك</h1><div class="small muted">{source === 'server' ? 'أرقام الخادم لكل الأجهزة' : 'أرقام هذا الجهاز (بدون اتصال أو بانتظار المزامنة)'}</div></div>
        {bs.length > 1 && <select style="width:auto" value={branch} onChange={e => setBranch(e.target.value)}><option value="">كل الفروع</option>{bs.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select>}
      </div>
      <div class="kpis k2">
        <div class="kpi hero"><div class="k">إيراد اليوم</div><div class="v"><Money v={r.revenue} /></div>
          <div class="d">أمس كاملًا: {money(yest.revenue)}</div></div>
        <div class="kpi"><div class="k">المُحصّل اليوم</div><div class="v"><Money v={r.collected} /></div></div>
        <div class="kpi"><div class="k">الإشغال الآن</div><div class="v num">{seats ? Math.round(active / seats * 100) : 0}%</div><div class="d muted"><span class="num">{active}</span> من <span class="num">{seats}</span> مقعد</div></div>
        <div class="kpi"><div class="k">زيارات اليوم</div><div class="v num">{visits}</div><div class="d muted">{r.new_customers} عميل جديد</div></div>
        <div class="kpi"><div class="k">ديون مستحقة</div><div class="v" style="color:var(--red)"><Money v={r.debt_total} /></div><div class="d muted"><span class="num">{r.debtors}</span> عميل</div></div>
      </div>
      <div class="grid2">
        <div class="card"><div class="row between"><h3>إيراد آخر 7 أيام</h3><b><Money v={week.revenue} /></b></div>
          <div class="cols">{days.map((d, i) => <div class={`c ${i === 6 ? 'today' : ''}`} key={d} title={money(dmap[d] || 0)}>
            <span class="num small">{Math.round(dmap[d] || 0)}</span><i style={`height:${Math.max(3, Math.round((dmap[d] || 0) / dmax * 100))}px`} /><span>{i === 6 ? 'اليوم' : DAYS[parseYmd(d).getDay()]}</span></div>)}</div></div>
        <div class="card stack"><h3>صافي الأسبوع التقريبي</h3>
          <div class="row between"><span>الإيراد</span><Money v={week.revenue} /></div>
          <div class="row between"><span>المصروفات</span><Money v={-week.expenses} /></div>
          <div class="row between"><span>تكلفة البضاعة المباعة</span><Money v={-(week.cogs || 0)} /></div>
          <div class="total"><span>الصافي</span><Money v={net} cls={net < 0 ? 'bad' : ''} /></div></div>
      </div>
      <div class="grid2">
        <div class="card stack"><h3>التحصيل اليوم حسب طريقة الدفع</h3><Bars data={r.by_method} labels={METHOD_LABEL} /></div>
        <div class="card stack"><h3>الإيراد اليوم حسب المصدر</h3><Bars data={Object.fromEntries(Object.entries(r.by_kind || {}).filter(([k]) => k !== 'discount'))} labels={KIND_LABEL} color="var(--sun)" /></div>
      </div>
      <div class="grid2">
        {bs.length > 1 && !branch && <div class="card stack"><h3>الفروع اليوم</h3><Bars data={Object.fromEntries((r.branches || []).map(b => [b.name, b.revenue]))} /></div>}
        <div class="card stack"><h3>الموظفون اليوم (تحصيل)</h3><Bars data={Object.fromEntries((r.staff || []).map(s => [s.name, s.collected]))} /></div>
        <div class="card stack"><h3>الأكثر مبيعًا هذا الأسبوع</h3>{(week.top_products || []).length ? <div class="list">{week.top_products.slice(0, 6).map(p =>
          <div class="li" style="cursor:default" key={p.name}><span class="grow">{p.name}</span><span class="muted num">×{Number(p.qty)}</span><Money v={p.amount} /></div>)}</div> : <div class="muted small">لا مبيعات</div>}</div>
        {low.length > 0 && <div class="card stack"><h3>مخزون منخفض</h3><div class="list">{low.map(x => <div class="li" style="cursor:default" key={x.p.id}><span class="grow">{x.p.name}</span><span class="chip bad num">{x.q}</span></div>)}</div></div>}
      </div>
      <div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn" onClick={() => go('reports')}><Icon n="chart" />التقارير التفصيلية</button>
        <button class="btn" onClick={() => go('invoices')}><Icon n="receipt" />الفواتير</button></div>
    </div>
  );
}

export function Reports() {
  useStore();
  const [preset, setPreset] = useState('month');
  const [branch, setBranch] = useState('');
  const [audit, setAudit] = useState(false);
  const [from, to] = rangeOf(preset);
  const { r, source, err } = useReport(from, to, branch || null);
  const bs = myBranches();
  const net = r2(r.revenue - r.expenses - (r.cogs || 0));
  const summary = [
    `تقرير ${fmtDate(from)} — ${fmtDate(addDays(to, -1))}`,
    `الإيراد: ${money(r.revenue)}`, `المحصّل: ${money(r.collected)}`, `الخصومات: ${money(r.discounts)}`,
    `المصروفات: ${money(r.expenses)}`, `تكلفة البضاعة: ${money(r.cogs || 0)}`, `الصافي التقريبي: ${money(net)}`,
    `الجلسات: ${r.sessions} (${fmtDur(r.minutes)} ساعة)`, `ديون مستحقة: ${money(r.debt_total)}`,
    ...Object.entries(r.by_method || {}).map(([k, v]) => `${METHOD_LABEL[k] || k}: ${money(v)}`),
  ].join('\n');
  const csv = () => {
    const rows = [['البند', 'القيمة'], ...summary.split('\n').slice(1).map(l => l.split(': ')),
      [], ['اليوم', 'الإيراد', 'عدد الفواتير'], ...(r.daily || []).map(d => [String(d.day).slice(0, 10), d.revenue, d.count]),
      [], ['المنتج', 'الكمية', 'المبلغ'], ...(r.top_products || []).map(p => [p.name, p.qty, p.amount])];
    const blob = new Blob(['﻿' + rows.map(x => x.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' });
    try { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `maqad-report-${ymd(from)}.csv`; a.click(); }
    catch { toast('التنزيل غير متاح هنا، استخدم النسخ', 'bad'); }
  };
  return (
    <div class="stack" style="gap:16px">
      <div class="row between"><h1>التقارير</h1>
        <div class="row">{bs.length > 1 && <select style="width:auto" value={branch} onChange={e => setBranch(e.target.value)}><option value="">كل الفروع</option>{bs.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select>}</div></div>
      <div class="tabs">{[['today', 'اليوم'], ['yesterday', 'أمس'], ['week', 'آخر 7 أيام'], ['month', 'هذا الشهر'], ['lastmonth', 'الشهر الماضي'], ['30', 'آخر 30 يوم']].map(([k, l]) =>
        <button key={k} class={preset === k ? 'on' : ''} onClick={() => setPreset(k)}>{l}</button>)}</div>
      <div class="small muted">{source === 'server' ? 'من الخادم (كل الأجهزة والسجل الكامل)' : S.meta.demo ? 'وضع التجربة — بيانات هذا الجهاز' : 'من بيانات هذا الجهاز (آخر 45 يومًا)'}{err ? ` · ${err}` : ''}</div>
      <div class="kpis k2">
        <div class="kpi hero"><div class="k">الإيراد</div><div class="v"><Money v={r.revenue} /></div><div class="d">{r.invoices} فاتورة</div></div>
        <div class="kpi"><div class="k">المحصّل</div><div class="v"><Money v={r.collected} /></div></div>
        <div class="kpi"><div class="k">المصروفات</div><div class="v"><Money v={r.expenses} /></div></div>
        <div class="kpi"><div class="k">الصافي التقريبي</div><div class="v" style={net < 0 ? 'color:var(--red)' : 'color:var(--ok)'}><Money v={net} /></div></div>
        <div class="kpi"><div class="k">الجلسات</div><div class="v num">{r.sessions}</div><div class="d muted">{fmtDur(r.minutes)} ساعة · {r.visitors} زائر</div></div>
        <div class="kpi"><div class="k">غير مدفوع من الفترة</div><div class="v"><Money v={r.unpaid} /></div></div>
      </div>
      <div class="grid2">
        <div class="card stack"><h3>حسب طريقة الدفع</h3><Bars data={r.by_method} labels={METHOD_LABEL} />
          {r.wallet_used > 0 && <div class="small muted">دُفع من أرصدة العملاء: {money(r.wallet_used)}</div>}
          {r.topups > 0 && <div class="small muted">شحن أرصدة وفكّة: {money(r.topups)}</div>}</div>
        <div class="card stack"><h3>حسب المصدر</h3><Bars data={r.by_kind} labels={KIND_LABEL} color="var(--sun)" /></div>
        <div class="card stack"><h3>المصروفات حسب البند</h3><Bars data={r.expenses_by_cat} color="var(--red)" /></div>
        <div class="card stack"><h3>ساعات الذروة (بدء الجلسات)</h3>
          <Bars data={Object.fromEntries((r.hours || []).map(x => [`الساعة ${x.hour}`, x.count]))} />
        </div>
      </div>
      <div class="card stack"><h3>الإيراد اليومي</h3>{(r.daily || []).length ? <div class="scroll"><table class="table"><thead><tr><th>اليوم</th><th>الفواتير</th><th>الإيراد</th></tr></thead>
        <tbody>{r.daily.map(d => <tr key={d.day}><td>{fmtDate(parseYmd(String(d.day).slice(0, 10)))}</td><td class="num">{d.count}</td><td><Money v={d.revenue} /></td></tr>)}</tbody></table></div> : <Empty>لا بيانات</Empty>}</div>
      <div class="card stack"><h3>المنتجات الأكثر مبيعًا</h3>{(r.top_products || []).length ? <div class="scroll"><table class="table"><thead><tr><th>المنتج</th><th>الكمية</th><th>المبلغ</th></tr></thead>
        <tbody>{r.top_products.map(p => <tr key={p.name}><td>{p.name}</td><td class="num">{Number(p.qty)}</td><td><Money v={p.amount} /></td></tr>)}</tbody></table></div> : <Empty>لا مبيعات</Empty>}</div>
      <div class="row">
        <button class="btn" onClick={csv}>تنزيل Excel (CSV)</button>
        <button class="btn" onClick={async () => { try { await navigator.clipboard.writeText(summary); toast('نُسخ الملخص', 'ok'); } catch { toast('تعذّر النسخ', 'bad'); } }}>نسخ الملخص</button>
        {!S.meta.demo && <button class="btn" onClick={() => setAudit(true)}><Icon n="shield" />سجل العمليات</button>}
      </div>
      {audit && <Audit onClose={() => setAudit(false)} />}
    </div>
  );
}

const ENT = { sessions: 'جلسة', invoices: 'فاتورة', invoice_lines: 'بند فاتورة', payments: 'دفعة', customers: 'عميل', products: 'منتج', stock_moves: 'حركة مخزون', expenses: 'مصروف', shifts: 'وردية', memberships: 'اشتراك', room_bookings: 'حجز قاعة', locker_rentals: 'تأجير لوكر', staff: 'موظف', roles: 'دور', spaces: 'إعدادات', rate_plans: 'تسعير', discounts: 'خصم', branches: 'فرع', rooms: 'قاعة', lockers: 'لوكر', membership_plans: 'باقة' };
function Audit({ onClose }) {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState(null);
  useEffect(() => { serverAudit(300).then(setRows).catch(e => setErr(e.message)); }, []);
  const desc = (a) => {
    const d = a.data || {};
    if (a.entity === 'payments') return `${METHOD_LABEL[d.method] || ''} ${money(d.amount)}${d.kind === 'refund' ? ' (مرتجع)' : d.kind === 'topup' ? ' (شحن)' : ''}${d.voided ? ' — ملغاة' : ''}`;
    if (a.entity === 'invoice_lines') return `${d.description || ''} ${money(d.amount)}${d.deleted ? ' — محذوف' : ''}`;
    if (a.entity === 'invoices') return `#${d.number || ''} ${d.status === 'void' ? 'ملغاة' : d.status === 'closed' ? 'أُغلقت' : 'فُتحت'}`;
    if (a.entity === 'sessions') return d.status === 'void' ? 'أُلغيت' : d.status === 'closed' ? `أُنهيت ${money(d.amount)}` : d.status === 'paused' ? 'أُوقفت' : 'بدأت/استؤنفت';
    return d.name || d.full_name || d.category || '';
  };
  return (
    <Modal title="سجل العمليات" wide onClose={onClose}>
      {err ? <div class="alert bad">{err}</div> : !rows ? <div class="muted">جارٍ التحميل…</div> :
        <div class="scroll"><table class="table"><thead><tr><th>الوقت</th><th>الموظف</th><th>العملية</th><th>التفاصيل</th></tr></thead>
          <tbody>{rows.map((a, i) => <tr key={i}><td class="small">{fmtDateTime(a.created_at)}</td><td>{a.staff}</td><td>{a.action === 'insert' ? 'إضافة' : 'تعديل'} {ENT[a.entity] || a.entity}</td><td class="small">{desc(a)}</td></tr>)}</tbody></table></div>}
    </Modal>
  );
}
