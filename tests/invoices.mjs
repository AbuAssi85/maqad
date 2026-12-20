import { chromium } from '../web/node_modules/playwright-core/index.mjs';
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })).newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message));
const toast = async () => { await p.waitForTimeout(400); return (await p.locator('.toast').allInnerTexts()).join(' | '); };
const kpis = async () => (await p.locator('.kpi .v').allInnerTexts()).join(' / ');
await p.goto('http://localhost:4173/'); await p.waitForTimeout(600);
await p.getByRole('button', { name: 'تجربة بدون حساب' }).click(); await p.waitForTimeout(1200);
await p.evaluate(() => { location.hash = 'more'; }); await p.waitForTimeout(300);
console.log('more has invoices:', (await p.locator('.grid3 .btn').allInnerTexts()).includes('الفواتير'));
await p.evaluate(() => { location.hash = 'invoices'; }); await p.waitForTimeout(600);
console.log('today:', await p.locator('.inv-row').count(), 'rows | kpis', await kpis());
console.log('tabs:', (await p.locator('.tabs button').allInnerTexts()).join(' , ').replace(/\n/g, ''));
await p.screenshot({ path: new URL('../shots/inv-', import.meta.url).pathname + 'list.png' });
// open invoice with an active session
await p.locator('.inv-row', { hasText: 'جلسة جارية' }).first().click(); await p.waitForTimeout(400);
console.log('open inv footer:', (await p.locator('.modal-foot .btn').allInnerTexts()).join(' | '));
await p.screenshot({ path: new URL('../shots/inv-', import.meta.url).pathname + 'open.png' });
await p.locator('.modal-foot .btn.pri').click(); await p.waitForTimeout(500);
console.log('checkout opened:', await p.locator('.modal h2').first().innerText());
await p.locator('.modal-foot .btn').first().click(); await p.waitForTimeout(300);
// all period, debt filter
await p.getByRole('button', { name: 'الكل', exact: true }).first().click(); await p.waitForTimeout(400);
await p.locator('.tabs button', { hasText: 'عليها دين' }).click(); await p.waitForTimeout(400);
console.log('debt rows:', await p.locator('.inv-row').count(), '| kpis', await kpis());
await p.locator('.inv-row').first().click(); await p.waitForTimeout(400);
await p.screenshot({ path: new URL('../shots/inv-', import.meta.url).pathname + 'debt.png' });
await p.locator('.modal-foot .btn.pri').click(); await p.waitForTimeout(300);
await p.locator('.modal').last().locator('.modal-foot .btn.pri').click();
console.log('collect:', await toast());
console.log('debt rows after:', await p.locator('.inv-row').count(), '| detail chips:', (await p.locator('.modal .chip').allInnerTexts()).join(','));
await p.locator('.modal-foot .btn', { hasText: 'إغلاق' }).click(); await p.waitForTimeout(300);
// void a paid invoice today
await p.getByRole('button', { name: '7 أيام', exact: true }).click(); await p.locator('.tabs button', { hasText: 'مدفوعة' }).click(); await p.waitForTimeout(400);
const paidRows = await p.locator('.inv-row').count();
console.log('paid 7d:', paidRows, '| kpis', await kpis());
if (paidRows) {
  await p.locator('.inv-row').first().click(); await p.waitForTimeout(400);
  await p.locator('.modal').getByRole('button', { name: 'الإيصال' }).click(); await p.waitForTimeout(300);
  console.log('receipt title:', await p.locator('.modal h2').last().innerText());
  await p.locator('.modal').last().getByRole('button', { name: 'تم' }).click(); await p.waitForTimeout(300);
  await p.locator('.modal details.more summary').click();
  await p.locator('.modal').getByRole('button', { name: /إلغاء الفاتورة #/ }).click(); await p.waitForTimeout(300);
  await p.screenshot({ path: new URL('../shots/inv-', import.meta.url).pathname + 'void.png' });
  await p.locator('.modal').last().getByRole('button', { name: 'تأكيد الإلغاء' }).click();
  console.log('void:', await toast());
  console.log('detail after void chips:', (await p.locator('.modal .chip').allInnerTexts()).join(','), '| pays:', (await p.locator('.modal .li .t').allInnerTexts()).join(' / '));
}
await p.locator('.modal-foot .btn', { hasText: 'إغلاق' }).click(); await p.waitForTimeout(300);
await p.locator('.tabs button', { hasText: 'ملغاة' }).click(); await p.waitForTimeout(300);
console.log('void tab rows:', await p.locator('.inv-row').count());
// customer profile → invoices tab → click
await p.evaluate(() => { location.hash = 'customers'; }); await p.waitForTimeout(400);
await p.locator('.li').first().click(); await p.waitForTimeout(400);
await p.locator('.modal .tabs button', { hasText: 'الفواتير' }).click(); await p.waitForTimeout(300);
await p.locator('.modal tbody tr').first().click(); await p.waitForTimeout(400);
console.log('profile → detail:', await p.locator('.modal h2').last().innerText());
console.log('errors', errs); await b.close();
