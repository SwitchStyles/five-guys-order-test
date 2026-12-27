import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read=p=>fs.readFileSync(''+p);
test('Icon isolation R1: scoped versioned browser icons, artwork integrity, fallbacks, unchanged PWA identity and offline coverage',()=>{
 const html=read('index.html').toString();
 assert.ok(html.includes('<link rel="icon" type="image/x-icon" href="./favicon.ico"><link rel="icon" type="image/png" sizes="192x192" href="./order-test-favicon-r1.png"><link rel="apple-touch-icon" sizes="180x180" href="./order-test-touch-r1.png">'));
 assert.deepEqual(read('order-test-favicon-r1.png'),read('icon-192.png'));
 const touch=read('order-test-touch-r1.png');assert.equal(touch.readUInt32BE(16),180);assert.equal(touch.readUInt32BE(20),180);assert.deepEqual(touch,read('apple-touch-icon.png'));
 assert.deepEqual(touch,read('icon-180.png'));
 const ico=read('favicon.ico');assert.equal(ico.readUInt16LE(0),0);assert.equal(ico.readUInt16LE(2),1);assert.ok(ico.readUInt16LE(4)>=2);
 assert.deepEqual(JSON.parse(read('manifest.json')),{"name":"Five Guys Master Order Calculator TEST","short_name":"Order TEST","start_url":"./","scope":"./","display":"standalone","background_color":"#f5f6f8","theme_color":"#c41e32","icons":[{"src":"icon-192.png","sizes":"192x192","type":"image/png","purpose":"any"},{"src":"icon-512.png","sizes":"512x512","type":"image/png","purpose":"any"}],"id":"./"});
 const sw=read('sw.js').toString();for(const f of ["order-test-favicon-r1.png","order-test-touch-r1.png","apple-touch-icon.png","favicon.ico"])assert.ok(sw.includes("'./"+f+"'"));const workflow=fs.readFileSync('.github/workflows/stamped-pages.yml','utf8');for(const f of ["order-test-favicon-r1.png","order-test-touch-r1.png","apple-touch-icon.png","favicon.ico"])assert.ok(workflow.includes(f));
});
