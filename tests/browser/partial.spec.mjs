import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';

const packs=[
  ['Hot Dogs','Bags',4,35752,8938],
  ['Cheese','Sleeves',4,5407,1352],
  ['Lettuce','Heads',24,16234,676],
  ['Mushrooms','Bags',4,15308,3827]
];
const click=(p,name)=>p.getByRole('button',{name,exact:true}).click();
const card=(p,name)=>p.locator('article').filter({has:p.getByRole('heading',{name,exact:true})});
const stored=p=>p.evaluate(()=>JSON.parse(localStorage.getItem('fg-order-test-v1')));
async function download(p,name){
  const ready=p.waitForEvent('download');
  await click(p,name);
  return readFile(await (await ready).path(),'utf8');
}
async function upload(p,id,data){
  const dialog=p.waitForEvent('dialog');
  const task=p.locator(id).setInputFiles({name:'test.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
  const d=await dialog;
  await d.accept();await task;
  return d.message();
}
test.beforeEach(async({page:p})=>{
  await p.goto('/');
  await p.evaluate(()=>{
    state.order='2026-12-15';
    state.counts=Object.fromEntries(state.products.map(([n])=>[n,{0:'0'}]));
    state.final={'Hamburger Buns':'1','Hot Dog Buns':'1'};
    for(const d of range(state.order,schedule().e))state.forecasts[d]={sales:'10000'};
    save();go('Inventory');
  });
});
for(const [name,unit,size,yieldUSD,looseUSD] of packs){
  test(name+' preference, input validation and reload',async({page:p})=>{
    const item=card(p,name),mode=item.getByRole('combobox'),cases=item.getByLabel(/Cases/),pieces=item.getByLabel(unit);
    await expect(mode).toHaveValue('full');
    await expect(cases).toHaveAttribute('step','1');
    await cases.fill('0.5');
    await expect(item).toContainText('Check inventory');
    await mode.selectOption('partial');
    await expect(item).toContainText(size+' '+unit.toLowerCase()+' per case');
    await expect(cases).toHaveAttribute('inputmode','decimal');
    await expect(cases).toHaveAttribute('step','0.01');
    await expect(pieces).toHaveAttribute('step','1');
    await expect(item.locator('.result')).toBeVisible();
    await pieces.fill('1.5');await expect(item).toContainText('Check inventory');
    await pieces.fill('1');await cases.fill('-0.1');await expect(item).toContainText('Check inventory');
    await cases.fill('0.25');
    p.once('dialog',d=>d.accept());await mode.selectOption('full');
    await expect(mode).toHaveValue('partial');
    await p.reload();await click(p,'Inventory');
    await expect(cases).toHaveValue('0.25');await expect(pieces).toHaveValue('1');
    expect((await stored(p)).partialCases).toEqual({[name]:true});
    await cases.fill('1');await mode.selectOption('full');await p.reload();await click(p,'Inventory');
    await expect(mode).toHaveValue('full');await expect(pieces).toHaveValue('1');
  });
  test(name+' exact pack conversions and whole-case rounding',async({page:p})=>{
    const results=await p.evaluate(({name,size,yieldUSD})=>{
      const product=state.products.find(([n])=>n===name);
      const calculate=(cases,loose,demand)=>{
        state.counts[name]={0:cases,1:loose};
        for(const f of Object.values(state.forecasts))f.sales=demand/4;
        return calc(product);
      };
      const legacy=calculate(0,1,0);
      state.partialCases={[name]:true};
      return [legacy,calculate(0,1,0),calculate(0,size,yieldUSD),calculate(0.25,size/2,1.75*yieldUSD),
        calculate(0.25,size/2,1.75*yieldUSD+0.01),calculate(0.375,1,0)];
    },{name,size,yieldUSD});
    const [legacy,one,pack,exact,over,mixed]=results;
    expect(legacy.stock).toBe(looseUSD);
    expect(one.stock).toBeCloseTo(yieldUSD/size,10);
    expect(pack.stock).toBe(yieldUSD);expect(pack.qty).toBe(0);
    expect(exact.qty).toBe(1);expect(over.qty).toBe(2);
    expect(mixed.stock).toBeCloseTo((0.375+1/size)*yieldUSD,10);
    expect(mixed.ready).toBe(true);
  });
  test(name+' saved partial quantities survive JSON, CSV and full backup',async({page:p})=>{
    const item=card(p,name);
    await item.getByRole('combobox').selectOption('partial');
    await item.getByLabel('Cases (partial allowed)').fill('0.25');
    await item.getByLabel(unit).fill('1');
    await click(p,'Summary');await click(p,'Save completed order');await click(p,'Order History');
    await click(p,'View order');await expect(p.locator('.recordDetail')).toContainText('Cases 0.25');
    const json=JSON.parse(await download(p,'Export JSON')),r=json.orders[0];
    expect(r.partialCases).toEqual({[name]:true});
    expect(r.counts[name]).toEqual({0:'0.25',1:'1'});
    const result=r.items.find(x=>x.name===name);
    expect(result.stock).toBeCloseTo(yieldUSD*(0.25+1/size),10);
    expect(result.quantity).toBe(Math.ceil((40000-result.stock)/yieldUSD));
    const row=(await download(p,'Export CSV')).split('\r\n').find(line=>line.includes('"'+name+'"'));
    expect(row).toContain('"Cases","0.25"');expect(row).toContain('"'+unit+'","1"');
    expect(row).toContain('"Partial cases","'+(0.25+1/size)+'"');
    await click(p,'Settings');
    const backup=JSON.parse(await download(p,'Export backup'));
    await p.evaluate(()=>{delete state.partialCases;state.counts={};state.history=[];save()});
    await click(p,'Order History');
    expect(await upload(p,'#historyFile',json)).toContain('1 added');
    expect((await stored(p)).partialCases).toBeUndefined();
    await click(p,'Settings');expect(await upload(p,'#restore',backup)).toContain('Replace saved app data');
    await expect.poll(()=>stored(p)).toEqual(backup);
  });
}
test('legacy backup with loose inventory replays original yields for all four products',async({page:p})=>{
  await p.evaluate(()=>{
    for(const n of ['Cheese','Lettuce','Hot Dogs','Mushrooms'])state.counts[n][1]='3';
    save();go('Summary');
  });
  await click(p,'Save completed order');
  const legacy=await stored(p);
  expect(legacy.history[0]).not.toHaveProperty('partialCases');
  await p.evaluate(()=>{state.partialCases={Cheese:true};state.history=[];save()});
  await click(p,'Settings');expect(await upload(p,'#restore',legacy)).toContain('Replace saved app data');
  await expect.poll(()=>stored(p)).toEqual(legacy);
  await click(p,'Inventory');
  for(const [name,unit,,,loose] of packs){
    await expect(card(p,name).getByRole('combobox')).toHaveValue('full');
    await expect(card(p,name).getByLabel(unit)).toHaveValue('3');
    expect(legacy.history[0].items.find(x=>x.name===name).stock).toBe(3*loose);
  }
});
test('reject unsupported counting preferences atomically',async({page:p})=>{
  const before=await stored(p);await click(p,'Settings');
  expect(await upload(p,'#restore',{...before,partialCases:{Pickles:true}})).toContain('Invalid backup');
  expect(await stored(p)).toEqual(before);
});
test('partial mode and dark mobile layout work offline',async({page:p,context})=>{
  await p.setViewportSize({width:360,height:800});
  await p.evaluate(async()=>{state.dark=true;save();await navigator.serviceWorker.register('./sw.js');await navigator.serviceWorker.ready});
  await expect.poll(()=>p.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);await p.reload();await click(p,'Inventory');
  for(const [name] of packs)await card(p,name).getByRole('combobox').selectOption('partial');
  await p.reload();await click(p,'Inventory');await expect(p.locator('body')).toHaveClass('dark');
  for(const [name] of packs)await expect(card(p,name).getByRole('combobox')).toHaveValue('partial');
  expect(await p.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await context.setOffline(false);
});
