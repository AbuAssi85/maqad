// الجرس وإعدادات الإشعارات وصفحة تذكير العملاء بالواتساب
import { h } from 'preact';
import { useState } from 'preact/hooks';
import { useStore, Icon, Modal, Field, Money, NumIn, Empty, toast, Seg } from './kit';
import { S, get, can, modOn, setMeta, currentBranch } from '../lib/store';
import { waLink, fmtDateTime, money } from '../lib/util';
import {
  KINDS, computeAlerts, unread, markRead, prefs, setPrefs, deviceSupport, enableDevice, testNotification,
  membershipsDue, lockersDue, debtors, whenText, tpl, fill, spaceName, refreshNow,
} from '../lib/alerts';

// ---------- الجرس ----------
// زر الجرس في الهيدر؛ النافذة تُرسم خارج الهيدر (في App) حتى لا يغطيها شريط التنقل
export function Bell({ onOpen }) {
  useStore();
  const n = unread(computeAlerts()).length;
  return <button class="top-btn bell" onClick={() => { onOpen(); refreshNow(); }} aria-label={n ? `التنبيهات: ${n} جديدة` : 'التنبيهات'} title="التنبيهات">
    <Icon n="bell" />{n > 0 && <span class="badge num">{n > 99 ? '99+' : n}</span>}
  </button>;
}

export function AlertsPanel({ go, onClose }) {
  useStore();
  const list = computeAlerts();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const read = S.meta.alerts_read || {};
  const p = prefs(); const dev = deviceSupport();
  const openAlert = async (a) => {
    await markRead([a.id]);
    if (a.tab) window.__maqadRemTab = a.tab;
    onClose(); if (a.route) go(a.route);
  };
  const un = list.filter(a => !read[a.id]);
  return (
    <Modal title="التنبيهات" onClose={onClose} footer={<>
      <button class="btn" onClick={() => setSettingsOpen(true)}><Icon n="gear" />إعدادات الإشعارات</button>
      {un.length > 0 && <button class="btn pri" onClick={() => markRead(un.map(a => a.id))}><Icon n="check" />تعليم الكل كمقروء</button>}
    </>}>
      <div class="stack" style="gap:12px">
        {!(p.device && dev === 'granted') && dev !== 'denied' && <div class="alert info"><Icon n="bell" />
          <div class="grow">فعّل إشعارات الجهاز لتصلك هذه التنبيهات حتى وأنت في تطبيق آخر.</div>
          <button class="btn sm pri" onClick={() => setSettingsOpen(true)}>تفعيل</button></div>}
        {list.length ? <div class="list">{list.map(a => (
          <button class={`li alert-row ${read[a.id] ? 'read' : ''}`} key={a.id} onClick={() => openAlert(a)}>
            <span class={`alert-ico ${a.level}`}><Icon n={KINDS[a.kind]?.[1] || 'bell'} /></span>
            <div class="grow" style="min-width:0"><div class="t">{a.title}</div>{a.body && <div class="s">{a.body}</div>}</div>
            {!read[a.id] && <span class="dot-new" aria-label="جديد" />}
          </button>))}</div>
          : <Empty icon="check">لا توجد تنبيهات الآن</Empty>}
      </div>
      {settingsOpen && <NotifSettings onClose={() => setSettingsOpen(false)} />}
    </Modal>
  );
}

// ---------- إعدادات الإشعارات (لكل جهاز) ----------
export function NotifSettings({ onClose }) {
  useStore();
  const p = prefs(); const dev = deviceSupport();
  const [busy, setBusy] = useState(false);
  const kinds = Object.entries(KINDS).filter(([k]) => relevant(k));
  return (
    <Modal title="إعدادات الإشعارات" onClose={onClose} footer={<button class="btn pri" onClick={onClose}>تم</button>}>
      <div class="stack">
        <div class="card flat stack">
          <h3>إشعارات هذا الجهاز</h3>
          {dev === 'ios' ? <div class="small">على iPhone وiPad: افتح الموقع في Safari، ثم «مشاركة» ← «إضافة إلى الشاشة الرئيسية»، وافتح مقعد من أيقونته ثم فعّل الإشعارات من هنا (يتطلب iOS 16.4 أو أحدث).</div>
            : dev === 'none' ? <div class="small">هذا المتصفح لا يدعم الإشعارات. استخدم Chrome أو Edge أو Firefox.</div>
              : dev === 'denied' ? <div class="small">الإشعارات محظورة لهذا الموقع. اسمح بها من إعدادات المتصفح (رمز القفل بجانب الرابط ← الإشعارات ← سماح)، ثم أعد فتح هذه الصفحة.</div>
                : p.device && dev === 'granted' ? <>
                  <div class="row between"><span class="chip ok"><Icon n="check" />مفعّلة</span>
                    <div class="row" style="gap:8px"><button class="btn sm" onClick={testNotification}>إشعار تجريبي</button>
                      <button class="btn sm ghost" onClick={() => setPrefs({ device: false })}>إيقاف</button></div></div>
                  <div class="small muted">تصل والتطبيق مفتوح أو في الخلفية. للتأكد من وصولها على الجوال ثبّت مقعد على الشاشة الرئيسية.</div>
                </> : <>
                  <div class="small muted">ستظهر التنبيهات على شاشة الجوال أو الكمبيوتر كإشعار، والضغط عليها يفتح الصفحة المعنية.</div>
                  <button class="btn pri" disabled={busy} onClick={async () => {
                    setBusy(true); const r = await enableDevice(); setBusy(false);
                    if (r === 'granted') toast('فُعّلت إشعارات الجهاز', 'ok'); else if (r === 'denied') toast('رُفض الإذن من المتصفح', 'bad');
                  }}><Icon n="bell" />تفعيل إشعارات الجهاز</button>
                </>}
        </div>
        <div class="stack" style="gap:6px">
          <h3>ما الذي ينبّهك؟</h3>
          {kinds.map(([k, [l, i]]) => <label class="check card flat tight" key={k}>
            <input type="checkbox" checked={!p.off[k]} onChange={e => setPrefs({ off: { ...p.off, [k]: !e.target.checked } })} />
            <Icon n={i} style="width:18px;height:18px" /><span class="grow">{l}</span></label>)}
        </div>
        {relevant('session') && <Field label="نبّهني إذا تجاوزت الجلسة (ساعات)"><NumIn value={String(p.long_hours)} onInput={v => setPrefs({ long_hours: Math.max(1, Number(v) || 8) })} /></Field>}
        <div class="small muted">هذه الإعدادات لهذا الجهاز فقط، ولكل موظف أن يختار ما يناسبه.</div>
      </div>
    </Modal>
  );
}
function relevant(k) {
  switch (k) {
    case 'sub': return !S.meta.demo && (can('settings.manage') || get('staff', S.meta.staff_id)?.is_owner);
    case 'sync': return true;
    case 'shift': return modOn('shifts') && can('shifts.manage');
    case 'session': return modOn('sessions') && can('sessions.manage');
    case 'booking': return modOn('rooms') && can('rooms.manage');
    case 'membership': return modOn('memberships') && can('memberships.sell');
    case 'locker': return modOn('lockers') && can('lockers.manage');
    case 'stock': return modOn('cafeteria') && (can('inventory.manage') || can('cafeteria.sell'));
    case 'debt': return can('payments.collect');
    case 'platform': return !!S.meta.is_pa && !S.meta.demo;
    default: return false;
  }
}

// ---------- تذكير العملاء بالواتساب ----------
export function Reminders() {
  useStore();
  const tabs = [
    modOn('memberships') && ['membership', 'الاشتراكات'],
    modOn('lockers') && ['locker', 'اللوكرز'],
    ['debt', 'الديون'],
  ].filter(Boolean);
  const [tab, setTab] = useState(() => { const t = window.__maqadRemTab; window.__maqadRemTab = null; return tabs.some(x => x[0] === t) ? t : tabs[0][0]; });
  const [ahead, setAhead] = useState(3);
  const b = currentBranch();
  const sent = S.meta.reminded || {};
  const sp = spaceName();
  const items = tab === 'membership'
    ? membershipsDue(ahead, 7).map(({ m, d, c }) => ({ key: `membership:${m.id}:${m.ends_on}`, c, detail: `${m.name} · ${whenText(d, m.ends_on)}`, late: d < 0,
      text: fill(tpl('tpl_membership'), { 'الاسم': c.name, 'الاشتراك': m.name, 'المساحة': sp, 'الموعد': whenText(d, m.ends_on), 'التاريخ': m.ends_on }) }))
    : tab === 'locker'
      ? lockersDue(ahead, b?.id).map(({ r, d, c, l }) => ({ key: `locker:${r.id}:${r.ends_on}`, c, detail: `لوكر ${l?.code || ''} · ${whenText(d, r.ends_on)}`, late: d < 0,
        text: fill(tpl('tpl_locker'), { 'الاسم': c.name, 'اللوكر': l?.code || '', 'المساحة': sp, 'الموعد': whenText(d, r.ends_on), 'التاريخ': r.ends_on }) }))
      : debtors().map(({ c, amount }) => ({ key: `debt:${c.id}:${amount}`, c, detail: <>دين <Money v={amount} /></>, late: true,
        text: fill(tpl('tpl_debt'), { 'الاسم': c.name, 'المبلغ': money(amount), 'المساحة': sp }) }));
  const mark = async (k) => setMeta('reminded', { ...(S.meta.reminded || {}), [k]: new Date().toISOString() });
  const withPhone = items.filter(x => x.c.phone);
  const next = withPhone.find(x => !sent[x.key]);
  return (
    <div class="stack" style="gap:14px">
      <div><h1>تذكير العملاء</h1><div class="small muted">كل ضغطة تفتح واتساب برسالة جاهزة، وتضغط «إرسال» من واتساب.</div></div>
      <div class="tabs">{tabs.map(([k, l]) => <button key={k} class={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab !== 'debt' && <Seg value={ahead} onChange={setAhead} options={[[1, 'حتى الغد'], [3, 'خلال 3 أيام'], [7, 'خلال أسبوع']]} />}
      {next && <a class="btn pri block" href={waLink(next.c.phone, next.text)} target="_blank" rel="noopener" onClick={() => mark(next.key)}>
        <Icon n="msg" />التالي: {next.c.name} ({withPhone.filter(x => !sent[x.key]).length} بانتظار التذكير)</a>}
      {items.length ? <div class="card tight"><div class="list">{items.map(x => (
        <div class="li" key={x.key} style="cursor:default">
          <div class="grow" style="min-width:0">
            <div class="t">{x.c.name} {sent[x.key] && <span class="chip ok" title={fmtDateTime(sent[x.key])}><Icon n="check" style="width:13px;height:13px" />ذُكّر</span>}</div>
            <div class="s" style={x.late ? 'color:var(--red)' : ''}>{x.detail}</div>
            {!x.c.phone && <div class="s">لا يوجد رقم جوال</div>}
          </div>
          {x.c.phone ? <a class={`btn sm ${sent[x.key] ? '' : 'soft'}`} href={waLink(x.c.phone, x.text)} target="_blank" rel="noopener" onClick={() => mark(x.key)}><Icon n="msg" />واتساب</a>
            : <button class="btn sm" onClick={async () => { try { await navigator.clipboard.writeText(x.text); toast('نُسخت الرسالة', 'ok'); } catch { toast('تعذّر النسخ', 'bad'); } }}>نسخ</button>}
        </div>))}</div></div>
        : <Empty icon="check">{tab === 'debt' ? 'لا توجد ديون على العملاء' : 'لا يوجد ما يحتاج تذكيرًا في هذه الفترة'}</Empty>}
      {can('settings.manage') && <div class="small muted">تعديل نص الرسائل من «الإعدادات ← المساحة ← رسائل التذكير».</div>}
    </div>
  );
}
