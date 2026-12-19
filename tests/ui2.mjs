import { chromium } from '../web/node_modules/playwright-core/index.mjs';
const out = new URL('../shots/', import.meta.url).pathname;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ar', timezoneId: 'Asia/Gaza' });
const page = await ctx.newPage();
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('PAGEERROR ' + e.message));
const shot = (n, full = false) => page.screenshot({ path: out + n + '.png', fullPage: full });
await page.goto('http://localhost:4173/'); await page.waitForTimeout(600);
await page.getByText('تجربة بدون حساب').click(); await page.waitForTimeout(700);
await shot('21-home-top');
// افتح الوردية
await page.getByText('فتح الوردية').first().click(); await page.waitForTimeout(300);
await page.locator('main input').first().fill('100');
await page.getByRole('button', { name: 'فتح الوردية' }).click(); await page.waitForTimeout(300);
await page.goto('http://localhost:4173/#home'); await page.waitForTimeout(400);
// إنهاء جلسة نور القدوة (طلبات + وقت)، دفع بنكي جزئي + كاش زيادة → الباقي للرصيد
const card = page.locator('.sess', { hasText: 'نور القدوة' });
await card.getByRole('button', { name: 'إنهاء وحساب' }).click(); await page.waitForTimeout(300);
const due = await page.locator('.modal .kpi.hero .v').innerText(); console.log('DUE', due);
await page.locator('.modal').evaluate(el => el.scrollTo(0, 0));
await shot('22-checkout-top');
await page.locator('.modal .paytile', { hasText: 'تطبيق بنكي' }).click();
await page.getByLabel('مبلغ تطبيق بنكي').fill('5');            // تطبيق بنكي
await page.getByLabel('الجهة').first().selectOption('بنك فلسطين');
await page.locator('.modal .paytile', { hasText: 'كاش' }).click();
await page.getByLabel('مبلغ كاش').fill('20');           // كاش
await page.waitForTimeout(200);
await page.getByRole('button', { name: 'إضافة لرصيده', exact: true }).click();
await page.locator('.modal').evaluate(el => el.scrollTo(0, el.scrollHeight));
await shot('23-checkout-pay');
await page.locator('.modal-foot .btn.pri').click(); await page.waitForTimeout(400);
await shot('24-receipt');
await page.locator('.modal-foot .btn.pri').click(); await page.waitForTimeout(200);
// جلسة أحمد النجار: دفع جزئي → دين
await page.locator('.sess', { hasText: 'أحمد النجار' }).getByRole('button', { name: 'إنهاء وحساب' }).click(); await page.waitForTimeout(300);
await page.getByLabel('مبلغ كاش').fill('1');
await page.locator('.modal').evaluate(el => el.scrollTo(0, el.scrollHeight));
await shot('25-checkout-debt');
await page.locator('.modal-foot .btn.pri').click(); await page.waitForTimeout(300);
await page.locator('.modal-foot .btn.pri').click(); await page.waitForTimeout(200);
// الوردية: المتوقع
await page.goto('http://localhost:4173/#shift'); await page.waitForTimeout(400);
console.log('SHIFT', (await page.locator('.kpi').allInnerTexts()).join(' | '));
await shot('26-shift', true);
// ملف نور القدوة: الرصيد
await page.goto('http://localhost:4173/#customers'); await page.waitForTimeout(300);
await page.locator('.search input').fill('نور'); await page.waitForTimeout(200);
await page.locator('.li').first().click(); await page.waitForTimeout(300);
console.log('PROFILE', (await page.locator('.modal .kpi').allInnerTexts()).join(' | '));
await shot('27-profile');
await page.keyboard.press('Escape');
// تعطيل وحدة اللوكرز
await page.goto('http://localhost:4173/#config'); await page.waitForTimeout(300);
await page.locator('label', { hasText: 'اللوكرز' }).locator('input').uncheck(); await page.waitForTimeout(300);
await page.goto('http://localhost:4173/#more'); await page.waitForTimeout(300);
console.log('MORE items', (await page.locator('.grid3 .btn').allInnerTexts()).join(' / '));
await shot('28-more');
await page.goto('http://localhost:4173/#dashboard'); await page.waitForTimeout(500);
await shot('29-dash-top');
await page.goto('http://localhost:4173/#home'); await page.reload(); await page.waitForTimeout(800);
console.log('RELOAD active sessions', await page.locator('.sess').count());
// المقبض الأعلى: هل يتسع؟
await page.setViewportSize({ width: 1280, height: 800 }); await page.waitForTimeout(300);
await shot('30-desktop');
console.log('ERRORS', JSON.stringify(errors));
await browser.close();
