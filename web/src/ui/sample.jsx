// توليد وحذف بيانات تجريبية داخل المساحة الحقيقية (للمالك ومن يدير الإعدادات)
import { h } from 'preact';
import { useState } from 'preact/hooks';
import { useStore, Icon, toast, confirmBox } from './kit';
import { S, live, get, can, settings, me, sampleData, isSample } from '../lib/store';

export const canSample = () => !S.meta.demo && (me().staff?.is_owner || can('settings.manage'));
export const sampleCount = () => live('customers').filter(c => isSample(c.id)).length;
export const sampleActive = () => !!settings().sample?.active || sampleCount() > 0;

export async function generateSample(setBusy) {
  const sp = get('spaces', S.meta.space_id)?.name || 'مساحتك';
  if (!(await confirmBox(`إضافة بيانات تجريبية إلى «${sp}»؟\nستظهر في الشاشات والتقارير حتى تحذفها، ويمكن حذفها بضغطة واحدة.`, { ok: 'توليد البيانات' }))) return;
  setBusy?.(true);
  try {
    const r = await sampleData('create');
    toast(`أُضيف ${r.customers} عميلًا و${r.visits} زيارة تجريبية`, 'ok');
  } catch (e) { toast(e.message, 'bad'); } finally { setBusy?.(false); }
}
export async function deleteSample(setBusy) {
  const n = sampleCount();
  if (!(await confirmBox(`حذف كل البيانات التجريبية؟\nيشمل ${n || 'كل'} العملاء التجريبيين وفواتيرهم وجلساتهم واشتراكاتهم، وأي عملية سجّلتها عليهم أثناء التجربة. بياناتك الحقيقية لا تتأثر، ولا يمكن التراجع.`, { danger: true, ok: 'حذف البيانات التجريبية' }))) return;
  setBusy?.(true);
  try {
    const r = await sampleData('delete');
    toast(`حُذفت البيانات التجريبية (${r.deleted} سجلًّا)`, 'ok');
  } catch (e) { toast(e.message, 'bad'); } finally { setBusy?.(false); }
}

// بطاقة في الإعدادات ← المساحة
export function SampleCard() {
  useStore();
  const [busy, setBusy] = useState(false);
  if (!canSample()) return null;
  const active = sampleActive(); const n = sampleCount();
  return (
    <div class="card stack">
      <h3>بيانات تجريبية</h3>
      {active ? <>
        <div class="alert"><Icon n="alert" /><span>البيانات التجريبية موجودة في مساحتك{n ? ` (${n} عميلًا تجريبيًا)` : ''}. احذفها قبل بدء العمل الحقيقي.</span></div>
        <div class="small muted">يُحذف كل ما يخص العملاء التجريبيين، بما فيه أي عملية سجّلتها عليهم أثناء التجربة، ويُحذف من كل الأجهزة. بياناتك الحقيقية لا تتأثر.</div>
        <button class="btn danger" disabled={busy} onClick={() => deleteSample(setBusy)}><Icon n="trash" />{busy ? 'جارٍ الحذف…' : 'حذف البيانات التجريبية'}</button>
      </> : <>
        <div class="small muted">تضيف 14 عميلًا وزيارات آخر أسبوع وجلسات جارية الآن، واشتراكات ولوكرز وحجوزات ومصروفات، لتجرّب الشاشات والتقارير بأرقام قريبة من الواقع. كل ما يُضاف معلَّم ليُحذف بضغطة دون المساس ببياناتك.</div>
        <button class="btn pri" disabled={busy} onClick={() => generateSample(setBusy)}><Icon n="bolt" />{busy ? 'جارٍ التوليد…' : 'توليد بيانات تجريبية'}</button>
      </>}
    </div>
  );
}

// تنبيه في الرئيسية: بيانات تجريبية مفعّلة، أو مساحة فارغة يمكن تجربتها
export function SampleHomeHint({ go }) {
  useStore();
  const [busy, setBusy] = useState(false);
  if (!canSample()) return null;
  if (sampleActive()) return <div class="alert info"><Icon n="bolt" /><span class="grow">تعرض المساحة بيانات تجريبية — احذفها قبل بدء العمل الحقيقي</span>
    <button class="btn sm" disabled={busy} onClick={() => deleteSample(setBusy)}>{busy ? '…' : 'حذف'}</button></div>;
  if (live('customers').length === 0 && live('sessions').length === 0) return <div class="alert info"><Icon n="bolt" />
    <span class="grow">مساحتك فارغة. جرّب الشاشات والتقارير ببيانات تجريبية تحذفها لاحقًا بضغطة</span>
    <button class="btn sm pri" disabled={busy} onClick={() => generateSample(setBusy)}>{busy ? '…' : 'توليد'}</button></div>;
  return null;
}
