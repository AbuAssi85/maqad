// الإعدادات: المساحة والوحدات، الفروع، الأسعار، الباقات، المنتجات والمخزون، القاعات، اللوكرز، الخصومات، الموظفين والصلاحيات، المزامنة
import { h } from 'preact';
import { useState } from 'preact/hooks';
import { useStore, Icon, Modal, Field, Money, Empty, toast, confirmBox, NumIn, Seg } from './kit';
import { S, live, get, can, save, currentBranch, myBranches, me, callAdmin, syncNow, discardOp, logout, ALL_PERMS } from '../lib/store';
import { DEFAULT_TPL } from '../lib/alerts';
import { SampleCard } from './sample';
import { uuid, num, money, fmtDateTime, r2 } from '../lib/util';
import { stockQty } from '../lib/logic';

export const PERM_LABEL = {
  'sessions.manage': 'إدارة الجلسات (بدء/إيقاف/إنهاء)', 'customers.manage': 'إضافة وتعديل العملاء', 'cafeteria.sell': 'البيع من الكافيتريا',
  'inventory.manage': 'المنتجات والمخزون', 'rooms.manage': 'حجوزات القاعات', 'lockers.manage': 'تأجير اللوكرز', 'memberships.sell': 'بيع الاشتراكات',
  'payments.collect': 'تحصيل المدفوعات وشحن الأرصدة', 'payments.refund': 'المرتجعات والسحب من الأرصدة', 'discounts.apply': 'الخصم اليدوي',
  'billing.void': 'إلغاء الجلسات والفواتير', 'billing.edit_closed': 'تعديل فاتورة مغلقة', 'expenses.manage': 'تسجيل المصروفات',
  'shifts.manage': 'فتح وإغلاق الوردية', 'reports.view': 'التقارير ولوحة المالك', 'settings.manage': 'الإعدادات والأسعار', 'staff.manage': 'الموظفون والصلاحيات',
};
export const MOD_LABEL = {
  sessions: ['الجلسات بالوقت', 'عدّاد لكل عميل وحساب تلقائي بالساعة'], cafeteria: ['الكافيتريا والمخزون', 'نقطة بيع وطلبات على الجلسة وجرد'],
  memberships: ['الاشتراكات والباقات', 'شهري، باقات ساعات، باقات أيام، مسائي'], rooms: ['القاعات', 'حجز بالساعة ومنع التداخل'],
  lockers: ['اللوكرز', 'تأجير شهري وتنبيه قبل الانتهاء'], shifts: ['الورديات والصندوق', 'مطابقة النقد في الدرج'],
  expenses: ['المصروفات', 'سولار، إنترنت، إيجار…'], reports: ['التقارير', 'لوحة المالك والتقارير'],
};

// ---------- محرر عام ----------
function Editor({ title, fields, value, onSave, onDelete, onClose }) {
  const [v, setV] = useState(value);
  const set = (k, x) => setV({ ...v, [k]: x });
  const go = async () => {
    for (const f of fields) if (f.required && (v[f.k] === '' || v[f.k] == null)) return toast(`${f.label} مطلوب`, 'bad');
    const out = { ...v };
    for (const f of fields) {
      if (f.type === 'number') out[f.k] = v[f.k] === '' || v[f.k] == null ? (f.nullable ? null : 0) : num(v[f.k]);
      if ((f.type === 'time' || f.type === 'date') && !v[f.k]) out[f.k] = null;
    }
    await onSave(out); onClose();
  };
  return (
    <Modal title={title} onClose={onClose} footer={<>
      {onDelete && <button class="btn danger" onClick={async () => { if (await confirmBox('حذف هذا العنصر؟', { danger: true, ok: 'حذف' })) { await onDelete(v); onClose(); } }}><Icon n="trash" /></button>}
      <button class="btn" onClick={onClose}>إلغاء</button><button class="btn pri" onClick={go}>حفظ</button></>}>
      <div class="stack">{fields.filter(f => !f.show || f.show(v)).map(f => {
        const val = v[f.k] ?? '';
        if (f.type === 'check') return <label class="check" key={f.k}><input type="checkbox" checked={!!v[f.k]} onChange={e => set(f.k, e.target.checked)} />{f.label}</label>;
        if (f.type === 'multi') return <Field key={f.k} label={f.label} hint={f.hint}>{f.options.map(([o, l]) => <label class="check" key={o}>
          <input type="checkbox" checked={(v[f.k] || []).includes(o)} onChange={e => { const cur = v[f.k] || []; const n = e.target.checked ? [...cur, o] : cur.filter(x => x !== o); set(f.k, n.length ? n : null); }} />{l}</label>)}</Field>;
        return <Field key={f.k} label={f.label} hint={f.hint}>{
          f.type === 'select' ? <select value={val} onChange={e => set(f.k, e.target.value || null)}>{f.options.map(([o, l]) => <option key={o} value={o ?? ''}>{l}</option>)}</select>
            : f.type === 'number' ? <NumIn value={val === null ? '' : String(val)} onInput={x => set(f.k, x)} placeholder={f.placeholder} />
              : f.type === 'textarea' ? <textarea value={val} onInput={e => set(f.k, e.target.value)} />
                : <input type={f.type || 'text'} value={val} onInput={e => set(f.k, e.target.value)} placeholder={f.placeholder} />
        }</Field>;
      })}</div>
    </Modal>
  );
}

function Crud({ table, noun, fields, filter = () => true, defaults = {}, line, extra }) {
  useStore();
  const [ed, setEd] = useState(null);
  const rows = live(table).filter(filter).sort((a, b) => (a.sort || 0) - (b.sort || 0) || String(a.name || a.code).localeCompare(String(b.name || b.code), 'ar', { numeric: true }));
  return (
    <div class="stack">
      <div class="row between"><span class="muted">{rows.length} عنصر</span><div class="row">{extra}<button class="btn pri sm" onClick={() => setEd({ id: uuid(), ...defaults })}><Icon n="plus" />إضافة {noun}</button></div></div>
      {rows.length === 0 ? <Empty>لا يوجد شيء بعد</Empty> :
        <div class="card list">{rows.map(r => <div class="li" key={r.id} onClick={() => setEd(r)}>{line(r)}<Icon n="edit" style="width:18px;color:var(--muted)" /></div>)}</div>}
      {ed && <Editor title={get(table, ed.id) ? `تعديل ${noun}` : `إضافة ${noun}`} fields={fields} value={ed}
        onSave={(v) => save(table, v)} onDelete={get(table, ed.id) ? (v) => save(table, { ...v, deleted: true }) : null} onClose={() => setEd(null)} />}
    </div>
  );
}

const branchOpts = () => myBranches().map(b => [b.id, b.name]);

// ---------- الأقسام ----------
function SpaceSettings() {
  useStore();
  const sp = get('spaces', S.meta.space_id);
  const [v, setV] = useState(() => ({ name: sp.name, ...sp.settings, bank: (sp.settings?.bank_providers || []).join('، '), wallet: (sp.settings?.wallet_providers || []).join('، ') }));
  const mods = sp.modules || {};
  const split = (s) => String(s || '').split(/[,،\n]/).map(x => x.trim()).filter(Boolean);
  const saveIt = async () => {
    const { name, bank, wallet, ...rest } = v;
    await save('spaces', { ...sp, name: name.trim() || sp.name, settings: { ...sp.settings, ...rest, round_to: num(v.round_to, 1), bank_providers: split(bank), wallet_providers: split(wallet) } });
    toast('تم حفظ الإعدادات', 'ok');
  };
  return (
    <div class="stack">
      <div class="card stack">
        <h3>معلومات المساحة</h3>
        <Field label="اسم المساحة"><input value={v.name} onInput={e => setV({ ...v, name: e.target.value })} /></Field>
        <Field label="رمز المساحة (لتسجيل دخول الموظفين)"><input value={sp.code} disabled /></Field>
        <Field label="تقريب المبالغ" hint="مفيد عند نقص الفكّة: التقريب لأقرب شيكل يسهّل الدفع النقدي">
          <Seg value={String(v.round_to ?? 1)} onChange={x => setV({ ...v, round_to: x })} options={[['0.1', '0.1 ₪'], ['0.5', 'نصف شيكل'], ['1', 'شيكل كامل']]} /></Field>
        <Field label="تذييل الإيصال"><input value={v.receipt_footer || ''} onInput={e => setV({ ...v, receipt_footer: e.target.value })} /></Field>
        <Field label="البنوك والتطبيقات البنكية" hint="افصل بينها بفاصلة"><input value={v.bank} onInput={e => setV({ ...v, bank: e.target.value })} /></Field>
        <Field label="المحافظ الإلكترونية" hint="افصل بينها بفاصلة"><input value={v.wallet} onInput={e => setV({ ...v, wallet: e.target.value })} /></Field>
        <button class="btn pri" onClick={saveIt}>حفظ</button>
      </div>
      <div class="card stack">
        <h3>رسائل التذكير بالواتساب</h3>
        <div class="small muted">الكلمات بين القوسين تُستبدل تلقائيًا: {'{الاسم} {المساحة} {الموعد} {الاشتراك} {اللوكر} {المبلغ}'}. اترك الحقل فارغًا لاستخدام النص الافتراضي.</div>
        {[['tpl_membership', 'تذكير الاشتراك'], ['tpl_locker', 'تذكير اللوكر'], ['tpl_debt', 'تذكير الدين']].map(([k, l]) =>
          <Field key={k} label={l}><textarea rows={3} value={v[k] || ''} placeholder={DEFAULT_TPL[k]} onInput={e => setV({ ...v, [k]: e.target.value })} /></Field>)}
        <button class="btn pri" onClick={saveIt}>حفظ الرسائل</button>
      </div>
      <SampleCard />
      <div class="card stack">
        <h3>الوحدات المفعّلة</h3>
        <div class="small muted">فعّل فقط ما تحتاجه مساحتك؛ الوحدات المعطّلة تختفي من الواجهة ويرفض الخادم عملياتها الجديدة.</div>
        {Object.entries(MOD_LABEL).map(([k, [l, d]]) => (
          <label class="check card flat tight" key={k}><input type="checkbox" checked={mods[k] !== false}
            onChange={e => save('spaces', { ...sp, modules: { ...mods, [k]: e.target.checked } })} />
            <span class="grow"><b>{l}</b><div class="small muted">{d}</div></span></label>))}
      </div>
    </div>
  );
}

function Products() {
  useStore();
  const b = currentBranch();
  const [mv, setMv] = useState(null);
  return (
    <div class="stack">
      <Crud table="products" noun="منتج" defaults={{ category: 'مشروبات', price: 0, cost: 0, track_stock: true, low_stock: 5 }}
        fields={[
          { k: 'name', label: 'الاسم', required: true }, { k: 'category', label: 'التصنيف', hint: 'مثل: مشروبات ساخنة، سناكس، خدمات' },
          { k: 'price', label: 'سعر البيع (₪)', type: 'number' }, { k: 'cost', label: 'التكلفة (₪)', type: 'number', hint: 'لحساب الربح' },
          { k: 'track_stock', label: 'تتبّع المخزون (للمنتجات المعدودة)', type: 'check' },
          { k: 'low_stock', label: 'تنبيه عندما يصل المخزون إلى', type: 'number', show: v => v.track_stock }, { k: 'sort', label: 'الترتيب', type: 'number' },
        ]}
        line={p => { const q = stockQty(p.id, b?.id); return <><div class="grow"><div class="t">{p.name}</div><div class="s">{p.category} · <Money v={p.price} /></div></div>
          {q != null && <span class={`chip ${q <= (p.low_stock || 0) ? 'bad' : ''} num`} onClick={(e) => { e.stopPropagation(); setMv(p); }}>مخزون {q}</span>}</>; }} />
      <div class="small muted">اضغط على رقم المخزون لإضافة كمية أو جرد أو تسجيل تالف (فرع: {b?.name}).</div>
      {mv && <StockMove p={mv} onClose={() => setMv(null)} />}
    </div>
  );
}
function StockMove({ p, onClose }) {
  const b = currentBranch();
  const cur = stockQty(p.id, b?.id);
  const [kind, setKind] = useState('purchase');
  const [qty, setQty] = useState('');
  const [cost, setCost] = useState(String(p.cost || ''));
  const go = async () => {
    const q = num(qty);
    let delta = kind === 'adjust' ? r2(q - cur) : kind === 'waste' ? -Math.abs(q) : Math.abs(q);
    if (kind !== 'adjust' && !(Math.abs(q) > 0)) return toast('أدخل الكمية', 'bad');
    if (delta === 0) return onClose();
    await save('stock_moves', { id: uuid(), branch_id: b.id, product_id: p.id, qty: delta, reason: kind, unit_cost: kind === 'purchase' ? num(cost) : null, note: null });
    toast('تم تحديث المخزون', 'ok'); onClose();
  };
  return (
    <Modal title={`مخزون: ${p.name}`} onClose={onClose} footer={<><button class="btn" onClick={onClose}>إلغاء</button><button class="btn pri" onClick={go}>حفظ</button></>}>
      <div class="stack">
        <div class="kpi"><div class="k">الرصيد الحالي في {b?.name}</div><div class="v num">{cur}</div></div>
        <Seg value={kind} onChange={setKind} options={[['purchase', 'إضافة (شراء)'], ['adjust', 'جرد فعلي'], ['waste', 'تالف']]} />
        <Field label={kind === 'adjust' ? 'الكمية الفعلية بعد العدّ' : 'الكمية'}><NumIn value={qty} onInput={setQty} autoFocus /></Field>
        {kind === 'purchase' && <Field label="تكلفة الوحدة (₪)"><NumIn value={cost} onInput={setCost} /></Field>}
      </div>
    </Modal>
  );
}

function LockersAdmin() {
  const [bulk, setBulk] = useState(false);
  const [v, setV] = useState({ prefix: 'L-', from: '1', to: '10', rate: '30' });
  const add = async () => {
    const b = currentBranch();
    for (let i = num(v.from); i <= num(v.to); i++) await save('lockers', { id: uuid(), branch_id: b.id, code: `${v.prefix}${String(i).padStart(2, '0')}`, monthly_rate: num(v.rate) });
    toast('أُضيفت اللوكرز', 'ok'); setBulk(false);
  };
  return <>
    <Crud table="lockers" noun="لوكر" filter={l => l.branch_id === currentBranch()?.id} defaults={{ branch_id: currentBranch()?.id, monthly_rate: 30 }}
      fields={[{ k: 'code', label: 'الرمز', required: true }, { k: 'monthly_rate', label: 'الإيجار الشهري (₪)', type: 'number' }, { k: 'branch_id', label: 'الفرع', type: 'select', options: branchOpts() }]}
      line={l => <div class="grow"><div class="t num">{l.code}</div><div class="s"><Money v={l.monthly_rate} /> شهريًا</div></div>}
      extra={<button class="btn sm" onClick={() => setBulk(true)}>إضافة مجموعة</button>} />
    {bulk && <Modal title="إضافة مجموعة لوكرز" onClose={() => setBulk(false)} footer={<><button class="btn" onClick={() => setBulk(false)}>إلغاء</button><button class="btn pri" onClick={add}>إضافة</button></>}>
      <div class="grid2"><Field label="البادئة"><input value={v.prefix} onInput={e => setV({ ...v, prefix: e.target.value })} /></Field>
        <Field label="الإيجار الشهري"><NumIn value={v.rate} onInput={x => setV({ ...v, rate: x })} /></Field>
        <Field label="من رقم"><NumIn value={v.from} onInput={x => setV({ ...v, from: x })} /></Field><Field label="إلى رقم"><NumIn value={v.to} onInput={x => setV({ ...v, to: x })} /></Field></div>
    </Modal>}
  </>;
}

function StaffAdmin() {
  useStore();
  const [add, setAdd] = useState(false);
  const [ed, setEd] = useState(null);
  const [roleEd, setRoleEd] = useState(null);
  const [pw, setPw] = useState(null);
  const staff = live('staff').sort((a, b) => (b.is_owner - a.is_owner) || a.full_name.localeCompare(b.full_name, 'ar'));
  const roles = live('roles');
  const { staff: mine } = me();
  return (
    <div class="stack">
      {S.meta.demo && <div class="alert info"><Icon n="shield" />في وضع التجربة لا يمكن إنشاء حسابات حقيقية للموظفين.</div>}
      <div class="row between"><h3>الموظفون</h3>{!S.meta.demo && <button class="btn pri sm" onClick={() => setAdd(true)}><Icon n="userplus" />موظف جديد</button>}</div>
      <div class="card list">{staff.map(s => <div class="li" key={s.id} onClick={() => !s.is_owner && setEd(s)}>
        <div class="avatar">{s.full_name.slice(0, 1)}</div>
        <div class="grow"><div class="t">{s.full_name} {!s.active && <span class="chip bad">موقوف</span>}</div>
          <div class="s num">{s.username}@{get('spaces', S.meta.space_id)?.code} · {s.is_owner ? 'المالك' : get('roles', s.role_id)?.name || 'بدون دور'}{s.branch_ids?.length ? ` · ${s.branch_ids.map(id => get('branches', id)?.name).join('، ')}` : ''}</div></div>
        {(!s.is_owner || s.id === mine?.id) && !S.meta.demo && <button class="btn sm" onClick={(e) => { e.stopPropagation(); setPw(s); }}>كلمة المرور</button>}
      </div>)}</div>
      <div class="row between"><h3>الأدوار والصلاحيات</h3><button class="btn sm pri" onClick={() => setRoleEd({ id: uuid(), name: '', permissions: [] })}><Icon n="plus" />دور جديد</button></div>
      <div class="card list">{roles.map(r => <div class="li" key={r.id} onClick={() => setRoleEd(r)}>
        <div class="grow"><div class="t">{r.name}</div><div class="s">{(r.permissions || []).length} صلاحية · {live('staff').filter(s => s.role_id === r.id).length} موظف</div></div><Icon n="edit" style="width:18px" /></div>)}</div>
      {add && <AddStaff roles={roles} onClose={() => setAdd(false)} />}
      {ed && <Editor title={`تعديل ${ed.full_name}`} value={ed} onClose={() => setEd(null)} onSave={(v) => save('staff', v)}
        fields={[{ k: 'full_name', label: 'الاسم', required: true }, { k: 'phone', label: 'الجوال' },
          { k: 'role_id', label: 'الدور', type: 'select', options: [[null, '— بدون —'], ...roles.map(r => [r.id, r.name])] },
          ...(myBranches().length > 1 ? [{ k: 'branch_ids', label: 'الفروع المسموحة', type: 'multi', options: branchOpts(), hint: 'بدون تحديد = كل الفروع' }] : []),
          { k: 'active', label: 'الحساب فعّال', type: 'check' }]} />}
      {roleEd && <RoleEditor role={roleEd} onClose={() => setRoleEd(null)} />}
      {pw && <ResetPw staff={pw} onClose={() => setPw(null)} />}
    </div>
  );
}

function AddStaff({ roles, onClose }) {
  const bs = myBranches();
  const [v, setV] = useState({ full_name: '', username: '', password: '', role_id: roles.find(r => /استقبال/.test(r.name))?.id || roles[0]?.id || '', branch_ids: [] });
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      await callAdmin({ action: 'add_staff', space_id: S.meta.space_id, ...v, username: v.username.trim().toLowerCase() });
      toast('أُضيف الموظف', 'ok'); await syncNow(); onClose();
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };
  return (
    <Modal title="موظف جديد" onClose={onClose} footer={<><button class="btn" onClick={onClose}>إلغاء</button><button class="btn pri" disabled={busy || !navigator.onLine} onClick={go}>إنشاء الحساب</button></>}>
      <div class="stack">
        {!navigator.onLine && <div class="alert bad"><Icon n="wifioff" />إضافة موظف تحتاج اتصالًا بالإنترنت</div>}
        <Field label="الاسم"><input value={v.full_name} onInput={e => setV({ ...v, full_name: e.target.value })} /></Field>
        <Field label="اسم المستخدم (بالإنجليزية)" hint={`يسجّل الدخول برمز المساحة «${get('spaces', S.meta.space_id)?.code}» + اسم المستخدم + كلمة المرور`}>
          <input dir="ltr" autocapitalize="none" value={v.username} onInput={e => setV({ ...v, username: e.target.value })} placeholder="sara" /></Field>
        <Field label="كلمة المرور (8 أحرف على الأقل)"><input type="password" dir="ltr" value={v.password} onInput={e => setV({ ...v, password: e.target.value })} /></Field>
        <Field label="الدور"><select value={v.role_id} onChange={e => setV({ ...v, role_id: e.target.value })}>{roles.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></Field>
        {bs.length > 1 && <Field label="الفروع المسموحة" hint="اتركها فارغة للسماح بكل الفروع">{bs.map(b => <label class="check" key={b.id}>
          <input type="checkbox" checked={v.branch_ids.includes(b.id)} onChange={e => setV({ ...v, branch_ids: e.target.checked ? [...v.branch_ids, b.id] : v.branch_ids.filter(x => x !== b.id) })} />{b.name}</label>)}</Field>}
      </div>
    </Modal>
  );
}
function ResetPw({ staff, onClose }) {
  const [p, setP] = useState('');
  const go = async () => {
    try { await callAdmin({ action: 'reset_password', space_id: S.meta.space_id, staff_id: staff.id, password: p }); toast('تم تغيير كلمة المرور', 'ok'); onClose(); }
    catch (e) { toast(e.message, 'bad'); }
  };
  return <Modal title={`كلمة مرور ${staff.full_name}`} onClose={onClose} footer={<><button class="btn" onClick={onClose}>إلغاء</button><button class="btn pri" onClick={go} disabled={p.length < 8}>حفظ</button></>}>
    <Field label="كلمة المرور الجديدة (8 أحرف على الأقل)"><input type="password" dir="ltr" value={p} onInput={e => setP(e.target.value)} autoFocus /></Field>
  </Modal>;
}
function RoleEditor({ role, onClose }) {
  const [v, setV] = useState({ ...role, permissions: [...(role.permissions || [])] });
  const toggle = (p, on) => setV({ ...v, permissions: on ? [...new Set([...v.permissions, p])] : v.permissions.filter(x => x !== p) });
  return (
    <Modal title={get('roles', role.id) ? `دور: ${role.name}` : 'دور جديد'} wide onClose={onClose} footer={<>
      {get('roles', role.id) && <button class="btn danger" onClick={async () => { if (await confirmBox('حذف هذا الدور؟ سيفقد موظفوه صلاحياتهم.', { danger: true, ok: 'حذف' })) { await save('roles', { ...v, deleted: true }); onClose(); } }}><Icon n="trash" /></button>}
      <button class="btn" onClick={onClose}>إلغاء</button>
      <button class="btn pri" onClick={async () => { if (!v.name.trim()) return toast('اسم الدور مطلوب', 'bad'); await save('roles', v); toast('حُفظ الدور', 'ok'); onClose(); }}>حفظ</button></>}>
      <div class="stack">
        <Field label="اسم الدور"><input value={v.name} onInput={e => setV({ ...v, name: e.target.value })} placeholder="مثال: محاسب" /></Field>
        <div class="row"><button class="btn sm" onClick={() => setV({ ...v, permissions: [...ALL_PERMS] })}>تحديد الكل</button><button class="btn sm" onClick={() => setV({ ...v, permissions: [] })}>إلغاء الكل</button></div>
        <div class="perm-grid">{ALL_PERMS.map(p => <label class="check card flat tight" key={p}><input type="checkbox" checked={v.permissions.includes(p)} onChange={e => toggle(p, e.target.checked)} />{PERM_LABEL[p]}</label>)}</div>
      </div>
    </Modal>
  );
}

// ---------- الصفحة ----------
const SECTIONS = [
  ['space', 'المساحة والوحدات', 'gear', 'settings.manage'],
  ['branches', 'الفروع', 'home', 'settings.manage'],
  ['rates', 'أسعار الجلسات', 'clock', 'settings.manage'],
  ['plans', 'باقات الاشتراك', 'card', 'settings.manage', 'memberships'],
  ['products', 'المنتجات والمخزون', 'box', 'inventory.manage', 'cafeteria'],
  ['rooms', 'القاعات', 'door', 'settings.manage', 'rooms'],
  ['lockers', 'اللوكرز', 'lock', 'settings.manage', 'lockers'],
  ['discounts', 'العروض والخصومات', 'coins', 'settings.manage'],
  ['staff', 'الموظفون والصلاحيات', 'shield', 'staff.manage'],
];
export function Settings() {
  useStore();
  const sp = get('spaces', S.meta.space_id);
  const avail = SECTIONS.filter(([, , , p, m]) => can(p) && (!m || sp?.modules?.[m] !== false));
  const [sec, setSec] = useState(avail[0]?.[0]);
  if (!avail.length) return <Empty icon="shield">ليست لديك صلاحية الإعدادات</Empty>;
  const kindL = { period: 'مدة (أيام)', hours: 'باقة ساعات', visits: 'باقة زيارات' };
  return (
    <div class="stack" style="gap:16px">
      <h1>الإعدادات</h1>
      <div class="tabs">{avail.map(([k, l]) => <button key={k} class={sec === k ? 'on' : ''} onClick={() => setSec(k)}>{l}</button>)}</div>
      {sec === 'space' && <SpaceSettings />}
      {sec === 'branches' && <Crud table="branches" noun="فرع" defaults={{ seats: 30 }} fields={[
        { k: 'name', label: 'اسم الفرع', required: true }, { k: 'address', label: 'العنوان' }, { k: 'phone', label: 'الهاتف' },
        { k: 'seats', label: 'عدد المقاعد', type: 'number', hint: 'لحساب نسبة الإشغال' }]}
        line={b => <div class="grow"><div class="t">{b.name}</div><div class="s">{b.seats} مقعد{b.address ? ` · ${b.address}` : ''}</div></div>} />}
      {sec === 'rates' && <>
        <div class="alert info"><Icon n="clock" />السعر يُحسب على الوقت الفعلي بعد خصم فترة السماح، مقرّبًا لأقرب وحدة تقريب، مع حد أدنى وسقف يومي.</div>
        <Crud table="rate_plans" noun="تسعيرة" defaults={{ hourly_rate: 4, rounding_minutes: 15, grace_minutes: 5, min_charge: 0 }} fields={[
          { k: 'name', label: 'الاسم', required: true }, { k: 'hourly_rate', label: 'سعر الساعة (₪)', type: 'number' },
          { k: 'first_hour_rate', label: 'سعر الساعة الأولى (اختياري)', type: 'number', nullable: true },
          { k: 'rounding_minutes', label: 'التقريب كل (دقيقة)', type: 'number' }, { k: 'grace_minutes', label: 'فترة سماح (دقيقة)', type: 'number' },
          { k: 'min_charge', label: 'الحد الأدنى للجلسة (₪)', type: 'number' }, { k: 'daily_cap', label: 'سقف اليوم الكامل (₪)', type: 'number', nullable: true },
          { k: 'is_default', label: 'التسعيرة الافتراضية', type: 'check' }, { k: 'sort', label: 'الترتيب', type: 'number' }]}
          line={p => <div class="grow"><div class="t">{p.name} {p.is_default && <span class="chip pri">افتراضي</span>}</div>
            <div class="s"><Money v={p.hourly_rate} />/ساعة · تقريب {p.rounding_minutes} د{p.daily_cap ? ` · سقف ${money(p.daily_cap)}` : ''}</div></div>} /></>}
      {sec === 'plans' && <Crud table="membership_plans" noun="باقة" defaults={{ kind: 'period', duration_days: 30, price: 0 }} fields={[
        { k: 'name', label: 'اسم الباقة', required: true }, { k: 'kind', label: 'النوع', type: 'select', options: Object.entries(kindL) },
        { k: 'price', label: 'السعر (₪)', type: 'number' }, { k: 'duration_days', label: 'الصلاحية (أيام)', type: 'number' },
        { k: 'hours_quota', label: 'عدد الساعات', type: 'number', show: v => v.kind === 'hours' }, { k: 'visits_quota', label: 'عدد الزيارات', type: 'number', show: v => v.kind === 'visits' },
        { k: 'window_start', label: 'متاحة من الساعة (اختياري)', type: 'time' }, { k: 'window_end', label: 'حتى الساعة', type: 'time' }, { k: 'sort', label: 'الترتيب', type: 'number' }]}
        line={p => <div class="grow"><div class="t">{p.name}</div><div class="s">{kindL[p.kind]} · <Money v={p.price} /> · {p.duration_days} يوم</div></div>} />}
      {sec === 'products' && <Products />}
      {sec === 'rooms' && <Crud table="rooms" noun="قاعة" filter={r => myBranches().some(b => b.id === r.branch_id)} defaults={{ branch_id: currentBranch()?.id, hourly_rate: 20 }} fields={[
        { k: 'name', label: 'الاسم', required: true }, { k: 'branch_id', label: 'الفرع', type: 'select', options: branchOpts() },
        { k: 'capacity', label: 'السعة (أشخاص)', type: 'number', nullable: true }, { k: 'hourly_rate', label: 'سعر الساعة (₪)', type: 'number' }, { k: 'sort', label: 'الترتيب', type: 'number' }]}
        line={r => <div class="grow"><div class="t">{r.name}</div><div class="s">{get('branches', r.branch_id)?.name} · <Money v={r.hourly_rate} />/ساعة</div></div>} />}
      {sec === 'lockers' && <LockersAdmin />}
      {sec === 'discounts' && <Crud table="discounts" noun="عرض" defaults={{ type: 'percent', value: 10, scope: 'all' }} fields={[
        { k: 'name', label: 'الاسم', required: true }, { k: 'type', label: 'النوع', type: 'select', options: [['percent', 'نسبة %'], ['fixed', 'مبلغ ثابت ₪']] },
        { k: 'value', label: 'القيمة', type: 'number' }, { k: 'scope', label: 'يُطبّق على', type: 'select', options: [['all', 'كل الفاتورة'], ['sessions', 'الجلسات فقط'], ['cafeteria', 'الكافيتريا فقط']] },
        { k: 'auto', label: 'تطبيق تلقائي', type: 'select', options: [[null, 'لا (بالكود أو يدويًا)'], ['first_visit', 'أول زيارة'], ['birthday', 'عيد الميلاد'], ['time_window', 'فترة زمنية']] },
        { k: 'code', label: 'كود الخصم (اختياري)', placeholder: 'EXAM10' },
        { k: 'window_start', label: 'من الساعة', type: 'time', show: v => v.auto === 'time_window' }, { k: 'window_end', label: 'إلى الساعة', type: 'time', show: v => v.auto === 'time_window' },
        { k: 'valid_from', label: 'صالح من', type: 'date' }, { k: 'valid_to', label: 'صالح حتى', type: 'date' }]}
        line={d => <div class="grow"><div class="t">{d.name} {d.code && <span class="chip num">{d.code}</span>}</div><div class="s">{d.type === 'percent' ? `${d.value}%` : money(d.value)} · {d.auto ? 'تلقائي' : 'بالكود/يدوي'}</div></div>} />}
      {sec === 'staff' && <StaffAdmin />}
    </div>
  );
}

// ---------- المزامنة والجهاز ----------
export function SyncPage({ onExitDemo }) {
  useStore();
  const st = S.sync.state;
  const L = { ok: 'متزامن', syncing: 'جارٍ المزامنة…', offline: 'بدون اتصال — العمل محفوظ على الجهاز', error: 'تعذّرت المزامنة', auth: 'يلزم تسجيل الدخول من جديد', errors: 'عمليات مرفوضة', idle: '—' };
  const NAMES = { sessions: 'جلسة', invoices: 'فاتورة', invoice_lines: 'بند', payments: 'دفعة', customers: 'عميل', products: 'منتج', stock_moves: 'مخزون', expenses: 'مصروف', shifts: 'وردية', memberships: 'اشتراك', room_bookings: 'حجز', locker_rentals: 'لوكر', staff: 'موظف', roles: 'دور', spaces: 'إعدادات' };
  if (S.meta.demo) return (
    <div class="stack" style="gap:16px"><h1>وضع التجربة</h1>
      <div class="card stack"><div class="alert info"><Icon n="shield" />أنت في وضع التجربة: كل البيانات محفوظة على هذا الجهاز فقط ولا تُرسل لأي خادم.</div>
        <button class="btn pri" onClick={onExitDemo}>الخروج وإنشاء مساحة حقيقية</button></div></div>);
  return (
    <div class="stack" style="gap:16px">
      <h1>المزامنة والجهاز</h1>
      <div class="card stack">
        <div class="row between"><b>الحالة</b><span class={`chip ${st === 'ok' ? 'ok' : st === 'syncing' ? 'info' : st === 'offline' ? 'warn' : 'bad'}`}>{L[st] || st}</span></div>
        {S.sync.error && <div class="alert bad small">{S.sync.error}</div>}
        <div class="row between small"><span class="muted">آخر مزامنة</span><span>{S.meta.last_sync ? fmtDateTime(S.meta.last_sync) : '—'}</span></div>
        <div class="row between small"><span class="muted">بانتظار الإرسال</span><b class="num">{S.outbox.filter(o => !o.applied).length}</b></div>
        <div class="row between small"><span class="muted">الحساب</span><span class="num">{S.meta.username}@{S.meta.space_code}</span></div>
        <div class="row"><button class="btn pri" onClick={() => syncNow()}><Icon n="sync" />مزامنة الآن</button>
          <button class="btn" onClick={() => syncNow({ full: true })}>إعادة تحميل كاملة</button></div>
      </div>
      {S.outbox.length > 0 && <div class="card stack"><h3>العمليات المحلية</h3>
        <div class="list">{S.outbox.slice(-60).reverse().map(o => <div class="li" key={o.seq} style="cursor:default">
          <div class="grow"><div class="t">{NAMES[o.table] || o.table}</div><div class="s">{fmtDateTime(o.at)}{o.error ? ` · ${o.error}` : ''}</div></div>
          {o.error ? <button class="btn sm danger" onClick={async () => { if (await confirmBox('تجاهل هذه العملية؟ ستُستبدل بنسخة الخادم.', { danger: true, ok: 'تجاهل' })) discardOp(o.seq); }}>تجاهل</button>
            : <span class="chip warn">بانتظار</span>}</div>)}</div></div>}
      <div class="card stack">
        <h3>تسجيل الخروج</h3>
        <div class="small muted">لتبديل الموظف على هذا الجهاز. يجب إرسال كل العمليات أولًا.</div>
        <button class="btn danger" onClick={async () => {
          try { await logout(); } catch (e) {
            if (await confirmBox(`${e.message}\nالخروج الآن سيحذف هذه العمليات نهائيًا.`, { danger: true, ok: 'خروج وحذف' })) await logout(true);
          }
        }}><Icon n="logout" />تسجيل الخروج</button>
      </div>
    </div>
  );
}
