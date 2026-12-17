// يحاكي خادم Supabase (المصادقة + RPC) لاختبار المزامنة وانقطاع الإنترنت في الواجهة
import { chromium } from '/home/claude/maqad/web/node_modules/playwright-core/index.mjs';
const BASE = 'https://xswtlrtukfaegptmmpov.supabase.co';
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (sub) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub, role: 'authenticated', aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600, email: 'owner@gaza1.maqad.app' })}.sig`;
let rv = 100; const db = {}; const ops = new Set(); let pushCalls = 0, pullCalls = 0;
const put = (t, r) => { db[t] = db[t] || new Map(); const prev = db[t].get(r.id) || {}; db[t].set(r.id, { ...prev, ...r, rv: ++rv }); };
const space = 'sp-1', branch = 'br-1', staff = 'st-1', plan = 'rp-1', prod = 'pr-1';
put('spaces', { id: space, code: 'gaza1', name: 'مساحة غزة', modules: {}, settings: { round_to: 1, bank_providers: ['بنك فلسطين'], wallet_providers: ['PalPay'] } });
put('branches', { id: branch, space_id: space, name: 'الفرع الرئيسي', seats: 20, deleted: false });
put('staff', { id: staff, space_id: space, username: 'owner', full_name: 'مالك الاختبار', is_owner: true, active: true });
put('rate_plans', { id: plan, space_id: space, name: 'بالساعة', hourly_rate: 4, rounding_minutes: 15, grace_minutes: 5, min_charge: 2, daily_cap: 20, is_default: true, deleted: false });
put('products', { id: prod, space_id: space, name: 'قهوة', category: 'مشروبات', price: 5, cost: 2, track_stock: true, low_stock: 2, deleted: false });
put('stock', { id: 'stk-1', space_id: space, branch_id: branch, product_id: prod, qty: 10 });

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
await ctx.route(BASE + '/**', async (route) => {
  const req = route.request(); const url = new URL(req.url());
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: cors });
  const json = (b, s = 200) => route.fulfill({ status: s, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(b) });
  const body = req.postData() ? JSON.parse(req.postData()) : {};
  if (url.pathname === '/auth/v1/token') {
    if (body.password !== 'Secret123') return json({ error: 'invalid_grant', error_description: 'Invalid login credentials', msg: 'Invalid login credentials' }, 400);
    return json({ access_token: jwt('u1'), token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r1', user: { id: 'u1', aud: 'authenticated', role: 'authenticated', email: body.email } });
  }
  if (url.pathname === '/auth/v1/user') return json({ id: 'u1', aud: 'authenticated', role: 'authenticated', email: 'owner@gaza1.maqad.app' });
  if (url.pathname === '/auth/v1/logout') return route.fulfill({ status: 204, headers: cors });
  if (url.pathname === '/rest/v1/rpc/mq_me') return json([{ staff: db.staff.get(staff), space: db.spaces.get(space), perms: [] }]);
  if (url.pathname === '/rest/v1/rpc/mq_sync_push') {
    pushCalls++;
    return json(body.p_ops.map(o => {
      if (ops.has(o.op_id)) return { op_id: o.op_id, ok: true, dup: true };
      if (o.table === 'invoice_lines' && !db.invoices?.has(o.row.invoice_id)) return { op_id: o.op_id, ok: false, error: 'الفاتورة غير موجودة' };
      ops.add(o.op_id); const { rv: _x, ...row } = o.row; put(o.table, row);
      if (o.table === 'invoice_lines' && row.product_id) { const s = db.stock.get('stk-1'); put('stock', { ...s, qty: s.qty - row.qty }); }
      return { op_id: o.op_id, ok: true };
    }));
  }
  if (url.pathname === '/rest/v1/rpc/mq_sync_pull') {
    pullCalls++;
    const tables = {}; let max = body.p_since;
    for (const [t, m] of Object.entries(db)) { tables[t] = [...m.values()].filter(r => r.rv > body.p_since); for (const r of tables[t]) max = Math.max(max, r.rv); }
    return json({ cursor: max, tables, server_time: new Date().toISOString() });
  }
  return json({ error: 'not mocked ' + url.pathname }, 404);
});
const page = await ctx.newPage();
page.on('pageerror', e => console.log('PAGEERROR', e.message));
await page.goto('http://localhost:4173/'); await page.waitForTimeout(600);
// دخول بكلمة خاطئة ثم صحيحة
const f = page.locator('form input');
await f.nth(0).fill('gaza1'); await f.nth(1).fill('owner'); await f.nth(2).fill('wrong');
await page.getByRole('button', { name: 'دخول' }).click(); await page.waitForTimeout(500);
console.log('WRONG PW toast:', await page.locator('.toast').allInnerTexts());
await f.nth(2).fill('Secret123');
await page.getByRole('button', { name: 'دخول' }).click(); await page.waitForTimeout(1200);
console.log('LOGGED IN, heading:', await page.locator('h1').first().innerText(), '| sync:', await page.locator('.sync').innerText());
// ---- انقطاع الإنترنت ----
await ctx.setOffline(true); await page.evaluate(() => window.dispatchEvent(new Event('offline'))); await page.waitForTimeout(200);
await page.getByRole('button', { name: 'بدء جلسة' }).click();
await page.locator('.modal input').first().fill('زبون');
await page.locator('.modal input').nth(1).fill('أحمد بدون نت');
await page.getByRole('button', { name: 'ابدأ الآن' }).click(); await page.waitForTimeout(300);
await page.locator('.sess').first().getByRole('button', { name: 'طلب' }).click();
await page.locator('.modal .prod').first().click(); await page.locator('.modal .prod').first().click();
await page.locator('.modal .cart .btn.pri').click(); await page.waitForTimeout(300);
await page.locator('.sess').first().getByRole('button', { name: 'إنهاء وحساب' }).click(); await page.waitForTimeout(300);
await page.locator('.modal .payrow input').nth(0).fill('20');
await page.locator('.modal-foot .btn.pri').click(); await page.waitForTimeout(300);
await page.locator('.modal-foot .btn.pri').click(); await page.waitForTimeout(200);
console.log('OFFLINE sync chip:', await page.locator('.sync').innerText(), '| pushCalls so far', pushCalls);
await page.screenshot({ path: '/home/claude/maqad/shots/31-offline.png' });
// ---- عودة الإنترنت ----
await ctx.setOffline(false); await page.evaluate(() => window.dispatchEvent(new Event('online'))); await page.waitForTimeout(2500);
console.log('ONLINE sync chip:', await page.locator('.sync').innerText(), '| push', pushCalls, 'pull', pullCalls);
const inv = [...(db.invoices?.values() || [])];
console.log('SERVER invoices:', inv.map(i => `${i.status}/${i.guest_name}`).join(', '));
console.log('SERVER lines:', [...(db.invoice_lines?.values() || [])].map(l => `${l.kind}:${l.amount}`).join(', '));
console.log('SERVER payments:', [...(db.payments?.values() || [])].map(p => `${p.method}:${p.amount}`).join(', '));
console.log('SERVER sessions:', [...(db.sessions?.values() || [])].map(s => s.status).join(', '), '| stock', db.stock.get('stk-1').qty);
// تغيير من جهاز آخر يصل بالمزامنة
put('customers', { id: 'c-remote', space_id: space, name: 'عميل من جهاز آخر', phone: '0590000001', code: 'C-1', deleted: false, tags: [] });
await page.goto('http://localhost:4173/#customers'); await page.waitForTimeout(300);
await page.evaluate(() => window.dispatchEvent(new Event('online'))); await page.waitForTimeout(1500);
console.log('REMOTE customer visible:', await page.getByText('عميل من جهاز آخر').count());
await page.goto('http://localhost:4173/#cafe'); await page.waitForTimeout(400);
console.log('STOCK shown:', await page.locator('.prod').first().innerText());
await browser.close();
