import { chromium } from '../web/node_modules/playwright-core/index.mjs';
const out = new URL('../shots/', import.meta.url).pathname;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, locale: 'ar', timezoneId: 'Asia/Gaza' });
const page = await ctx.newPage();
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('PAGEERROR ' + e.message));
const shot = (n, full = false) => page.screenshot({ path: out + n + '.png', fullPage: full });
const click = async (text, opts = {}) => { await page.getByText(text, { exact: opts.exact ?? false }).first().click(); await page.waitForTimeout(250); };
await page.goto('http://localhost:4173/');
await page.waitForTimeout(800);
await shot('01-login');
await click('تجربة بدون حساب');
await page.waitForTimeout(800);
await shot('02-home', true);
// بدء جلسة لعميل جديد
await click('بدء جلسة', { exact: true });
await page.getByRole('button', { name: 'عميل جديد' }).click();
await page.locator('.modal input').nth(0).fill('سامي التجريبي');
await page.locator('.modal input').nth(1).fill('٠٥٩٩١٢٣٤٥٦');
await click('حفظ واختيار');
await shot('03-start');
await click('ابدأ الآن');
await page.waitForTimeout(400);
// طلب من الكافيتريا على أول جلسة
await page.locator('.sess').first().getByRole('button', { name: 'طلب' }).click();
await page.locator('.modal .prod').nth(0).click();
await page.locator('.modal .prod').nth(0).click();
await page.locator('.modal .prod').nth(3).click();
await shot('04-order');
await page.locator('.modal .cart .btn.pri').click();
await page.waitForTimeout(300);
// إنهاء وحساب لجلسة نشطة قديمة (الثانية في القائمة)
await page.locator('.sess').nth(2).getByRole('button', { name: 'إنهاء وحساب' }).click();
await page.waitForTimeout(300);
await shot('05-checkout', true);
const due = await page.locator('.modal .kpi.hero .v').innerText();
console.log('DUE', due);
// دفع جزء بالتطبيق البنكي والباقي كاش بزيادة
await page.locator('.modal .paytile', { hasText: 'تطبيق بنكي' }).click();
await page.getByLabel('مبلغ تطبيق بنكي').fill('3');
await page.locator('.modal .paytile', { hasText: 'كاش' }).click();
await page.getByLabel('مبلغ كاش').fill('50');
await page.waitForTimeout(200);
await shot('06-checkout-paid', true);
await page.locator('.modal-foot .btn.pri').click();
await page.waitForTimeout(400);
await shot('07-receipt');
await page.locator('.modal-foot .btn.pri').click();
// العملاء
await page.goto('http://localhost:4173/#customers'); await page.waitForTimeout(500);
await shot('08-customers', true);
await page.locator('.tabs button').nth(2).click(); await page.waitForTimeout(200);
await page.locator('.li').first().click(); await page.waitForTimeout(300);
await shot('09-profile', true);
await page.keyboard.press('Escape');
// الإدارة
await page.goto('http://localhost:4173/#dashboard'); await page.waitForTimeout(600);
await shot('10-dashboard', true);
await page.goto('http://localhost:4173/#reports'); await page.waitForTimeout(600);
await shot('11-reports', true);
await page.goto('http://localhost:4173/#lockers'); await page.waitForTimeout(400);
await shot('12-lockers', true);
await page.goto('http://localhost:4173/#rooms'); await page.waitForTimeout(400);
await shot('13-rooms', true);
await page.goto('http://localhost:4173/#config'); await page.waitForTimeout(400);
await shot('14-settings', true);
await page.locator('.tabs button', { hasText: 'الموظفون' }).click(); await page.waitForTimeout(300);
await shot('15-staff', true);
await page.goto('http://localhost:4173/#shift'); await page.waitForTimeout(400);
await shot('16-shift', true);
await page.goto('http://localhost:4173/#more'); await page.waitForTimeout(400);
await shot('17-more');
await page.goto('http://localhost:4173/#cafe'); await page.waitForTimeout(400);
await shot('18-cafe', true);
// سطح المكتب
await page.setViewportSize({ width: 1366, height: 860 });
await page.goto('http://localhost:4173/#home'); await page.waitForTimeout(600);
await shot('19-desktop-home');
await page.goto('http://localhost:4173/#dashboard'); await page.waitForTimeout(600);
await shot('20-desktop-dash');
// إعادة التحميل: هل البيانات محفوظة؟
await page.reload(); await page.waitForTimeout(800);
console.log('AFTER RELOAD sessions:', await page.locator('.sess').count(), 'title:', await page.title());
console.log('ERRORS', JSON.stringify(errors, null, 1));
await browser.close();
