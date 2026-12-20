import { chromium } from '../web/node_modules/playwright-core/index.mjs';
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
await ctx.grantPermissions(['notifications'], { origin: 'http://localhost:4173' });
await ctx.addInitScript(() => {
  window.__shown = [];
  const N = function (t, o) { window.__shown.push(t + ' — ' + (o?.body || '')); return { close() {} }; };
  N.permission = 'granted'; N.requestPermission = async () => 'granted';
  window.Notification = N;
});
const p = await ctx.newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto('http://localhost:4173/'); await p.waitForTimeout(600);
await p.getByRole('button', { name: 'تجربة بدون حساب' }).click(); await p.waitForTimeout(1500);
const badge = async () => (await p.locator('.bell .badge').count()) ? await p.locator('.bell .badge').innerText() : '0';
console.log('badge:', await badge());
await p.screenshot({ path: new URL('../shots/n-header.png', import.meta.url).pathname, clip: { x: 0, y: 0, width: 390, height: 70 } });
await p.locator('.bell').click(); await p.waitForTimeout(500);
const titles = await p.locator('.alert-row .t').allInnerTexts();
console.log('alerts:', titles.length, '\n  ' + titles.join('\n  '));
await p.screenshot({ path: new URL('../shots/n-panel.png', import.meta.url).pathname });
// open the debts alert → reminders page, debt tab
await p.locator('.alert-row', { hasText: 'ديون' }).click(); await p.waitForTimeout(500);
console.log('route:', await p.evaluate(() => location.hash), '| tab on:', await p.locator('.tabs button.on').innerText(), '| badge now:', await badge());
const href = await p.locator('.li a.btn').first().getAttribute('href');
console.log('wa link:', decodeURIComponent(href).slice(0, 140));
await p.screenshot({ path: new URL('../shots/n-rem.png', import.meta.url).pathname });
await p.locator('.tabs button', { hasText: 'اللوكرز' }).click(); await p.waitForTimeout(300);
console.log('lockers rows:', await p.locator('.li').count(), '|', (await p.locator('.li .s').allInnerTexts()).slice(0, 2).join(' | '));
await p.locator('.tabs button', { hasText: 'الاشتراكات' }).click(); await p.getByRole('button', { name: 'خلال أسبوع', exact: true }).click(); await p.waitForTimeout(300);
console.log('memberships rows (7d):', await p.locator('.li').count(), '|', (await p.locator('.li .s').allInnerTexts()).slice(0, 2).join(' | '));
// clicking marks reminded
await p.locator('.tabs button', { hasText: 'اللوكرز' }).click(); await p.waitForTimeout(300);
const [popup] = await Promise.all([p.waitForEvent('popup').catch(() => null), p.locator('.li a.btn').first().click()]);
if (popup) await popup.close();
await p.waitForTimeout(300);
console.log('marked:', await p.locator('.li .chip.ok').count());
// template edit
await p.evaluate(() => { location.hash = 'config'; }); await p.waitForTimeout(500);
const ta = p.locator('textarea').nth(2);
await ta.fill('أهلًا {الاسم}، عليك {المبلغ} لدى {المساحة}.'); await p.getByRole('button', { name: 'حفظ الرسائل' }).click(); await p.waitForTimeout(400);
await p.evaluate(() => { location.hash = 'reminders'; }); await p.waitForTimeout(300);
await p.locator('.tabs button', { hasText: 'الديون' }).click(); await p.waitForTimeout(300);
console.log('custom tpl:', decodeURIComponent(await p.locator('.li a.btn').first().getAttribute('href')).split('text=')[1]);
// enable device notifications
await p.locator('.bell').click(); await p.waitForTimeout(300);
await p.getByRole('button', { name: 'إعدادات الإشعارات' }).click(); await p.waitForTimeout(300);
await p.getByRole('button', { name: 'تفعيل إشعارات الجهاز' }).click(); await p.waitForTimeout(800);
console.log('after enable shown:', await p.evaluate(() => window.__shown));
await p.screenshot({ path: new URL('../shots/n-settings.png', import.meta.url).pathname });
// lower long-session threshold → new alerts → device notification on next tick
await p.locator('.modal').last().locator('input[inputmode], input').last().fill('2'); await p.waitForTimeout(300);
await p.locator('.modal').last().getByRole('button', { name: 'تم' }).click(); await p.locator('.modal-head .btn').first().click(); await p.waitForTimeout(300);
await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await p.waitForTimeout(1500);
console.log('after tick shown:', await p.evaluate(() => window.__shown.slice(1)));
console.log('badge:', await badge());
console.log('errors', errs); await b.close();
