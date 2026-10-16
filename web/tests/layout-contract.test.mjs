// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=name=>readFile(new URL('../'+name,import.meta.url),'utf8');
test('table colgroups and header semantics define exact six/five-column contracts',async()=>{
 const html=await read('index.html');
 for(const [name,columns,numeric] of [
  ['readings',['identity','value','quality','timestamp','age','evidence'],['value']],
  ['series',['identity','count','minimum','mean','maximum'],['count','minimum','mean','maximum']],
 ]){
  const table=html.match(new RegExp(`<table class="evidence-${name}-table">([\\s\\S]*?)</table>`))[1];
  assert(table.indexOf('<caption>')<table.indexOf('<colgroup>'),'caption precedes colgroup');
  assert(table.indexOf('<colgroup>')<table.indexOf('<thead>'),'colgroup precedes table sections');
  assert.equal((table.match(/<col class=/g)||[]).length,columns.length);
  const headers=[...table.matchAll(/<th scope="col" data-column="([^"]+)"([^>]*)>/g)];
  assert.deepEqual(headers.map(h=>h[1]),columns);
  for(const header of headers)assert.equal(header[2].includes('cell-number'),numeric.includes(header[1]));
 }
});
test('layout CSS encodes shared gutters, fixed column layout and intentional responsive stacking',async()=>{
 const css=await read('style.css'),contract=css.slice(css.indexOf('/* Alignment contract:'));
 assert.match(contract,/--evidence-gutter:24px/);assert.match(contract,/--evidence-cell-padding:16px/);
 assert.match(contract,/table-layout:fixed/);assert.match(contract,/\.cell-number\{text-align:right;font-variant-numeric:tabular-nums/);
 assert.match(contract,/\.evidence-readings-table \.col-identity\{width:320px\}/);
 assert.match(contract,/\.evidence-series-table \.col-identity\{width:320px\}/);
 assert.match(contract,/\.evidence-observations\{margin:0 var\(--evidence-gutter\) var\(--evidence-gutter\)\}/);
 assert.match(contract,/\.evidence-analysis\{padding:var\(--evidence-gutter\)\}/);
 assert.match(contract,/grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
 assert.match(contract,/@media\(max-width:960px\).*grid-template-columns:minmax\(0,1fr\)/);
 assert.match(contract,/@media\(max-width:500px\).*dl>div\{grid-template-columns:minmax\(0,1fr\)/);
 assert.match(contract,/\.evidence-table-wrap\{max-width:100%;overflow:auto/);
});
