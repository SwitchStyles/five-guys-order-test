import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';

const button=(p,name)=>p.getByRole('button',{name,exact:true});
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

test('history starts empty and is manual',async({page:p})=>{
  await openHistory(p);await expect(p.locator('#historyResults')).toContainText('Save a completed order');
  await expect(button(p,'Export CSV')).toHaveCount(0);
});
test('missing forecasts prevent saving',async({page:p})=>{
  await p.evaluate(()=>delete state.forecasts[state.order]);await saveOrder(p);
  await expect(p.locator('#copyStatus')).toContainText('Complete all forecasts');expect(await archive(p)).toHaveLength(0);
});
test('fractional bread decisions prevent saving',async({page:p})=>{
  await p.evaluate(()=>state.final['Hot Dog Buns']='1.5');await saveOrder(p);
  await expect(p.locator('#copyStatus')).toContainText('whole-box');expect(await archive(p)).toHaveLength(0);
});
test('uncounted inventory can be reviewed before saving',async({page:p})=>{
  await p.evaluate(()=>delete state.counts.Pickles);await saveOrder(p);
  await expect(p.locator('#copyStatus li')).toHaveText(['Pickles']);await button(p,'Review inventory').click();
  await expect(p.locator('.inventory-entry:focus')).toHaveCount(1);expect(await archive(p)).toHaveLength(0);
});
test('confirmed blanks remain distinct from explicit zero',async({page:p})=>{
  await p.evaluate(()=>state.counts.Pickles[0]='');await saveOrder(p);await button(p,'Treat as zero & save').click();
  const [r]=await archive(p);expect(r.skipped).toEqual(['Pickles']);expect(r.counts.Pickles[0]).toBe('');expect(r.counts.Bacon[0]).toBe('0');
  await openHistory(p);await button(p,'View order').click();await expect(p.locator('.recordDetail')).toContainText('Jars blank');
});
test('preserves raw fields, modified yields and immutable results after reload',async({page:p})=>{
  await p.evaluate(()=>{state.counts.Cheese={0:'2',1:'3'};state.products[7][2]=5000});await saveOrder(p);
  await p.evaluate(()=>{state.counts.Cheese[1]='100';state.products[7][2]=1;state.final['Hamburger Buns']='6';save()});
  await p.reload();const [r]=await archive(p);
  expect(await p.evaluate(()=>Object.isFrozen(state.history[0].counts.Cheese))).toBe(true);
  expect(r.counts.Cheese[1]).toBe('3');expect(r.products[7][2]).toBe(5000);
  expect(r.items[0].quantity).toBe(3);expect(r.items[0].suggested).toBeCloseTo(50000/1842);
  expect(r.items[0].short).toBe(20000);expect(r.items[2].dates[0]).toBe('2026-12-16');
});
test('custom schedules and closed days export only relevant forecasts',async({page:p})=>{
  await p.evaluate(()=>{state.mode='custom';state.delivery='2026-12-17';state.end='2026-12-18';
    state.forecasts[state.order].status='closed';state.forecasts[state.delivery].status='reduced'});
  await saveOrder(p);const [r]=await archive(p);
  expect(r.mode).toBe('custom');expect(r.schedules).toHaveLength(2);expect(r.items[0].demand).toBe(30000);
  expect(r.forecasts[r.delivery].status).toBe('reduced');expect(Object.keys(r.forecasts)).toHaveLength(4);
});
test('numeric formatting and cleared fields do not create duplicates',async({page:p})=>{
  await saveOrder(p);await p.evaluate(()=>{state.counts.Bacon[0]='0.0';state.counts.Cheese[1]=''});await saveOrder(p);
  await expect(p.locator('#copyStatus')).toContainText('already saved');expect(await archive(p)).toHaveLength(1);
});
test('revision can be cancelled then saved independently',async({page:p})=>{
  await saveOrder(p);await prepare(p,'2026-12-15',8);handle(p,false);await saveOrder(p);
  expect(await archive(p)).toHaveLength(1);handle(p);await saveOrder(p);
  expect((await archive(p)).map(r=>r.items[0].quantity)).toEqual([3,8]);
});
test('date search matches delivery and can be cleared',async({page:p})=>{
  await two(p);await p.getByRole('searchbox').fill('2026-12-23');
  await expect(p.locator('.record h3').first()).toHaveText('Order 2026-12-22');await expect(p.locator('.record')).toHaveCount(1);
  await button(p,'Clear filters').click();await expect(p.locator('.record')).toHaveCount(2);
});
test('inclusive range restricts JSON export',async({page:p})=>{
  await two(p);for(const label of ['Order date from','Order date through'])await p.getByLabel(label).fill('2026-12-15');
  const data=JSON.parse(await download(p,'Export JSON'));expect(data).toEqual(packet([(await archive(p))[0]]));
});
test('reversed range prevents export',async({page:p})=>{
  await two(p);await p.getByLabel('Order date from').fill('2026-12-22');await p.getByLabel('Order date through').fill('2026-12-15');
  await expect(p.locator('#historyResults')).toContainText('Start date');await expect(button(p,'Export JSON')).toHaveCount(0);
});
test('comparison aligns reordered products and shows signed changes',async({page:p})=>{
  await saveOrder(p);await prepare(p,'2026-12-22',5);await p.evaluate(()=>state.products.reverse());await saveOrder(p);await openHistory(p);
  await p.getByRole('checkbox').first().check();await p.getByRole('checkbox').last().check();
  await expect(p.locator('tr').filter({hasText:'Hamburger Buns'}).locator('td')).toHaveText(['Hamburger Buns (box)','5','3','-2']);
  await p.getByRole('checkbox').last().uncheck();await expect(p.locator('table')).toHaveCount(0);
});
test('historical copy uses saved quantities without changing current order',async({page:p})=>{
  await two(p);const before=await stored(p);
  await p.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:t=>window.copied=t}}));
  await button(p,'Copy order').last().click();expect(await p.evaluate(()=>window.copied)).toContain('Hamburger Buns: 3 boxes');
  expect(await stored(p)).toEqual(before);
});
test('clipboard denial offers read-only text',async({page:p})=>{
  await saveOrder(p);await openHistory(p);await p.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:null}));
  await button(p,'Copy order').click();await expect(p.locator('textarea')).toHaveValue(/Hot Dog Buns: 1 box/);
  await expect(p.locator('textarea')).not.toBeEditable();
});
test('CSV includes Unicode, counts, dollar yields and only matching orders',async({page:p})=>{
  await two(p);await p.getByLabel('Order date through').fill('2026-12-15');
  const csv=await download(p,'Export CSV');expect(csv.charCodeAt(0)).toBe(0xfeff);expect(csv).toContain('Jalapeños');
  expect(csv).toContain('"Jars","0","2435.25"');expect(csv.split('\r\n').slice(1,-1)).toHaveLength(14);
  expect(csv.split('\r\n').slice(1,-1).every(line=>line.startsWith('"2026-12-15"'))).toBe(true);
});
test('print includes collapsed details and hides controls',async({page:p})=>{
  await two(p);await p.evaluate(()=>window.print=()=>window.printRequested=true);await button(p,'Print / Save PDF').click();
  expect(await p.evaluate(()=>window.printRequested)).toBe(true);await p.emulateMedia({media:'print'});
  await expect(p.locator('.recordDetail').last()).toBeVisible();await expect(p.locator('#nav')).toBeHidden();
  await expect(p.locator('.record button').first()).toBeHidden();
  if(p.context().browser().browserType().name()==='chromium')expect((await p.pdf()).toString('ascii',0,4)).toBe('%PDF');
});
test('history import merges without changing active data or settings',async({page:p})=>{
  await two(p);const data=JSON.parse(await download(p,'Export JSON'));
  await p.evaluate(()=>{state.history=[];state.dark=true;state.counts.Bacon[0]='17';save()});
  const before=await stored(p);expect(await upload(p,data)).toContain('2 added');
  expect(await stored(p)).toEqual({...before,history:data.orders});
  expect(await p.evaluate(()=>Object.isFrozen(state.history[0].items[0]))).toBe(true);
});
test('duplicates in one file and across timestamps are ignored',async({page:p})=>{
  await saveOrder(p);await openHistory(p);const [r]=await archive(p);
  expect(await upload(p,packet([r,{...r,savedAt:'2026-01-01T00:00:00.000Z'}]))).toContain('2 duplicates');
  expect(await archive(p)).toHaveLength(1);
});
for(const [label,damage] of [
  ['tampered result',r=>r.items[0].quantity++],
  ['invalid date',r=>r.delivery='2026-02-30'],
  ['unsafe product label',r=>r.products[0][0]='<img src=x>'],
  ['invalid inventory',r=>r.counts.Cheese[0]={}],
  ['missing forecast',r=>delete r.forecasts[r.order]]
])test('reject entire batch on '+label,async({page:p})=>{
  await two(p);const orders=await archive(p);damage(orders[1]);
  await p.evaluate(()=>{state.history=state.history.slice(1);save()});const before=await stored(p);
  expect(await upload(p,packet(orders))).toContain('Invalid history');expect(await stored(p)).toEqual(before);
});
test('backup round trip includes history',async({page:p})=>{
  await saveOrder(p);await button(p,'Settings').click();await p.locator('#toggle-backup').click();const backup=JSON.parse(await download(p,'Export backup'));
  expect(backup.history).toHaveLength(1);await p.evaluate(()=>{state.history=[];save()});
  await upload(p,backup,'#restore');await expect.poll(()=>archive(p)).toEqual(backup.history);
});
test('legacy restore retains history',async({page:p})=>{
  await saveOrder(p);const before=await stored(p);const legacy={...before,dark:true};delete legacy.history;
  await button(p,'Settings').click();await upload(p,legacy,'#restore');await expect.poll(()=>stored(p)).toEqual({...before,dark:true});
});
test('delete requires confirmation and targets only the selected order',async({page:p})=>{
  await two(p);handle(p,false);await button(p,'Delete').first().click();expect(await archive(p)).toHaveLength(2);
  handle(p);await button(p,'Delete').last().click();await p.reload();expect((await archive(p)).map(r=>r.order)).toEqual(['2026-12-22']);
});
test('read-only history survives offline reload in dark mobile layout',async({page:p,context})=>{
  await p.setViewportSize({width:360,height:800});await p.evaluate(()=>state.dark=true);await saveOrder(p);
  await p.evaluate(async()=>{await navigator.serviceWorker.register('./sw.js');await navigator.serviceWorker.ready});
  await expect.poll(()=>p.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);await p.reload();await openHistory(p);await button(p,'View order').click();
  await expect(p.locator('body')).toHaveClass('dark');await expect(p.locator('.recordDetail input')).toHaveCount(0);
  await expect(p.locator('.recordDetail')).toContainText('Hamburger Buns');
  expect(await p.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);await context.setOffline(false);
});

test('Phase 1 legacy active defaults migrate once, preserving reordered/custom rows, safety and saved history',async({page:p})=>{
 await p.goto('/');
 const seeded=await p.evaluate(()=>{
   state.order='2026-12-15';state.mode='tue';
   for(const d of range(state.order,schedule().e))state.forecasts[d]={sales:'10000'};
   state.counts.Pickles={0:'4'};state.final={'Hamburger Buns':'3','Hot Dog Buns':'1'};
   state.safety={enabled:true,preferences:{'Ground Beef':{mode:'fixed',value:1}},overrides:{Pickles:{mode:'percentage',value:5}}};
   state.products=state.products.map(x=>clone(phase1LegacyRows.find(y=>y[0]===x[0])??x));
   const cheese=state.products.find(x=>x[0]==='Cheese');cheese[3][1][1]=1400;
   state.products.reverse();state.dark=true;
   state.history=[snapshot('2026-12-15T18:00:00.000Z')];
   delete state.yieldRevision;save();return clone(state);
 });
 await p.reload();
 const upgraded=await p.evaluate(()=>clone(state));
 const expected={...seeded,yieldRevision:1,products:seeded.products.map(row=>
   ({'Hamburger Buns':['Hamburger Buns','box',1842,[['Bags',184.2],['Racks',921]],true],
     Pickles:['Pickles','case',9741,[['Jars',2435.25]],false],
     Potatoes:['Potatoes','bag',767,[['Bags',767]],false],
     'Ground Beef':['Ground Beef','case',710,[['Cases',710]],false],
     Tomatoes:['Tomatoes','case',7981,[['Cases',7981]],false]}[row[0]]??row))};
 expect(upgraded).toEqual(expected);
 expect(upgraded.history).toEqual(seeded.history);
 await p.evaluate(()=>{const beef=state.products.find(x=>x[0]==='Ground Beef');beef[2]=675;beef[3][0][1]=675;save()});
 await p.reload();
 expect(await p.evaluate(()=>state.products.find(x=>x[0]==='Ground Beef')[2])).toBe(675);
 expect(await p.evaluate(()=>state.history)).toEqual(seeded.history);
});
test('Phase 1 restores pre-upgrade backups faithfully and retains old yields after reload',async({page:p})=>{
 await p.goto('/');
 const backup=await p.evaluate(()=>{
   const b=clone(state);b.products=b.products.map(x=>clone(phase1LegacyRows.find(y=>y[0]===x[0])??x));delete b.yieldRevision;return b;
 });
 await p.evaluate(async data=>{window.confirm=()=>true;await restore(new File([JSON.stringify(data)],'legacy.json',{type:'application/json'}))},backup);
 await p.reload();
 expect(await p.evaluate(()=>clone(state))).toEqual({...backup,yieldRevision:1,history:[]});
});
