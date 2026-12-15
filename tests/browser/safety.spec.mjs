import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';

const button=(p,name)=>p.getByRole('button',{name,exact:true});
const orderStep=async(p,name)=>{if(!await p.locator('#orderSteps').isVisible())await button(p,'Order').click();await button(p,name).click()};
const openHistory=p=>button(p,'Order History').click();
const saveOrder=p=>button(p,'Save completed order').click();
const stored=p=>p.evaluate(()=>JSON.parse(localStorage.getItem('fg-order-test-v1')));
const archive=async p=>(await stored(p)).history??[];
const handle=(p,accept=true)=>p.once('dialog',d=>accept?d.accept():d.dismiss());
const file=object=>({name:'orders.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(object))});
const packet=orders=>({format:'fg-order-test-history-v1',orders});
async function upload(p,data,selector='#historyFile'){
  const messages=[];
  p.on('dialog',async d=>{messages.push(d.message());await d.accept()});
  await p.locator(selector).setInputFiles(file(data));
  await expect.poll(()=>messages.length).toBeGreaterThan(0);
  return messages[0];
}
async function download(p,name){
  const event=p.waitForEvent('download');
  await button(p,name).click();
  return readFile(await (await event).path(),'utf8');
}
async function prepare(p,order='2026-12-15',qty=3){
  await p.evaluate(({order,qty})=>{
    state.order=order;
    state.mode='tue';
    state.counts=Object.fromEntries(state.products.map(([n])=>[n,{0:'0'}]));
    state.final={'Hamburger Buns':String(qty),'Hot Dog Buns':'1'};
    for(const d of range(order,schedule().e))state.forecasts[d]={sales:'10000'};
    save();go('Summary');
  },{order,qty});
}
async function two(p){
  await saveOrder(p);await prepare(p,'2026-12-22',5);await saveOrder(p);await openHistory(p);
}
test.beforeEach(async({page:p})=>{await p.goto('/');await prepare(p)});


const configure=p=>p.evaluate(()=>{state.safety={enabled:true,preferences:{'Ground Beef':{mode:'percentage',value:5}},overrides:{}};save();go('Safety Stock')});
test('safety manager exposes all products and persists method selection',async({page:p})=>{
 await configure(p);
 await expect(p.getByRole('heading',{name:'Safety Stock Manager'})).toBeVisible();
 const select=p.locator('#ss-preferences-5');
 await select.selectOption('fixed');
 const card=select.locator('xpath=ancestor::article[1]');
 await card.locator('details').first().locator('input[type=number]').fill('2');
 await card.locator('details').first().locator('input[type=number]').press('Tab');
 await expect.poll(async()=>(await stored(p)).safety.preferences['Ground Beef'].value).toBe(2);
 await p.reload();
 expect((await stored(p)).safety.preferences['Ground Beef'].mode).toBe('fixed');
});
test('safety methods retain values and temporary overrides take priority',async({page:p})=>{
 await configure(p);
 await p.evaluate(()=>{safetyEdit('Ground Beef','preferences','fixed',2);safetyEdit('Ground Beef','preferences','percentage',null);safetyEdit('Ground Beef','overrides','target',45000)});
 expect(await p.evaluate(()=>calc(defaults[5]).safety.target)).toBe(45000);
 await p.evaluate(()=>safetyClear('Ground Beef'));
 expect(await p.evaluate(()=>calc(defaults[5]).safety.target)).toBe(42000);
 await p.evaluate(()=>safetyEdit('Ground Beef','preferences','fixed',null));
 expect((await stored(p)).safety.preferences['Ground Beef'].value).toBe(2);
});
test('safety history preserves original settings and exports coverage',async({page:p})=>{
 await configure(p);await p.evaluate(()=>go('Summary'));await saveOrder(p);
 const [r]=await archive(p);expect(r.safety.preferences['Ground Beef'].value).toBe(5);
 await p.evaluate(()=>{state.safety.preferences['Ground Beef'].value=20;save()});
 await openHistory(p);await button(p,'View order').click();
 await expect(p.locator('.recordDetail')).toContainText('Safety Stock: percentage');
 await expect(p.locator('.recordDetail')).toContainText('$42,000.00');
 expect(JSON.parse(await download(p,'Export JSON')).orders[0]).toEqual(r);
 expect(await download(p,'Export CSV')).toContain('Adjusted target USD');
});
test('safety backup validates retained values and restores settings',async({page:p})=>{
 await configure(p);const data=await stored(p);
 await p.evaluate(()=>{state.safety.enabled=false;save()});
 handle(p);await p.evaluate(async data=>{await restore(new File([JSON.stringify(data)],'backup.json',{type:'application/json'}))},data);
 expect((await stored(p)).safety.enabled).toBe(true);
 const invalid=structuredClone(data);invalid.safety.preferences['Ground Beef'].values={fixed:-1};
 await p.evaluate(async data=>{window.alert=message=>{window.lastBackupError=message};await restore(new File([JSON.stringify(data)],'backup.json',{type:'application/json'}))},invalid);
 expect(await p.evaluate(()=>window.lastBackupError)).toBe('Invalid backup file.');expect((await stored(p)).safety).toEqual(data.safety);
});

test('coverage planner refreshes immediately on daily forecast input',async({page:p})=>{
 await orderStep(p,'Forecast');
 const planner=p.locator('#coveragePlanner');
 await expect(planner.locator('article').nth(0).locator('strong')).toHaveText('$40,000.00');
 await expect(planner.locator('article').nth(1).locator('strong')).toHaveText('$50,000.00');
 await p.locator('.forecast-entry').nth(1).fill('12000');
 await expect(planner.locator('article').nth(0).locator('strong')).toHaveText('$42,000.00');
 await expect(planner.locator('article').nth(1).locator('strong')).toHaveText('$52,000.00');
 await planner.locator('input').first().fill('44100');
 await expect(planner.locator('#coverage-preview-0')).toContainText('$2,100.00');
 await expect(planner.locator('#coverage-preview-0')).toContainText('5.00%');
});

test('bulk safety preferences retain previous method values and new order clears overrides only',async({page:p})=>{
 await configure(p);
 await p.locator('#ss-bulk-mode').selectOption('fixed');
 await p.locator('#ss-bulk-value').fill('2');
 await p.locator('.ss-bulk-product').nth(5).check();
 handle(p);await button(p,'Apply to selected products').click();
 expect((await stored(p)).safety.preferences['Ground Beef'].values.percentage).toBe(5);
 await p.evaluate(()=>safetyEdit('Ground Beef','overrides','target',45000));
 handle(p);await p.evaluate(()=>newOrder());
 const s=(await stored(p)).safety;
 expect(s.overrides).toEqual({});expect(s.preferences['Ground Beef'].value).toBe(2);
});

test('desired coverage survives tab navigation, forecast edits and reload',async({page:p})=>{
 await orderStep(p,'Forecast');
 const planner=p.locator('#coveragePlanner');
 await planner.locator('input').first().fill('45000');
 await planner.locator('input').nth(1).fill('55000');
 await button(p,'Enter inventory').click();
 await orderStep(p,'Forecast');
 await expect(planner.locator('input').first()).toHaveValue('45000');
 await expect(planner.locator('input').nth(1)).toHaveValue('55000');
 await p.locator('.forecast-entry').nth(1).fill('12000');
 await expect(planner.locator('input').first()).toHaveValue('45000');
 await expect(planner.locator('#coverage-preview-0')).toContainText('$3,000.00');
 await p.reload();await orderStep(p,'Forecast');
 await expect(planner.locator('input').first()).toHaveValue('45000');
 await button(p,'Reset desired coverage').click();
 await expect(planner.locator('input').first()).toHaveValue('42000');
});

test('target coverage selection inherits the matching planner target',async({page:p})=>{
 await orderStep(p,'Forecast');
 const planner=p.locator('#coveragePlanner');
 await planner.locator('input').first().fill('45000');
 await planner.locator('input').nth(1).fill('55000');
 await orderStep(p,'Forecast');await button(p,'Configure Safety Stock').click();
 await p.locator('#ss-preferences-5').selectOption('target');
 await p.locator('#ss-preferences-0').selectOption('target');
 expect((await stored(p)).safety.preferences['Ground Beef'].value).toBe(45000);
 expect((await stored(p)).safety.preferences['Hamburger Buns'].value).toBe(55000);
 await p.evaluate(()=>safetyEdit('Ground Beef','overrides','target',null));
 expect((await stored(p)).safety.overrides['Ground Beef'].value).toBe(45000);
 await p.evaluate(()=>safetyEdit('Ground Beef','overrides','target',47000));
 expect((await stored(p)).safety.overrides['Ground Beef'].value).toBe(47000);
});

test('blank safety stock values mean zero additional coverage without errors',async({page:p})=>{
 await configure(p);
 for(const mode of ['percentage','fixed','target']){
  await p.locator('#ss-preferences-5').selectOption(mode);
  const field=p.locator('#ss-preferences-5').locator('xpath=../..').locator('input[type=number]');
  await field.fill('5');await field.press('Tab');
  await field.fill('');await field.press('Tab');
  const s=(await stored(p)).safety.preferences['Ground Beef'];
  expect(s.mode).toBe(mode);expect(s.value).toBe(0);
  expect(await p.evaluate(()=>calc(state.products[5]).safety.extra)).toBe(0);
 }
});

test('reset safety scopes independently with confirmation',async({page:p})=>{
 await configure(p);
 await p.evaluate(()=>safetyEdit('Ground Beef','overrides','fixed',2));
 p.once('dialog',d=>d.dismiss());
 await button(p,'Reset all permanent preferences').click();
 expect((await stored(p)).safety.preferences['Ground Beef'].value).toBe(5);
 handle(p);await button(p,'Reset all permanent preferences').click();
 let s=(await stored(p)).safety;
 expect(s.preferences).toEqual({});expect(s.overrides['Ground Beef'].value).toBe(2);
 await p.evaluate(()=>safetyEdit('Ground Beef','preferences','percentage',5));
 handle(p);await button(p,'Clear all temporary overrides').click();
 s=(await stored(p)).safety;
 expect(s.overrides).toEqual({});expect(s.preferences['Ground Beef'].value).toBe(5);
});
test('backup restores saved planner targets',async({page:p})=>{
 await orderStep(p,'Forecast');
 await p.locator('#coveragePlanner input').first().fill('45000');
 const data=await stored(p);
 await p.evaluate(()=>resetCoverageTargets());
 handle(p);await p.evaluate(async data=>restore(new File([JSON.stringify(data)],'backup.json')),data);
 expect((await stored(p)).coverageTargets['0']).toBe(45000);
});

test('bulk planner targets distinguish bread and standard and filter active products',async({page:p})=>{
 await configure(p);
 await orderStep(p,'Forecast');
 await p.locator('#coveragePlanner input').first().fill('45000');
 await p.locator('#coveragePlanner input').nth(1).fill('55000');
 await button(p,'Configure Safety Stock').click();
 await p.locator('#ss-bulk-mode').selectOption('target');
 await p.locator('.ss-bulk-product').nth(0).check();
 await p.locator('.ss-bulk-product').nth(5).check();
 handle(p);await button(p,'Apply to selected products').click();
 const s=(await stored(p)).safety.preferences;
 expect(s['Hamburger Buns'].value).toBe(55000);expect(s['Ground Beef'].value).toBe(45000);
 await p.locator('#ss-filter').selectOption('active');
 await expect(p.locator('.ss-product:visible')).toHaveCount(2);
 await expect(p.locator('.ss-product:visible').first()).toContainText('Original suggested order');
 await button(p,'Collapse all').click();
 await expect(p.locator('.ss-product details[open]')).toHaveCount(0);
 await button(p,'Expand all').click();
 await expect(p.locator('.ss-product details[open]')).toHaveCount(28);
});

test('settings accordion and global appearance',async({page:p})=>{await button(p,'Settings').click();await expect(p.locator('#bottomNav button')).toHaveCount(4);await expect(p.locator('#orderSteps')).toBeHidden();await expect(p.locator('#settings-safety')).toBeHidden();await p.locator('#toggle-yields').click();await p.locator('#toggle-schedules').click();await expect(p.locator('#settings-yields')).toBeVisible();await expect(p.locator('#settings-schedules')).toBeVisible();await orderStep(p,'Forecast');await button(p,'Configure Safety Stock').click();await expect(p.locator('#settings-safety')).toBeVisible();await p.locator('#toggle-safety').click();await expect(p.locator('#settings-safety')).toBeHidden();await orderStep(p,'Inventory');await p.locator('#themeToggle').click();await expect(p.locator('body')).toHaveClass('dark');await p.reload();await expect(p.locator('body')).toHaveClass('dark');await p.locator('#themeToggle').click();await expect(p.locator('body')).not.toHaveClass('dark')});
