import {test,expect} from '@playwright/test';
const saved=p=>p.evaluate(()=>JSON.parse(localStorage.getItem('fg-order-test-v1')));
const nav=async(p,n)=>{if(['Forecast','Inventory','Summary'].includes(n)&&!await p.locator('#orderSteps').isVisible())await p.locator('#bottomNav').getByRole('button',{name:'Order',exact:true}).click();await p.locator('#nav').getByRole('button',{name:n,exact:true}).click()};
const card=(p,n)=>p.locator('article').filter({has:p.getByRole('heading',{name:n,exact:true})});
const accept=p=>p.once('dialog',d=>d.accept());
const dismiss=p=>p.once('dialog',d=>d.dismiss());
async function date(p,label,v){await p.getByLabel(label,{exact:true}).fill(v);await p.getByLabel(label,{exact:true}).blur()}
async function forecasts(p){await date(p,'Order placement date','2026-12-15');await nav(p,'Forecast');for(const f of await p.locator('.forecast-entry').all())await f.fill('10000')}
async function bread(p,n,v){await card(p,n).getByRole('spinbutton').fill(v);await card(p,n).getByRole('spinbutton').blur()}
test.beforeEach(async({page})=>{await page.goto('/')});
test('bread decisions and completed order copying',async({page})=>{
 await forecasts(page);await nav(page,'Inventory');for(const f of await page.locator('.inventory-entry').all())await f.fill('0');
 await nav(page,'Summary');await page.getByRole('button',{name:'Copy completed order'}).click();await expect(page.locator('#copyStatus')).toContainText('whole-box bread decisions');
 await bread(page,'Hamburger Buns','17');await bread(page,'Hot Dog Buns','1.5');await page.getByRole('button',{name:'Copy completed order'}).click();await expect(page.locator('#copyStatus')).toContainText('whole-box bread decisions');
 await bread(page,'Hot Dog Buns','2');await page.reload();await nav(page,'Summary');await expect(card(page,'Hamburger Buns').getByRole('spinbutton')).toHaveValue('17');
 await page.evaluate(()=>{Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async t=>{window.copiedOrder=t}}})});
 await page.getByRole('button',{name:'Copy completed order'}).click();await expect(page.locator('#copyStatus')).toHaveText('Copied.');
 const text=await page.evaluate(()=>window.copiedOrder);expect(text.split('\n')).toHaveLength(15);expect(text).toContain('Order 2026-12-15 | Delivery 2026-12-16');expect(text).toContain('Hamburger Buns: 17 boxes');expect(text).toContain('Hot Dog Buns: 2 boxes');
});
test('skipped confirmation is not permanent and clipboard fallback',async({page})=>{
 await forecasts(page);await nav(page,'Summary');await bread(page,'Hamburger Buns','1');await bread(page,'Hot Dog Buns','1');
 await page.evaluate(()=>{Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw Error('denied')}}})});
 await page.getByRole('button',{name:'Copy completed order'}).click();await expect(page.locator('#copyStatus li')).toHaveCount(14);await page.getByRole('button',{name:'Treat as zero & copy'}).click();await expect(page.locator('#copyStatus textarea')).toHaveValue(/Hamburger Buns: 1 box/);
 await page.getByRole('button',{name:'Copy completed order'}).click();await expect(page.locator('#copyStatus li')).toHaveCount(14);
});
test('forecast reset and new order preserve unrelated settings',async({page})=>{
 await forecasts(page);await nav(page,'Inventory');await card(page,'Pickles').getByRole('spinbutton').fill('4');await nav(page,'Summary');await bread(page,'Hamburger Buns','3');await nav(page,'Forecast');
 const before=await saved(page);dismiss(page);await page.getByRole('button',{name:'Reset Forecasts'}).click();expect(await saved(page)).toEqual(before);
 accept(page);await page.getByRole('button',{name:'Reset Forecasts'}).click();const after=await saved(page);expect(after.forecasts).toEqual({});expect(after.counts).toEqual(before.counts);expect(after.final).toEqual(before.final);expect(after.products).toEqual(before.products);expect(after.schedules).toEqual(before.schedules);
 await page.locator('.forecast-entry').first().fill('1000');await nav(page,'Inventory');const prior=await saved(page);dismiss(page);await page.getByRole('button',{name:'Clear counts / new order'}).click();expect(await saved(page)).toEqual(prior);
 accept(page);await page.getByRole('button',{name:'Clear counts / new order'}).click();const reset=await saved(page);expect(reset.counts).toEqual({});expect(reset.final).toEqual({});expect(reset.forecasts).toEqual(prior.forecasts);expect(reset.products).toEqual(prior.products);
});
test('holiday schedule closed and reduced hours',async({page})=>{
 await page.locator('#app select').filter({has:page.locator('option[value="custom"]')}).selectOption('custom');await date(page,'Order placement date','2026-12-24');await date(page,'Delivery date','2026-12-26');await date(page,'Last consumption date (inclusive)','2026-12-30');await nav(page,'Forecast');
 for(const f of await page.locator('.forecast-entry').all())await f.fill('1000');
 const days=page.locator('article');await days.nth(1).getByLabel('Operating status').selectOption('closed');await expect(days.nth(1).getByRole('textbox')).toBeDisabled();await days.first().getByLabel('Operating status').selectOption('reduced');await days.first().locator('.forecast-entry').fill('500');
 await expect(page.locator('#standardForecast')).toHaveText('$5,000.00');await expect(page.locator('#breadForecast')).toHaveText('$5,500.00');await page.reload();await nav(page,'Forecast');await expect(page.locator('#breadForecast')).toHaveText('$5,500.00');
});
test('invalid backup rejected and cancelled restore preserves data',async({page})=>{
 await forecasts(page);await nav(page,'Settings');const before=await saved(page);const upload=v=>page.locator('#restore').setInputFiles({name:'backup.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(v))});
 let d=page.waitForEvent('dialog');let u=upload({products:[]});let dialog=await d;expect(dialog.message()).toBe('Invalid backup file.');await dialog.accept();await u;expect(await saved(page)).toEqual(before);
 const changed=structuredClone(before);changed.dark=!before.dark;d=page.waitForEvent('dialog');u=upload(changed);dialog=await d;expect(dialog.message()).toContain('Replace saved app data');await dialog.dismiss();await u;expect(await saved(page)).toEqual(before);
});
test('schedule restore and minimum maximum schedule limits',async({page})=>{
 await nav(page,'Settings');await page.locator('#toggle-schedules').click();const first=card(page,'Schedule 1');await expect(first.getByRole('button',{name:'Remove'})).toBeDisabled();await page.getByRole('button',{name:'Add third schedule'}).click();await expect(page.getByRole('button',{name:'Add third schedule'})).toBeDisabled();await page.getByRole('button',{name:'Save schedules'}).click();expect((await saved(page)).schedules).toHaveLength(3);
 dismiss(page);await page.getByRole('button',{name:'Restore default schedules'}).click();expect((await saved(page)).schedules).toHaveLength(3);
 accept(page);await page.getByRole('button',{name:'Restore default schedules'}).click();expect((await saved(page)).schedules).toHaveLength(2);await expect(first.getByLabel('Order day')).toHaveValue('2');await expect(first.getByLabel('Delivery day')).toHaveValue('3');
});
test('yield validation and product order restoration',async({page})=>{
 await nav(page,'Settings');await page.locator('#toggle-yields').click();await page.locator('#toggle-backup').click();const p=card(page,'Pickles');const before=await saved(page);accept(page);await p.getByLabel('Jars yield ($)').fill('0');await p.getByLabel('Jars yield ($)').blur();await expect(p.getByLabel('Jars yield ($)')).toHaveValue(String(before.products[2][3][0][1]));
 await p.getByRole('button',{name:'↑ Move up'}).click();expect((await saved(page)).products[1][0]).toBe('Pickles');accept(page);await page.getByRole('button',{name:'Restore default yields and order'}).click();expect((await saved(page)).products).toEqual(before.products);
});
