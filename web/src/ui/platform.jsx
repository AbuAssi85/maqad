// لوحة المدير العام للمنصة: المساحات واشتراكاتها، الحسابات، الإحصاءات، التسجيل والخطط، السجل
// تعمل مباشرة على الخادم (تحتاج اتصالًا)، ولا تُخزَّن بياناتها على الجهاز
import { h } from 'preact';
import { useState, useEffect } from 'preact/hooks';
import { Icon, Modal, Field, Money, Empty, toast, confirmBox, NumIn, Seg } from './kit';
import { S, pa, callAdmin } from '../lib/store';
import { money, num, fmtDateY, fmtDateTime, waLink, norm, ymd } from '../lib/util';

// ---------- أدوات ----------
export const STATE = {
  trial: ['تجربة', 'info'], active: ['فعّالة', 'ok'], grace: ['فترة سماح', 'warn'],
  expired: ['منتهية', 'bad'], suspended: ['موقوفة', 'bad'], pending: ['بانتظار الموافقة', 'warn'],
};
const StateChip = ({ st }) => { const [l, c] = STATE[st?.state] || ['—', '']; return <span class={`chip ${c}`}>{l}</span>; };
export const dn = (n) => n === 1 ? 'يوم واحد' : n === 2 ? 'يومان' : n >= 3 && n <= 10 ? `${n} أيام` : `${n} يومًا`;
export const leftText = (d) => d == null ? '' : d < 0 ? `انتهت منذ ${dn(-d)}` : d === 0 ? 'تنتهي اليوم' : `متبقٍ ${dn(d)}`;
const ago = (d) => {
  if (!d) return 'لا نشاط بعد';
  const m = Math.max(0, Math.round((Date.now() - new Date(d)) / 60000));
  if (m < 1) return 'الآن';
  if (m < 60) return `قبل ${m} دقيقة`;
  if (m < 1440) return `قبل ${Math.round(m / 60)} ساعة`;
  return `قبل ${dn(Math.round(m / 1440))}`;
};
const METHODS = [['cash', 'كاش'], ['bank', 'تحويل بنكي'], ['ewallet', 'محفظة إلكترونية'], ['other', 'أخرى']];
const methodLabel = (m) => (METHODS.find(x => x[0] === m) || [null, m || '—'])[1];
const addMonths = (dateStr, n) => {
  const base = new Date(Math.max(new Date(`${dateStr}T00:00:00`), new Date(new Date().toDateString())));
  const d = new Date(base); const day = d.getDate(); d.setMonth(d.getMonth() + n);
  if (d.getDate() !== day) d.setDate(0); // مثل قاعدة البيانات: 31 يناير + شهر = 28 فبراير
  return ymd(d);
};
const addDaysStr = (dateStr, n) => { const d = new Date(`${dateStr}T00:00:00`); d.setDate(d.getDate() + n); return ymd(d); };

function useLoad(fn, deps) {
  const [st, set] = useState({ data: null, err: null, loading: true });
  const load = async () => {
    set(s => ({ ...s, loading: true, err: null }));
    try { set({ data: await fn(), err: null, loading: false }); } catch (e) { set(s => ({ ...s, err: e.message, loading: false })); }
  };
  useEffect(() => { load(); }, deps);
  return { ...st, reload: load };
}

const Loading = ({ q }) => q.err ? <div class="alert bad"><Icon n="alert" />{q.err}<span class="grow" /><button class="btn sm" onClick={q.reload}>إعادة</button></div>
  : <div class="empty"><Icon n="sync" /><div>جارٍ التحميل…</div></div>;

async function run(fn, okMsg) {
  try { const r = await fn(); if (okMsg) toast(okMsg, 'ok'); return r ?? true; } catch (e) { toast(e.message, 'bad'); return null; }
}

// ---------- الصفحة ----------
export function Platform() {
  const [tab, setTab] = useState('overview');
  const [open, setOpen] = useState(null);
  const [creating, setCreating] = useState(false);
  const [filter, setFilter] = useState('all');
  const [ver, setVer] = useState(0);
  const bump = () => setVer(v => v + 1);
  const ov = useLoad(() => pa('mq_pa_overview'), [ver]);
  if (!navigator.onLine) return <div class="stack"><h1>إدارة المنصة</h1><Empty icon="wifioff">لوحة المنصة تحتاج اتصالًا بالإنترنت</Empty></div>;
  const plans = ov.data?.plans || [];
  const TABS = [['overview', 'نظرة عامة'], ['spaces', 'المساحات'], ['accounts', 'الحسابات'], ['settings', 'التسجيل والخطط'], ['log', 'السجل']];
  return (
    <div class="stack" style="gap:16px">
      <div class="row between"><h1>إدارة المنصة</h1>
        <div class="row" style="gap:8px"><button class="btn sm" onClick={bump} aria-label="تحديث"><Icon n="sync" /></button>
          <button class="btn sm pri" onClick={() => setCreating(true)}><Icon n="plus" />مساحة جديدة</button></div></div>
      <div class="tabs">{TABS.map(([k, l]) => <button key={k} class={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === 'overview' && <Overview q={ov} onOpen={setOpen} showSpaces={(f) => { setFilter(f); setTab('spaces'); }} />}
      {tab === 'spaces' && <Spaces ver={ver} filter={filter} setFilter={setFilter} onOpen={setOpen} plans={plans} />}
      {tab === 'accounts' && <Accounts ver={ver} onOpen={setOpen} />}
      {tab === 'settings' && <PSettings q={ov} onChange={bump} />}
      {tab === 'log' && <Log ver={ver} />}
      {open && <SpaceDetail id={open} plans={plans} onClose={() => setOpen(null)} onChange={bump} />}
      {creating && <CreateSpace plans={plans} onClose={() => setCreating(false)} onDone={() => { bump(); setTab('spaces'); }} />}
    </div>
  );
}

// ---------- نظرة عامة ----------
function Overview({ q, onOpen, showSpaces }) {
  if (!q.data) return <Loading q={q} />;
  const o = q.data; const bs = o.by_state || {};
  return (
    <div class="stack" style="gap:16px">
      <div class="kpis k2">
        <div class="kpi hero"><div class="k">الدخل الشهري المتوقع</div><div class="v"><Money v={o.mrr} /></div>
          <div class="d">حسب أسعار الخطط الحالية</div></div>
        <div class="kpi"><div class="k">المحصّل هذا الشهر</div><div class="v"><Money v={o.collected_month} /></div>
          <div class="d muted">آخر 30 يومًا: <Money v={o.collected_30} /></div></div>
        <div class="kpi"><div class="k">المساحات</div><div class="v num">{o.spaces}</div>
          <div class="d muted">جديدة خلال 30 يومًا: <span class="num">{o.new_30}</span></div></div>
        <div class="kpi"><div class="k">نشطة آخر 7 أيام</div><div class="v num">{o.active_7}</div>
          <div class="d muted">جلسات اليوم: <span class="num">{o.sessions_today}</span></div></div>
      </div>
      <div class="card stack">
        <h3>حسب الحالة</h3>
        <div class="row" style="flex-wrap:wrap;gap:8px">
          {Object.keys(STATE).map(k => <button key={k} class={`chip ${STATE[k][1]}`} style="cursor:pointer;font-size:14px;padding:6px 12px" onClick={() => showSpaces(k)}>
            {STATE[k][0]} <b class="num">{bs[k] || 0}</b></button>)}
        </div>
        {o.potential_mrr > 0 && <div class="small muted">لو اشتركت المساحات التجريبية الحالية بخططها: +<Money v={o.potential_mrr} /> شهريًا</div>}
        <div class="row small muted" style="gap:14px;flex-wrap:wrap"><span>الحسابات: <b class="num">{o.staff}</b></span><span>العملاء في كل المساحات: <b class="num">{o.customers}</b></span></div>
      </div>
      <div class="card stack">
        <h3>تحتاج انتباهك</h3>
        {o.attention.length ? <div class="list">{o.attention.map(a => <div class="li" key={a.id} onClick={() => onOpen(a.id)}>
          <div class="avatar">{a.name.trim()[0]}</div>
          <div class="grow"><div class="t">{a.name}</div><div class="s"><span class="num">{a.code}</span> · {a.state === 'pending' ? 'طلب تسجيل جديد' : leftText(a.days_left)}</div></div>
          <StateChip st={a} /></div>)}</div>
          : <div class="small muted">لا مساحات منتهية أو قريبة من الانتهاء أو بانتظار الموافقة.</div>}
      </div>
    </div>
  );
}

// ---------- المساحات ----------
const FILTERS = [['all', 'الكل'], ['soon', 'تنتهي قريبًا'], ['trial', 'تجربة'], ['active', 'فعّالة'], ['grace', 'سماح'], ['expired', 'منتهية'], ['suspended', 'موقوفة'], ['pending', 'بانتظار الموافقة']];
function Spaces({ ver, filter, setFilter, onOpen, plans }) {
  const q = useLoad(() => pa('mq_pa_spaces'), [ver]);
  const [s, setS] = useState('');
  if (!q.data) return <Loading q={q} />;
  const planName = (id) => plans.find(p => p.id === id)?.name || id;
  const n = norm(s);
  const rows = q.data.filter(r => {
    const st = r.status?.state;
    if (filter === 'soon' && !(['trial', 'active'].includes(st) && r.status.days_left <= 14)) return false;
    if (!['all', 'soon'].includes(filter) && st !== filter) return false;
    return !n || norm(`${r.name} ${r.code} ${r.owner?.full_name || ''} ${r.owner?.username || ''} ${r.owner?.phone || ''}`).includes(n);
  });
  return (
    <div class="stack">
      <div class="search"><Icon n="search" /><input value={s} onInput={e => setS(e.target.value)} placeholder="ابحث بالاسم أو الرمز أو المالك أو الجوال…" /></div>
      <div class="tabs">{FILTERS.map(([k, l]) => <button key={k} class={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>{l}</button>)}</div>
      {rows.length ? <div class="stack" style="gap:10px">{rows.map(r => (
        <button class="card tight space-card" key={r.id} onClick={() => onOpen(r.id)}>
          <div class="row between" style="align-items:flex-start">
            <div><div class="t"><b>{r.name}</b> {r.is_mine && <span class="chip pri">مساحتك</span>}</div>
              <div class="small muted"><span class="num">{r.code}</span> · {r.owner?.full_name || '—'}{r.owner?.phone ? <> · <span class="num">{r.owner.phone}</span></> : ''}</div></div>
            <StateChip st={r.status} />
          </div>
          <div class="row between small" style="margin-top:8px;flex-wrap:wrap;gap:6px">
            <span>{planName(r.plan_id)} · {leftText(r.status?.days_left)} <span class="muted">({fmtDateY(r.sub_ends_on)})</span></span>
            <span class="muted">{ago(r.last_activity)}</span>
          </div>
          <div class="row small muted" style="gap:12px;margin-top:4px">
            <span>فروع <b class="num">{r.branches_n}</b></span><span>حسابات <b class="num">{r.staff_n}</b></span>
            <span>عملاء <b class="num">{r.customers_n}</b></span><span>عمليات الأسبوع <b class="num">{r.ops_7}</b></span>
          </div>
        </button>))}</div>
        : <Empty icon="home">لا توجد مساحات مطابقة</Empty>}
    </div>
  );
}

// ---------- تفاصيل مساحة ----------
function SpaceDetail({ id, plans, onClose, onChange }) {
  const [ver, setVer] = useState(0);
  const q = useLoad(() => pa('mq_pa_space', { p_space: id }), [id, ver]);
  const [paying, setPaying] = useState(false);
  const [pw, setPw] = useState(null);
  const [del, setDel] = useState(false);
  const refresh = () => { setVer(v => v + 1); onChange(); };
  const d = q.data;
  const title = d ? d.space.name : 'المساحة';
  if (!d) return <Modal title={title} onClose={onClose} wide><Loading q={q} /></Modal>;
  const sp = d.space, st = d.status;
  const owner = d.staff.find(x => x.is_owner);
  const isMine = d.staff.some(x => x.is_me);
  const upd = async (patch, msg) => { if (await run(() => pa('mq_pa_space_update', { p_space: id, p_patch: patch }), msg)) refresh(); };
  const planName = (pid) => plans.find(p => p.id === pid)?.name || pid;
  const waMsg = `مرحبًا ${owner?.full_name || ''}، بخصوص اشتراك مساحتكم «${sp.name}» في نظام مقعد: ${st.state === 'trial' ? 'تنتهي الفترة التجريبية' : 'ينتهي الاشتراك'} بتاريخ ${fmtDateY(sp.sub_ends_on)}.`;
  return (
    <Modal title={title} onClose={onClose} wide>
      <div class="stack" style="gap:14px">
        <div class="row" style="gap:8px;flex-wrap:wrap"><span class="chip num">{sp.code}</span><StateChip st={st} />
          <span class="chip">{planName(sp.plan_id)}</span>{isMine && <span class="chip pri">مساحتك</span>}</div>
        {st.block && <div class="alert bad"><Icon n="alert" />{st.block}</div>}
        <div class="sumhead">
          <div><div class="small muted">ينتهي الاشتراك</div><b>{fmtDateY(sp.sub_ends_on)}</b> <span class="small muted">· {leftText(st.days_left)}</span></div>
          <div class="small muted">أُنشئت {fmtDateY(sp.created_at)}</div>
        </div>
        <div class="actions2">
          <button class="btn pri" onClick={() => setPaying(true)}><Icon n="coins" />تسجيل دفعة وتمديد</button>
          {!sp.approved ? <button class="btn" onClick={() => upd({ approved: true }, 'تمت الموافقة على المساحة')}><Icon n="check" />موافقة على المساحة</button>
            : sp.sub_status === 'suspended' ? <button class="btn" onClick={() => upd({ sub_status: d.payments.length ? 'active' : 'trial' }, 'أُعيد تفعيل المساحة')}><Icon n="play" />إعادة التفعيل</button>
              : <button class="btn danger" disabled={isMine} onClick={async () => { if (await confirmBox(`إيقاف «${sp.name}»؟ سيبقى بإمكانهم رؤية بياناتهم لكن لن يُحفظ أي جديد حتى تعيد التفعيل.`, { danger: true, ok: 'إيقاف' })) upd({ sub_status: 'suspended' }, 'أُوقفت المساحة'); }}><Icon n="pause" />إيقاف المساحة</button>}
          <button class="btn" onClick={async () => { if (await confirmBox(`تمديد «${sp.name}» 7 أيام حتى ${fmtDateY(addDaysStr(st.days_left < 0 ? ymd() : sp.sub_ends_on, 7))}؟`)) upd({ sub_ends_on: addDaysStr(st.days_left < 0 ? ymd() : sp.sub_ends_on, 7) }, 'مُدّد الاشتراك 7 أيام'); }}><Icon n="cal" />تمديد 7 أيام</button>
          {owner?.phone ? <a class="btn" href={waLink(owner.phone, waMsg)} target="_blank" rel="noopener"><Icon n="msg" />واتساب للمالك</a>
            : <button class="btn" disabled><Icon n="msg" />لا يوجد جوال</button>}
        </div>

        <SubForm sp={sp} plans={plans} onSave={(p) => upd(p, 'حُفظ الاشتراك')} />

        <div class="kpis k3">
          <div class="kpi"><div class="k">العملاء</div><div class="v num">{d.usage.customers}</div></div>
          <div class="kpi"><div class="k">جلسات 30 يومًا</div><div class="v num">{d.usage.sessions_30}</div></div>
          <div class="kpi"><div class="k">مقبوضات 30 يومًا</div><div class="v"><Money v={d.usage.revenue_30} /></div></div>
        </div>
        <div class="small muted">آخر نشاط: {ago(d.usage.last_activity)} · أجهزة نشطة خلال 30 يومًا: <span class="num">{d.usage.devices}</span> · الفروع: {d.branches.filter(b => !b.deleted).map(b => b.name).join('، ') || '—'}</div>

        <div class="stack" style="gap:6px">
          <h3>الحسابات <span class="chip num">{d.staff.length}</span></h3>
          <div class="list">{d.staff.map(x => <div class="li" key={x.id} style="cursor:default">
            <div class="avatar">{x.full_name.trim()[0]}</div>
            <div class="grow"><div class="t">{x.full_name} {x.is_owner && <span class="chip pri">المالك</span>} {x.is_pa && <span class="chip info">مدير المنصة</span>} {!x.active && <span class="chip bad">معطّل</span>}</div>
              <div class="s"><span class="num">{x.username}</span>{x.role ? ` · ${x.role}` : ''} · دخول: {x.last_sign_in_at ? ago(x.last_sign_in_at) : 'لم يدخل بعد'}</div></div>
            <div class="row" style="gap:6px">
              <button class="btn sm" onClick={() => setPw(x)} aria-label="كلمة المرور"><Icon n="shield" /></button>
              <button class={`btn sm ${x.active ? '' : 'pri'}`} disabled={x.is_me} onClick={async () => {
                if (x.active && !(await confirmBox(`تعطيل حساب ${x.full_name}؟ لن يستطيع الدخول أو المزامنة.`, { danger: true, ok: 'تعطيل' }))) return;
                if (await run(() => pa('mq_pa_staff_active', { p_staff: x.id, p_active: !x.active }), x.active ? 'عُطّل الحساب' : 'فُعّل الحساب')) refresh();
              }}>{x.active ? 'تعطيل' : 'تفعيل'}</button></div>
          </div>)}</div>
        </div>

        <div class="stack" style="gap:6px">
          <h3>دفعات الاشتراك</h3>
          {d.payments.length ? <div class="list">{d.payments.map(p => <div class="li" key={p.id} style="cursor:default">
            <div class="grow"><div class="t"><Money v={p.amount} /> · {planName(p.plan_id)} · <span class="num">{p.months}</span> شهر</div>
              <div class="s">{fmtDateTime(p.paid_at)} · {methodLabel(p.method)}{p.reference ? <> · <span class="num">{p.reference}</span></> : ''} · حتى {fmtDateY(p.new_ends_on)}{p.note ? ` · ${p.note}` : ''}</div></div>
            <button class="btn sm ghost" aria-label="حذف الدفعة" onClick={async () => {
              if (await confirmBox('حذف سجل هذه الدفعة؟ لن يتغير تاريخ الانتهاء تلقائيًا، عدّله يدويًا إن لزم.', { danger: true, ok: 'حذف' })
                && await run(() => pa('mq_pa_delete_payment', { p_id: p.id }), 'حُذفت الدفعة')) refresh();
            }}><Icon n="trash" /></button></div>)}</div> : <div class="small muted">لا توجد دفعات مسجّلة بعد.</div>}
        </div>

        <Note value={d.note} onSave={(note) => upd({ note }, 'حُفظت الملاحظة')} />

        {d.log.length > 0 && <details class="more"><summary>سجل الإدارة لهذه المساحة</summary>
          <div class="list">{d.log.map((l, i) => <div class="li" key={i} style="cursor:default"><div class="grow"><div class="t">{ACTION[l.action] || l.action}</div>
            <div class="s">{fmtDateTime(l.at)} · {summarize(l.action, l.data, plans)}</div></div></div>)}</div></details>}

        {!isMine && <details class="more"><summary class="danger-text">حذف المساحة نهائيًا</summary>
          <div class="stack" style="margin-top:10px"><div class="small muted">يحذف المساحة وكل بياناتها وحسابات موظفيها ولا يمكن التراجع.</div>
            <button class="btn danger" onClick={() => setDel(true)}><Icon n="trash" />حذف «{sp.name}»</button></div></details>}
      </div>
      {paying && <PaymentForm sp={sp} branches={d.branches.filter(b => !b.deleted).length} plans={plans} onClose={() => setPaying(false)} onDone={() => { setPaying(false); refresh(); }} />}
      {pw && <PaResetPw staff={pw} onClose={() => setPw(null)} />}
      {del && <DeleteSpace sp={sp} onClose={() => setDel(false)} onDone={() => { setDel(false); onChange(); onClose(); }} />}
    </Modal>
  );
}

function SubForm({ sp, plans, onSave }) {
  const init = { plan_id: sp.plan_id, sub_status: sp.sub_status, sub_ends_on: sp.sub_ends_on, approved: sp.approved, max_branches: sp.max_branches ?? '', max_staff: sp.max_staff ?? '', name: sp.name };
  const [v, setV] = useState(init);
  useEffect(() => setV(init), [sp.plan_id, sp.sub_status, sp.sub_ends_on, sp.approved, sp.max_branches, sp.max_staff, sp.name]);
  const set = (k) => (x) => setV({ ...v, [k]: x });
  const plan = plans.find(p => p.id === v.plan_id);
  return (
    <details class="more"><summary>تعديل الاشتراك يدويًا</summary>
      <div class="stack" style="margin-top:10px">
        <Field label="اسم المساحة"><input value={v.name} onInput={e => set('name')(e.target.value)} /></Field>
        <div class="grid2">
          <Field label="الخطة"><select value={v.plan_id} onChange={e => set('plan_id')(e.target.value)}>{plans.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
          <Field label="تاريخ الانتهاء"><input type="date" value={v.sub_ends_on} onInput={e => set('sub_ends_on')(e.target.value)} /></Field>
        </div>
        <Field label="الحالة"><Seg value={v.sub_status} onChange={set('sub_status')} options={[['trial', 'تجربة'], ['active', 'مدفوعة'], ['suspended', 'موقوفة']]} /></Field>
        <div class="grid2">
          <Field label="حد الفروع" hint={`فارغ = حسب الخطة (${plan?.max_branches ?? 'بلا حد'})`}><NumIn value={String(v.max_branches)} onInput={set('max_branches')} placeholder="حسب الخطة" /></Field>
          <Field label="حد الحسابات" hint={`فارغ = حسب الخطة (${plan?.max_staff ?? 'بلا حد'})`}><NumIn value={String(v.max_staff)} onInput={set('max_staff')} placeholder="حسب الخطة" /></Field>
        </div>
        <label class="check"><input type="checkbox" checked={v.approved} onChange={e => set('approved')(e.target.checked)} />المساحة مُوافَق عليها</label>
        <button class="btn pri" onClick={() => onSave({ ...v, max_branches: v.max_branches === '' ? null : num(v.max_branches), max_staff: v.max_staff === '' ? null : num(v.max_staff) })}>حفظ الاشتراك</button>
      </div>
    </details>
  );
}

function Note({ value, onSave }) {
  const [v, setV] = useState(value || '');
  useEffect(() => setV(value || ''), [value]);
  return (
    <div class="stack" style="gap:6px"><h3>ملاحظة داخلية</h3>
      <textarea value={v} onInput={e => setV(e.target.value)} placeholder="لا تظهر لصاحب المساحة — مثل: يدفع أول كل شهر عبر جوال باي" />
      {v !== (value || '') && <button class="btn sm" onClick={() => onSave(v)}>حفظ الملاحظة</button>}
    </div>
  );
}

function planPrice(p, months, branches) {
  if (!p) return 0;
  const mult = p.per_branch ? Math.max(1, branches) : 1;
  if (months === 12 && p.price_year != null) return num(p.price_year) * mult;
  return num(p.price_month) * months * mult;
}

function PaymentForm({ sp, branches, plans, onClose, onDone }) {
  const paid = plans.filter(p => p.id !== 'trial' && p.active);
  const [plan, setPlan] = useState(sp.plan_id !== 'trial' ? sp.plan_id : (paid[0]?.id || ''));
  const [months, setMonths] = useState(1);
  const [amount, setAmount] = useState(null);
  const [method, setMethod] = useState('cash');
  const [ref, setRef] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const p = plans.find(x => x.id === plan);
  const auto = planPrice(p, months, branches);
  const amt = amount ?? String(auto);
  const newEnd = addMonths(sp.sub_ends_on, months);
  const go = async () => {
    setBusy(true);
    const r = await run(() => pa('mq_pa_add_payment', { p_space: sp.id, p_plan: plan, p_months: months, p_amount: num(amt), p_method: method, p_reference: ref, p_note: note }), 'سُجّلت الدفعة ومُدّد الاشتراك');
    setBusy(false); if (r) onDone();
  };
  return (
    <Modal title="تسجيل دفعة اشتراك" onClose={onClose} footer={<><button class="btn" onClick={onClose}>إلغاء</button>
      <button class="btn pri" disabled={busy || !plan || amt === ''} onClick={go}>تأكيد · <Money v={num(amt)} /></button></>}>
      <div class="stack">
        <div class="small muted">{sp.name} · الحالي حتى {fmtDateY(sp.sub_ends_on)}</div>
        <div class="opts">{paid.map(x => <label key={x.id} class={`opt ${plan === x.id ? 'on' : ''}`}>
          <input type="radio" name="plan" checked={plan === x.id} onChange={() => { setPlan(x.id); setAmount(null); }} />
          <span class="ring" aria-hidden="true" />
          <span class="txt"><span class="t">{x.name}</span><span class="s">{x.note || ''}</span></span>
          <span class="p">{money(x.price_month)}{x.per_branch ? ' / فرع' : ''}</span></label>)}</div>
        <Field label="المدة"><Seg value={months} onChange={(m) => { setMonths(m); setAmount(null); }} options={[[1, 'شهر'], [3, '3 أشهر'], [6, '6 أشهر'], [12, 'سنة']]} /></Field>
        <Field label="المبلغ المقبوض (₪)" hint={p?.per_branch ? `محسوب على ${branches} فرع` : months === 12 && p?.price_year != null ? 'سعر الاشتراك السنوي' : ''}>
          <NumIn value={amt} onInput={setAmount} class="amt" /></Field>
        <Field label="طريقة الدفع"><Seg value={method} onChange={setMethod} options={METHODS} /></Field>
        <Field label="رقم الحوالة أو المرجع (اختياري)"><input dir="ltr" value={ref} onInput={e => setRef(e.target.value)} /></Field>
        <Field label="ملاحظة (اختياري)"><input value={note} onInput={e => setNote(e.target.value)} /></Field>
        <div class="alert info"><Icon n="cal" />سيصبح الاشتراك فعّالًا حتى <b style="margin-inline-start:4px">{fmtDateY(newEnd)}</b></div>
      </div>
    </Modal>
  );
}

function PaResetPw({ staff, onClose }) {
  const [p, setP] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={`كلمة مرور جديدة لـ ${staff.full_name}`} onClose={onClose} footer={<><button class="btn" onClick={onClose}>إلغاء</button>
      <button class="btn pri" disabled={busy || p.length < 8} onClick={async () => {
        setBusy(true); const r = await run(() => callAdmin({ action: 'pa_reset_password', staff_id: staff.id, password: p }), 'تغيّرت كلمة المرور'); setBusy(false); if (r) onClose();
      }}>حفظ</button></>}>
      <div class="stack"><div class="small muted num">{staff.username}{staff.space_code ? `@${staff.space_code}` : ''}</div>
        <Field label="كلمة المرور الجديدة (8 أحرف على الأقل)"><input type="text" dir="ltr" autocomplete="new-password" value={p} onInput={e => setP(e.target.value)} /></Field>
        <div class="small muted">أرسلها لصاحب الحساب بطريقة آمنة، ويمكنه تغييرها لاحقًا.</div></div>
    </Modal>
  );
}

function DeleteSpace({ sp, onClose, onDone }) {
  const [c, setC] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal title="حذف المساحة نهائيًا" onClose={onClose} footer={<><button class="btn" onClick={onClose}>إلغاء</button>
      <button class="btn danger" disabled={busy || c.trim().toLowerCase() !== sp.code} onClick={async () => {
        setBusy(true); const r = await run(() => callAdmin({ action: 'pa_delete_space', space_id: sp.id, confirm: c }), 'حُذفت المساحة'); setBusy(false); if (r) onDone();
      }}>حذف نهائي</button></>}>
      <div class="stack"><div class="alert bad"><Icon n="alert" />سيُحذف كل شيء في «{sp.name}»: العملاء والفواتير والجلسات وحسابات الموظفين. لا يمكن التراجع.</div>
        <Field label={`اكتب رمز المساحة للتأكيد: ${sp.code}`}><input dir="ltr" autocapitalize="none" value={c} onInput={e => setC(e.target.value)} /></Field></div>
    </Modal>
  );
}

function CreateSpace({ plans, onClose, onDone }) {
  const [v, setV] = useState({ space_name: '', space_code: '', owner_name: '', phone: '', username: 'owner', password: '', branch_name: '', plan_id: 'trial', months: 1, seed: true });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const set = (k) => (e) => setV({ ...v, [k]: e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e });
  if (done) {
    const url = location.href.split('#')[0];
    const msg = `أهلًا ${v.owner_name}، تم تجهيز مساحتك في نظام مقعد ✅\nالرابط: ${url}\nرمز المساحة: ${done.space_code}\nاسم المستخدم: ${done.username}\nكلمة المرور: سأرسلها لك بشكل منفصل.`;
    return (
      <Modal title="أُنشئت المساحة" onClose={() => { onDone(); onClose(); }} footer={<button class="btn pri" onClick={() => { onDone(); onClose(); }}>تم</button>}>
        <div class="stack"><div class="alert info"><Icon n="check" />جاهزة للدخول.</div>
          <div class="row between"><span class="muted">رمز المساحة</span><b class="num">{done.space_code}</b></div>
          <div class="row between"><span class="muted">اسم المستخدم</span><b class="num">{done.username}</b></div>
          {v.phone && <a class="btn" href={waLink(v.phone, msg)} target="_blank" rel="noopener"><Icon n="msg" />إرسال بيانات الدخول بالواتساب (بدون كلمة المرور)</a>}
        </div>
      </Modal>);
  }
  const go = async (e) => {
    e.preventDefault(); setBusy(true);
    const r = await run(() => callAdmin({ action: 'pa_create_space', ...v, space_code: v.space_code.trim().toLowerCase(), username: v.username.trim().toLowerCase(), months: num(v.months) }), 'أُنشئت المساحة');
    setBusy(false); if (r) setDone(r);
  };
  return (
    <Modal title="مساحة جديدة لعميل" onClose={onClose}>
      <form class="stack" onSubmit={go}>
        <Field label="اسم المساحة"><input value={v.space_name} onInput={set('space_name')} required /></Field>
        <Field label="رمز المساحة (بالإنجليزية)"><input dir="ltr" autocapitalize="none" value={v.space_code} onInput={set('space_code')} pattern="[a-zA-Z0-9][a-zA-Z0-9\-]{2,29}" required /></Field>
        <div class="grid2"><Field label="اسم المالك"><input value={v.owner_name} onInput={set('owner_name')} required /></Field>
          <Field label="جوال المالك"><input inputMode="tel" value={v.phone} onInput={set('phone')} placeholder="059xxxxxxx" /></Field></div>
        <div class="grid2"><Field label="اسم المستخدم"><input dir="ltr" autocapitalize="none" value={v.username} onInput={set('username')} required /></Field>
          <Field label="كلمة المرور"><input type="text" dir="ltr" autocomplete="new-password" value={v.password} onInput={set('password')} minLength={8} required /></Field></div>
        <Field label="اسم الفرع الأول"><input value={v.branch_name} onInput={set('branch_name')} placeholder="الفرع الرئيسي" /></Field>
        <Field label="الخطة"><select value={v.plan_id} onChange={set('plan_id')}>{plans.filter(p => p.active).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
        {v.plan_id !== 'trial' && <Field label="مدفوعة لمدة"><Seg value={num(v.months)} onChange={set('months')} options={[[1, 'شهر'], [3, '3 أشهر'], [6, '6 أشهر'], [12, 'سنة']]} /></Field>}
        <label class="check"><input type="checkbox" checked={v.seed} onChange={set('seed')} />أضف أسعارًا ومنتجات مبدئية</label>
        {v.plan_id !== 'trial' && <div class="small muted">لتسجيل المبلغ المقبوض استخدم «تسجيل دفعة» من صفحة المساحة بعد إنشائها.</div>}
        <button class="btn pri block" disabled={busy}>{busy ? 'جارٍ الإنشاء…' : 'إنشاء المساحة'}</button>
      </form>
    </Modal>
  );
}

// ---------- الحسابات ----------
function Accounts({ ver, onOpen }) {
  const [s, setS] = useState('');
  const [term, setTerm] = useState('');
  const [v2, setV2] = useState(0);
  const q = useLoad(() => pa('mq_pa_accounts', { p_q: term || null }), [ver, term, v2]);
  const [pw, setPw] = useState(null);
  return (
    <div class="stack">
      <form class="search" onSubmit={e => { e.preventDefault(); setTerm(s.trim()); }}><Icon n="search" />
        <input value={s} onInput={e => setS(e.target.value)} placeholder="ابحث بالاسم أو الجوال أو رمز المساحة" enterkeyhint="search" /></form>
      {!q.data ? <Loading q={q} /> : q.data.length ? <div class="card tight"><div class="list">{q.data.map(x => (
        <div class="li" key={x.id} style="cursor:default">
          <div class="avatar">{x.full_name.trim()[0]}</div>
          <div class="grow" style="min-width:0">
            <div class="t">{x.full_name} {x.is_owner && <span class="chip pri">مالك</span>} {x.is_pa && <span class="chip info">مدير المنصة</span>} {!x.active && <span class="chip bad">معطّل</span>}</div>
            <div class="s"><span class="num">{x.username}@{x.space_code}</span> · <a href="#platform" onClick={(e) => { e.preventDefault(); onOpen(x.space_id); }}>{x.space_name}</a></div>
            <div class="s">{x.role || (x.is_owner ? 'المالك' : '—')}{x.phone ? <> · <span class="num">{x.phone}</span></> : ''} · دخول: {x.last_sign_in_at ? ago(x.last_sign_in_at) : 'لم يدخل بعد'}</div>
          </div>
          <div class="stack" style="gap:6px">
            <button class="btn sm" onClick={() => setPw(x)}>كلمة المرور</button>
            <button class={`btn sm ${x.active ? '' : 'pri'}`} disabled={x.is_me} onClick={async () => {
              if (x.active && !(await confirmBox(`تعطيل حساب ${x.full_name}؟`, { danger: true, ok: 'تعطيل' }))) return;
              if (await run(() => pa('mq_pa_staff_active', { p_staff: x.id, p_active: !x.active }), x.active ? 'عُطّل الحساب' : 'فُعّل الحساب')) setV2(n => n + 1);
            }}>{x.active ? 'تعطيل' : 'تفعيل'}</button>
          </div>
        </div>))}</div></div> : <Empty icon="users">لا توجد حسابات مطابقة</Empty>}
      {pw && <PaResetPw staff={pw} onClose={() => setPw(null)} />}
    </div>
  );
}

// ---------- التسجيل والخطط ----------
const REG_MODES = [['open', 'مفتوح'], ['code', 'برمز'], ['approval', 'بموافقتي'], ['closed', 'مغلق']];
const REG_HELP = {
  open: 'أي شخص يستطيع إنشاء مساحة ويبدأ فترة التجربة مباشرة.',
  code: 'لا يُنشئ مساحة إلا من يملك رمز التسجيل الذي تعطيه له.',
  approval: 'يستطيع أي شخص التسجيل، لكن لا يُحفظ أي شيء في مساحته حتى توافق عليها من «تحتاج انتباهك».',
  closed: 'التسجيل مغلق، وتنشئ المساحات بنفسك من زر «مساحة جديدة».',
};
function PSettings({ q, onChange }) {
  const [edit, setEdit] = useState(null);
  if (!q.data) return <Loading q={q} />;
  const st = q.data.settings || {};
  return (
    <div class="stack" style="gap:16px">
      <RegCard reg={st.registration || { mode: 'open' }} onChange={onChange} />
      <DaysCard trial={st.trial_days} grace={st.grace_days} onChange={onChange} />
      <ContactCard contact={st.contact || {}} onChange={onChange} />
      <div class="card stack">
        <div class="row between"><h3>خطط الاشتراك</h3><button class="btn sm" onClick={() => setEdit({ id: '', name: '', price_month: '', price_year: '', per_branch: false, max_branches: '', max_staff: '', sort: (q.data.plans || []).length, active: true, note: '', _new: true })}><Icon n="plus" />خطة</button></div>
        <div class="list">{(q.data.plans || []).map(p => <div class="li" key={p.id} onClick={() => setEdit({ ...p, price_year: p.price_year ?? '', max_branches: p.max_branches ?? '', max_staff: p.max_staff ?? '', note: p.note || '' })}>
          <div class="grow"><div class="t">{p.name} {!p.active && <span class="chip">مخفية</span>}</div>
            <div class="s">{p.id === 'trial' ? 'مجانية' : <>{money(p.price_month)} شهريًا{p.per_branch ? ' لكل فرع' : ''}{p.price_year != null ? ` · ${money(p.price_year)} سنويًا` : ''}</>} · فروع: {p.max_branches ?? 'بلا حد'} · حسابات: {p.max_staff ?? 'بلا حد'}</div></div>
          <Icon n="edit" /></div>)}</div>
        <div class="small muted">تغيير السعر لا يؤثر على الدفعات السابقة؛ يُستخدم في الدخل المتوقع والدفعات الجديدة.</div>
      </div>
      {edit && <PlanEditor plan={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); onChange(); }} />}
    </div>
  );
}

function RegCard({ reg, onChange }) {
  const [mode, setMode] = useState(reg.mode || 'open');
  const [code, setCode] = useState(reg.code || '');
  const dirty = mode !== (reg.mode || 'open') || (mode === 'code' && code !== (reg.code || ''));
  return (
    <div class="card stack"><h3>التسجيل في المنصة</h3>
      <Seg value={mode} onChange={setMode} options={REG_MODES} />
      <div class="small muted">{REG_HELP[mode]}</div>
      {mode === 'code' && <Field label="رمز التسجيل"><input dir="ltr" value={code} onInput={e => setCode(e.target.value)} placeholder="مثال: GAZA2027" /></Field>}
      {dirty && <button class="btn pri" onClick={async () => { if (await run(() => pa('mq_pa_settings_save', { p_key: 'registration', p_value: { mode, code: mode === 'code' ? code.trim() : null } }), 'حُفظ إعداد التسجيل')) onChange(); }}>حفظ</button>}
    </div>
  );
}

function DaysCard({ trial, grace, onChange }) {
  const [t, setT] = useState(String(trial ?? 90));
  const [g, setG] = useState(String(grace ?? 3));
  const dirty = t !== String(trial ?? 90) || g !== String(grace ?? 3);
  return (
    <div class="card stack"><h3>المدد</h3>
      <div class="grid2">
        <Field label="أيام التجربة المجانية" hint="للمساحات الجديدة فقط"><NumIn value={t} onInput={setT} /></Field>
        <Field label="أيام السماح بعد الانتهاء" hint="يستمر الحفظ خلالها مع تنبيه"><NumIn value={g} onInput={setG} /></Field>
      </div>
      {dirty && <button class="btn pri" onClick={async () => {
        const a = await run(() => pa('mq_pa_settings_save', { p_key: 'trial_days', p_value: Math.round(num(t)) }));
        const b = a && await run(() => pa('mq_pa_settings_save', { p_key: 'grace_days', p_value: Math.round(num(g)) }), 'حُفظت المدد');
        if (b) onChange();
      }}>حفظ</button>}
    </div>
  );
}

function ContactCard({ contact, onChange }) {
  const [n, setN] = useState(contact.name || '');
  const [p, setP] = useState(contact.phone || '');
  const dirty = n !== (contact.name || '') || p !== (contact.phone || '');
  return (
    <div class="card stack"><h3>بيانات التواصل مع الإدارة</h3>
      <div class="small muted">تظهر لأصحاب المساحات عند قرب الانتهاء أو الإيقاف.</div>
      <div class="grid2"><Field label="الاسم"><input value={n} onInput={e => setN(e.target.value)} /></Field>
        <Field label="جوال / واتساب"><input inputMode="tel" value={p} onInput={e => setP(e.target.value)} placeholder="059xxxxxxx" /></Field></div>
      {dirty && <button class="btn pri" onClick={async () => { if (await run(() => pa('mq_pa_settings_save', { p_key: 'contact', p_value: { name: n.trim(), phone: p.trim() } }), 'حُفظت بيانات التواصل')) onChange(); }}>حفظ</button>}
    </div>
  );
}

function PlanEditor({ plan, onClose, onDone }) {
  const [v, setV] = useState(plan);
  const set = (k) => (x) => setV({ ...v, [k]: x?.target ? (x.target.type === 'checkbox' ? x.target.checked : x.target.value) : x });
  const trial = v.id === 'trial';
  return (
    <Modal title={plan._new ? 'خطة جديدة' : `خطة ${plan.name}`} onClose={onClose} footer={<><button class="btn" onClick={onClose}>إلغاء</button>
      <button class="btn pri" onClick={async () => {
        const out = { ...v }; delete out._new;
        if (await run(() => pa('mq_pa_plan_save', { p: out }), 'حُفظت الخطة')) onDone();
      }}>حفظ</button></>}>
      <div class="stack">
        {plan._new && <Field label="معرّف الخطة (بالإنجليزية)" hint="لا يمكن تغييره لاحقًا، مثل: gold"><input dir="ltr" autocapitalize="none" value={v.id} onInput={e => set('id')(e.target.value.toLowerCase())} /></Field>}
        <Field label="اسم الخطة"><input value={v.name} onInput={set('name')} /></Field>
        {!trial && <div class="grid2">
          <Field label="السعر الشهري (₪)"><NumIn value={String(v.price_month)} onInput={set('price_month')} /></Field>
          <Field label="السعر السنوي (₪)" hint="اختياري"><NumIn value={String(v.price_year)} onInput={set('price_year')} /></Field></div>}
        {!trial && <label class="check"><input type="checkbox" checked={!!v.per_branch} onChange={set('per_branch')} />السعر لكل فرع</label>}
        <div class="grid2">
          <Field label="حد الفروع" hint="فارغ = بلا حد"><NumIn value={String(v.max_branches)} onInput={set('max_branches')} /></Field>
          <Field label="حد الحسابات" hint="فارغ = بلا حد"><NumIn value={String(v.max_staff)} onInput={set('max_staff')} /></Field></div>
        <Field label="وصف قصير"><input value={v.note} onInput={set('note')} /></Field>
        {!trial && <label class="check"><input type="checkbox" checked={!!v.active} onChange={set('active')} />متاحة للاختيار</label>}
      </div>
    </Modal>
  );
}

// ---------- السجل ----------
const ACTION = {
  'space.update': 'تعديل مساحة', 'space.create': 'إنشاء مساحة', 'space.delete': 'حذف مساحة',
  'payment.add': 'دفعة اشتراك', 'payment.delete': 'حذف دفعة', 'staff.enable': 'تفعيل حساب', 'staff.disable': 'تعطيل حساب',
  'staff.password': 'تغيير كلمة مرور', 'settings.registration': 'إعداد التسجيل', 'settings.trial_days': 'مدة التجربة',
  'settings.grace_days': 'أيام السماح', 'settings.contact': 'بيانات التواصل', 'plan.save': 'حفظ خطة',
};
const FIELD = { plan_id: 'الخطة', sub_status: 'الحالة', sub_ends_on: 'الانتهاء', approved: 'الموافقة', max_branches: 'حد الفروع', max_staff: 'حد الحسابات', name: 'الاسم' };
const SUB = { trial: 'تجربة', active: 'مدفوعة', suspended: 'موقوفة' };
function summarize(action, d, plans) {
  if (!d) return '';
  const pn = (id) => plans?.find(p => p.id === id)?.name || id;
  const val = (k, x) => x == null ? 'حسب الخطة' : k === 'plan_id' ? pn(x) : k === 'sub_status' ? SUB[x] || x : k === 'approved' ? (x ? 'نعم' : 'لا') : k === 'sub_ends_on' ? fmtDateY(x) : String(x);
  if (action === 'space.update') return Object.entries(d.patch || {}).map(([k, x]) => `${FIELD[k] || k}: ${val(k, x)}`).join('، ') || 'ملاحظة';
  if (action === 'payment.add') return `${money(d.amount)} · ${pn(d.plan)} · ${d.months} شهر · حتى ${fmtDateY(d.new_ends_on)}`;
  if (action === 'payment.delete') return `${money(d.amount)} · ${fmtDateY(d.paid_at)}`;
  if (action.startsWith('staff.')) return `${d.full_name || ''} ${d.staff ? `(${d.staff})` : ''}`;
  if (action === 'settings.registration') return REG_MODES.find(m => m[0] === d.mode)?.[1] || d.mode;
  if (action === 'space.create' || action === 'space.delete') return `${d.name || ''} ${d.code || ''}`;
  if (action === 'plan.save') return `${d.name} · ${money(d.price_month)}`;
  if (action === 'settings.contact') return `${d.name || ''} ${d.phone || ''}`;
  return typeof d === 'object' ? '' : String(d);
}

function Log({ ver }) {
  const q = useLoad(() => pa('mq_pa_log', { p_limit: 300 }), [ver]);
  if (!q.data) return <Loading q={q} />;
  return q.data.length ? <div class="card tight"><div class="list">{q.data.map((l, i) => <div class="li" key={i} style="cursor:default">
    <div class="grow"><div class="t">{ACTION[l.action] || l.action}{l.space_name ? <span class="muted" style="font-weight:400"> · {l.space_name}</span> : ''}</div>
      <div class="s">{summarize(l.action, l.data)}</div>
      <div class="s">{fmtDateTime(l.at)}{l.by ? ` · ${l.by}` : ''}</div></div></div>)}</div></div>
    : <Empty icon="receipt">لا توجد عمليات إدارية بعد</Empty>;
}
