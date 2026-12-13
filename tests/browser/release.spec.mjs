import {test,expect} from '@playwright/test';
const key="fg-order-test-v1";
test('HTTPS automatic update preserves saved data and unrelated namespaces',async({page,context,browserName,request})=>{
 const root='https://localhost:4174/'+browserName+'/';await page.goto(root);
 await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true);
 await page.getByLabel('Order placement date').fill('2026-12-15');await page.locator('#nav').getByRole('button',{name:'Inventory',exact:true}).click();await page.locator('.inventory-entry').first().fill('123');
 const before=await page.evaluate(k=>localStorage.getItem(k),key);expect(before).toBeTruthy();
 await page.evaluate(async k=>{localStorage.setItem(k,'isolation-sentinel');await caches.open('fg-unrelated-regression-sentinel')},"fg-test-inventory-v1");
 const response=await request.post(root+'__upgrade',{ignoreHTTPSErrors:true});expect(response.ok()).toBe(true);
 await page.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration();await r.update()});
 await expect(page.getByText('Application update available',{exact:true})).toBeVisible({timeout:15000});
 await page.getByRole('button',{name:'Update now',exact:true}).click();
 await expect(page.locator('meta[name=regression-release]')).toHaveAttribute('content','2');
 expect(await page.evaluate(k=>localStorage.getItem(k),key)).toBe(before);
 expect(await page.evaluate(k=>localStorage.getItem(k),"fg-test-inventory-v1")).toBe('isolation-sentinel');
 expect(await page.evaluate(()=>caches.has('fg-unrelated-regression-sentinel'))).toBe(true);
 await context.setOffline(true);await page.reload();await expect(page.locator('meta[name=regression-release]')).toHaveAttribute('content','2');await context.setOffline(false);
});
test('mobile controls remain within viewport',async({page})=>{await page.setViewportSize({width:390,height:844});await page.goto('/');await page.locator('#nav').getByRole('button',{name:'Settings',exact:true}).click();expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);const buttons=page.getByRole('button');expect(await buttons.count()).toBeGreaterThan(0);for(const b of await buttons.all()){if(await b.isVisible()){const box=await b.boundingBox();expect(box.x).toBeGreaterThanOrEqual(-1);expect(box.x+box.width).toBeLessThanOrEqual(391)}}});
