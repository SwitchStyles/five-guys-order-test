import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const html=fs.readFileSync('index.html','utf8'), script=html.split('<script>')[1].split('</script>')[0];
const fixture=JSON.parse(fs.readFileSync('tests/yields.json','utf8'));
const source=script.slice(0,script.indexOf('function set(k,v)'));
function setup(src=source){const c=vm.createContext({localStorage:{getItem:()=>null}});vm.runInContext(src,c);const run=s=>vm.runInContext(s,c);run("state.order='2026-12-15';state.mode='tue';for(const d of range('2026-12-15','2026-12-23'))state.forecasts[d]={sales:10000}");return run}
test('script syntax',()=>new vm.Script(script));
test('verified yields and product order',()=>assert.deepEqual(JSON.parse(setup()('JSON.stringify(defaults)')),fixture));
for(const [i,p] of fixture.entries())test('product calculation '+p[0],()=>{const run=setup();const demand=p[4]?50000:40000;run('state.counts[defaults['+i+'][0]]={0:2}');const c=run('calc(defaults['+i+'])');assert.equal(c.ready,true);assert.equal(c.demand,demand);assert.equal(c.stock,2*p[3][0][1]);assert.ok(Math.abs(c.exact-Math.max(0,demand-2*p[3][0][1])/p[2])<1e-10);assert.equal(c.qty,Math.max(0,Math.ceil(Math.max(0,demand-2*p[3][0][1])/p[2]-1e-10)))});
test('Tuesday schedule',()=>assert.equal(setup()('JSON.stringify(schedule())'),JSON.stringify({o:'2026-12-15',d:'2026-12-16',e:'2026-12-19',ok:true})));
test('Friday schedule',()=>{const r=setup();r("state.mode='fri';state.order='2026-12-18'");assert.equal(r('schedule().e'),'2026-12-23');assert.equal(r('calc(defaults[2]).dates.length'),5);assert.equal(r('calc(defaults[0]).dates.length'),6)});
test('third delivery shortens coverage',()=>{const r=setup();r("state.schedules.push({id:'extra',o:3,d:4})");assert.equal(r('schedule().e'),'2026-12-17')});
test('duplicate delivery rejected',()=>assert.equal(setup()("validSchedules([{id:'a',o:1,d:2},{id:'b',o:3,d:2}])"),false));
test('schedule bounds and duplicate IDs',()=>{const r=setup();assert.equal(r("validSchedules([{id:'a',o:1,d:2}])"),false);assert.equal(r("validSchedules([{id:'a',o:1,d:2},{id:'a',o:3,d:4}])"),false);assert.equal(r("validSchedules([{id:'a',o:7,d:2},{id:'b',o:3,d:4}])"),false)});
test('holiday and closed day',()=>{const r=setup();r("Object.assign(state,{mode:'custom',order:'2026-12-24',delivery:'2026-12-26',end:'2026-12-30'});for(const d of range(state.order,state.end))state.forecasts[d]={sales:1000};state.forecasts['2026-12-25']={status:'closed',sales:9999}");assert.equal(r('calc(defaults[2]).demand'),5000);assert.equal(r('calc(defaults[0]).demand'),6000)});
test('year boundary',()=>assert.equal(setup()("add('2026-12-31',1)"),'2027-01-01'));
test('missing forecast blocks order',()=>{const r=setup();r("delete state.forecasts['2026-12-17']");assert.equal(r('calc(defaults[2]).ready'),false)});
test('invalid dates block order',()=>{const r=setup();r("Object.assign(state,{mode:'custom',delivery:'2026-12-14',end:'2026-12-19'})");assert.equal(r('calc(defaults[2]).ready'),false)});
test('blank and explicit zero inventory',()=>{const r=setup();assert.equal(r('calc(defaults[2]).stock'),0);r("state.counts.Pickles={0:'0'}");assert.equal(r('calc(defaults[2]).ready'),true)});
test('negative and fractional whole counts rejected',()=>{const r=setup();for(const v of [-1,.5]){r('state.counts.Pickles={0:'+v+'}');assert.equal(r('calc(defaults[2]).ready'),false)}});
test('partial counts accepted',()=>{const r=setup();r("state.counts.Onions={0:0.5}");assert.equal(r('calc(defaults[12]).stock'),7436);assert.equal(r('calc(defaults[12]).ready'),true)});
test('four pickle jars equal case',()=>{const r=setup();r("state.counts.Pickles={0:4}");assert.equal(r('calc(defaults[2]).stock'),9741)});
test('stock exceeds demand',()=>{const r=setup();r("state.counts.Pickles={0:100}");assert.equal(r('calc(defaults[2]).qty'),0)});
test('deliberate rounding regression detected',()=>{const r=setup(source.replace('Math.ceil(Math.max(0,exact-1e-10))','Math.floor(Math.max(0,exact-1e-10))'));assert.throws(()=>assert.equal(r('calc(defaults[2]).qty'),5))});

test('leap day and month rollover',()=>{const r=setup();assert.equal(r("add('2028-02-28',1)"),'2028-02-29');assert.equal(r("add('2028-02-29',1)"),'2028-03-01')});
test('exact case demand and just above case demand',()=>{const r=setup();r("for(const d of range('2026-12-16','2026-12-19'))state.forecasts[d]={sales:2435.25}");assert.equal(r('calc(defaults[2]).qty'),1);r("state.forecasts['2026-12-16'].sales+=1");assert.equal(r('calc(defaults[2]).qty'),2)});
test('invalid end date and zero demand',()=>{const r=setup();r("Object.assign(state,{mode:'custom',delivery:'2026-12-16',end:'2026-12-15'})");assert.equal(r('calc(defaults[2]).ready'),false);r("state.mode='tue';for(const d of range('2026-12-15','2026-12-19'))state.forecasts[d]={sales:0}");assert.equal(r('calc(defaults[2]).qty'),0)});
test('schedule validation rejects excess schedules',()=>{const r=setup();assert.equal(r("validSchedules([{id:'a',o:1,d:2},{id:'b',o:2,d:3},{id:'c',o:3,d:4},{id:'d',o:4,d:5}])"),false)});

for(const [mode,value,extra,qty] of [['off',0,0,21],['fixed',2,1334,23],['percentage',5,1076.7,22],['target',23000,1466,23]])test('safety stock '+mode,()=>{const r=setup();const c=r('safetyCoverage(21534,667,8004,'+JSON.stringify({mode,value})+')');assert.ok(Math.abs(c.extra-extra)<1e-8);assert.equal(c.qty,qty)});
test('safety stock disabled and target floor',()=>{const r=setup();assert.equal(r("safetyCoverage(100,10,0,{mode:'fixed',value:5},false).target"),100);assert.equal(r("safetyCoverage(100,10,0,{mode:'target',value:50}).target"),100)});
test('safety stock surplus and zero forecast',()=>{const r=setup();assert.equal(r("safetyCoverage(100,10,200,{mode:'fixed',value:5}).qty"),0);assert.equal(r("safetyCoverage(0,10,0,{mode:'percentage',value:5}).qty"),0)});


function calendarSetup(){return setup(source+script.slice(script.indexOf('let calendarMonth='),script.indexOf('function render(){')))}
test('calendar recurring Tuesday',()=>{const r=calendarSetup();assert.equal(r("calendarCycles('2026-12-15','2026-12-15')[0].d"),'2026-12-16')});
test('calendar recurring Friday',()=>{const r=calendarSetup();assert.equal(r("calendarCycles('2026-12-18','2026-12-18')[0].e"),'2026-12-23')});
test('calendar third delivery',()=>{const r=calendarSetup();r("state.schedules.push({id:'extra',o:3,d:4})");assert.equal(r("calendarCycles('2026-12-15','2026-12-15')[0].e"),'2026-12-17')});
test('calendar holiday replaces regular event',()=>{const r=calendarSetup();r("state.calendarOverrides=[{original:'2026-12-25',o:'2026-12-24',d:'2026-12-26',e:'2026-12-30'}]");assert.equal(r("calendarCycles('2026-12-24','2026-12-25').length"),1);assert.equal(r("calendarCycles('2026-12-24','2026-12-25')[0].o"),'2026-12-24')});
test('calendar leap date validation',()=>{const r=calendarSetup();assert.equal(r("calendarDate('2028-02-29')"),true);assert.equal(r("calendarDate('2027-02-29')"),false)});
test('calendar generation does not mutate active order',()=>{const r=calendarSetup();const before=r('JSON.stringify(state)');r("calendarCycles('2026-12-01','2027-01-31')");assert.equal(r('JSON.stringify(state)'),before)});
test('calendar year boundary',()=>{const r=calendarSetup();assert.equal(r("calendarCycles('2027-01-01','2027-01-01')[0].d"),'2027-01-02')});

// Phase 1 uses known prior default rows, not product positions or a blanket reset.
const prior=[
 ['Hamburger Buns','box',1868,[['Bags',187],['Racks',934]],true],
 ['Pickles','case',13176,[['Jars',3294]],false],
 ['Potatoes','bag',664,[['Bags',664]],false],
 ['Ground Beef','case',675,[['Cases',675]],false],
 ['Cheese','case',5407,[['Cases',5407],['Sleeves',1352]],false],
 ['Tomatoes','case',7334,[['Cases',7334]],false]
];
const phase1Expected=[
 ['Hamburger Buns',1842,[184.2,921]],['Pickles',9741,[2435.25]],
 ['Potatoes',767,[767]],['Ground Beef',710,[710]],['Cheese',4689,[4689,1172.25]],
 ['Tomatoes',7981,[7981]]
];
const json=(r,expr)=>JSON.parse(r('JSON.stringify('+expr+')'));
for(const [name,y,fields] of phase1Expected){
 test('Phase 1 exact default and derived inventory yield: '+name,()=>{
   const p=fixture.find(p=>p[0]===name);
   assert.equal(p[2],y);assert.deepEqual(p[3].map(f=>f[1]),fields);
 });
 test('Phase 1 migrates unchanged legacy '+name,()=>{
   const r=setup();const p=prior.find(p=>p[0]===name);
   r('state.products=[...state.products.filter(p=>p[0]!=='+JSON.stringify(name)+'),'+JSON.stringify(p)+'];delete state.yieldRevision;migratePhase1Yields(state)');
   assert.deepEqual(json(r,'state.products.at(-1)'),fixture.find(p=>p[0]===name));
 });
 test('Phase 1 preserves any customized legacy '+name,()=>{
   const r=setup();const p=structuredClone(prior.find(p=>p[0]===name));p[3][0][1]+=0.01;
   r('state.products=[...state.products.filter(p=>p[0]!=='+JSON.stringify(name)+'),'+JSON.stringify(p)+'];delete state.yieldRevision;migratePhase1Yields(state)');
   assert.deepEqual(json(r,'state.products.at(-1)'),p);
 });
 test('Phase 1 safety stock and exact case boundary: '+name,()=>{
   const r=setup();
   const result=json(r,'(()=>{const p=state.products.find(p=>p[0]==='+JSON.stringify(name)+'); const n=p[0];for(const d of range("2026-12-15","2026-12-19"))state.forecasts[d]={sales:p[2]/(p[4]?5:4)};state.safety={enabled:true,preferences:{[n]:{mode:"fixed",value:2}},overrides:{}};const a=calc(p);state.safety.overrides[n]={mode:"off",value:0};const b=calc(p);return [a,b]})()');
   assert.equal(result[0].safety.extra,2*y);assert.equal(result[0].qty,3);
   assert.equal(result[1].safety.extra,0);assert.equal(result[1].qty,1);
 });
}
test('Phase 1 migration preserves product order, custom rows, all unrelated values and historical snapshots',()=>{
 const r=setup();
 const old=fixture.map(p=>prior.find(x=>x[0]===p[0])??p).reverse();
 const active={products:old,history:[{products:old}],counts:{Pickles:{0:'4'}},forecasts:{'2026-12-15':{sales:1234}},final:{'Hamburger Buns':'2'},safety:{enabled:true,preferences:{'Ground Beef':{mode:'fixed',value:1}},overrides:{Pickles:{mode:'percentage',value:5}}},dark:true,calendarOverrides:[{original:'2026-12-25'}],coverageTargets:{0:123}};
 r('var priorState='+JSON.stringify(active)+';migratePhase1Yields(priorState)');
 assert.deepEqual(json(r,'priorState'),{...active,products:fixture.toReversed(),yieldRevision:1});
 r('priorState.products[0][2]=7334;migratePhase1Yields(priorState)');
 assert.equal(r('priorState.products[0][2]'),7334);
});
test('Phase 1 exact package counts: 10 bun bags, 2 racks, 4 pickle jars, 4 cheese sleeves',()=>{
 const r=setup();
 const result=json(r,'(()=>{const stock=(name,counts)=>{state.counts[name]=counts;return calc(state.products.find(p=>p[0]===name)).stock};return [stock("Hamburger Buns",{0:10}),stock("Hamburger Buns",{1:2}),stock("Pickles",{0:4}),stock("Cheese",{0:0,1:4}),stock("Cheese",{0:.25,1:2})]})()');
 assert.deepEqual(result,[1842,1842,9741,4689,4689*.75]);
});
