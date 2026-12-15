import {test,expect} from '@playwright/test';
const nav=p=>p.locator('#bottomNav'),step=p=>p.locator('#orderSteps');
const key='fg-order-test-v1';
test.beforeEach(async({page})=>{await page.setViewportSize({width:390,height:844});await page.goto('/')});
test('four destinations and three order steps preserve the in-progress order',async({page})=>{
 const n=nav(page);await expect(n.getByRole('button')).toHaveCount(4);await expect(step(page).getByRole('button')).toHaveCount(3);
 await expect(n.locator('[aria-current=page]')).toHaveAttribute('aria-label','Order');
 await page.locator('.forecast-entry').first().fill('1234');await step(page).getByRole('button',{name:'Inventory',exact:true}).click();await page.locator('.inventory-entry').first().fill('2');
 const before=await page.evaluate(k=>localStorage.getItem(k),key);
 for(const [name,selector] of [['Calendar','#deliveryCalendar'],['Order History','#orderHistory'],['Settings','#toggle-schedules']]){
  await n.getByRole('button',{name,exact:true}).click();await expect(page.locator(selector)).toBeVisible();await expect(step(page)).toBeHidden();await expect(n.locator('[aria-current=page]')).toHaveAttribute('aria-label',name);
 }
 await n.getByRole('button',{name:'Order',exact:true}).click();await expect(step(page)).toBeVisible();await expect(step(page).locator('[aria-pressed=true]')).toHaveText('Inventory');await expect(page.locator('.inventory-entry').first()).toHaveValue('2');
 await step(page).getByRole('button',{name:'Forecast',exact:true}).click();await expect(page.locator('.forecast-entry').first()).toHaveValue('1234');
 expect(await page.evaluate(k=>localStorage.getItem(k),key)).toBe(before);
 await step(page).getByRole('button',{name:'Summary',exact:true}).click();await expect(page.getByRole('heading',{name:'Order summary'})).toBeVisible();
});
for(const mode of ['light','dark'])test('Modern Professional '+mode+' tokens and active navigation remain legible',async({page},info)=>{
 if(mode==='dark')await page.locator('#themeToggle').click();
 const colors=await page.evaluate(()=>['body','header','#app section','#bottomNav','#bottomNav .active'].map(s=>{const c=getComputedStyle(document.querySelector(s));return [c.backgroundColor,c.color,c.borderRadius]}));
 expect(colors[0][0]).toBe(mode==='light'?'rgb(245, 246, 248)':'rgb(16, 18, 22)');expect(colors[1][0]).toBe(mode==='light'?'rgb(255, 255, 255)':'rgb(26, 29, 35)');expect(colors[2][0]).toBe(colors[1][0]);expect(colors[3][0]).toBe(colors[1][0]);expect(colors[4][1]).toBe(mode==='light'?'rgb(179, 22, 41)':'rgb(255, 129, 144)');
 await info.attach('order-'+mode,{body:await page.screenshot(),contentType:'image/png'});await page.reload();expect(await page.locator('body').evaluate(b=>b.classList.contains('dark'))).toBe(mode==='dark');
});
test('navigation fits narrow iPhone, landscape and desktop without covering the footer',async({page})=>{
 for(const [width,height] of [[320,667],[375,667],[390,844],[430,932],[844,390],[1024,768]]){
  await page.setViewportSize({width,height});
  for(const name of ['Order','Calendar','Order History','Settings']){
   await nav(page).getByRole('button',{name,exact:true}).click();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
   let end=0;for(const b of await nav(page).locator('button').all()){const box=await b.boundingBox();expect(box.x).toBeGreaterThanOrEqual(end-1);expect(box.x+box.width).toBeLessThanOrEqual(width+1);expect(box.height).toBeGreaterThanOrEqual(44);end=box.x+box.width}
   await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));expect(await page.evaluate(()=>document.querySelector('footer').getBoundingClientRect().bottom<=document.querySelector('#bottomNav').getBoundingClientRect().top+1)).toBe(true);
  }
 }
});
test('keyboard entry hides bottom navigation and retains forecast Next focus',async({page})=>{
 const fields=page.locator('.forecast-entry');await fields.first().fill('1000');
 await page.evaluate(()=>{Object.defineProperty(window,'visualViewport',{configurable:true,value:{height:460,width:390,offsetTop:0,offsetLeft:0,scale:1}});updateKeyboardNav()});
 await expect(nav(page)).toBeHidden();await fields.first().press('Enter');await expect(fields.nth(1)).toBeFocused();await expect(nav(page)).toBeHidden();
 await page.evaluate(()=>{visualViewport.height=844;updateKeyboardNav()});await expect(nav(page)).toBeVisible();await expect(fields.nth(1)).toBeFocused();await expect(fields.first()).toHaveValue('1000');
});
test('keyboard navigation retains focus and does not raise page exceptions',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));const calendar=nav(page).getByRole('button',{name:'Calendar',exact:true});await calendar.focus();await page.keyboard.press('Enter');await expect(page.locator('#deliveryCalendar')).toBeVisible();await expect(calendar).toBeFocused();
 await page.keyboard.press('Tab');await expect(nav(page).getByRole('button',{name:'Order History',exact:true})).toBeFocused();await page.keyboard.press('Enter');await expect(page.locator('#orderHistory')).toBeVisible();expect(errors).toEqual([]);
});
