// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {initializeEvidenceUI} from '../evidence-controller.mjs';
import {analyze,analyzeSource,ingest} from '../../src/scientific.mjs';
import {demoEvidence} from '../../src/evidence.mjs';
const envelope=()=>({schema:'microgauge-scientific/1',provenance:{kind:'synthetic',sourceId:'synthetic-test',sourceRevision:'1',description:'Invented UI test fixture'},evidence:demoEvidence()});
const adapter={ingestText:async raw=>ingest(raw),analyzeSource:async record=>analyzeSource(record),syntheticText:()=>JSON.stringify(envelope()),decodeEvidenceBytes:bytes=>new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes)};
class Element{
 constructor(){this.children=[];this.dataset={};this.listeners={};this.attributes={};this.textContent='';this.value='';}
 set innerHTML(_){throw Error('Unsafe HTML sink');}
 append(...children){this.children.push(...children);}
 replaceChildren(...children){this.children=children;}
 setAttribute(k,v){this.attributes[k]=v;}
 addEventListener(k,v){this.listeners[k]=v;}
 click(){if(!this.disabled)return this.listeners.click?.({target:this});}
}
async function harness(overrides={}){
 const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
 const nodes=new Map([...html.matchAll(/id="(evidence-[^"]+)"/g)].map(m=>[m[1],new Element()]));
 const doc={getElementById:id=>{assert(nodes.has(id),`missing markup ${id}`);return nodes.get(id);},createElement:()=>new Element(),listeners:{},addEventListener(k,v){this.listeners[k]=v;}};
 let timer=null;const clock={setInterval(fn){timer=fn;return 1;},clearInterval(){timer=null;},setTimeout(fn){fn();},listeners:{},addEventListener(k,v){this.listeners[k]=v;}};
 const ui=initializeEvidenceUI({...adapter,...overrides},doc,clock);await ui.ready;
 return {ui,doc,clock,$:id=>nodes.get(`evidence-${id}`),tick:()=>timer?.(),playing:()=>!!timer};
}
const file=raw=>({size:Buffer.byteLength(raw),arrayBuffer:async()=>new TextEncoder().encode(raw).buffer});
test('initial synthetic journey and exact backend descriptive results',async()=>{
 const {$,ui}=await harness();const report=analyze(adapter.syntheticText());
 assert.equal(ui.snapshot().hasRecord,true);assert.match($('mode').textContent,/SYNTHETIC/);assert.equal($('refused').textContent,report.refusedFrameCount);
 assert.equal($('input-hash').textContent,report.inputSha256);assert.equal($('method-hash').textContent,report.procedure.sha256);assert.equal($('report-hash').textContent,report.reportSha256);
 assert.equal($('series').children.length,report.series.length);assert.equal($('series').children[0].children[1].textContent,`${report.series[0].includedCount} / ${report.series[0].count}`);
 $('next').click();assert.equal($('position').textContent,'2 / 5');$('next').click();assert.match($('verdict').textContent,/REFUSED/);assert.equal($('readings').children[0].children[0].colSpan,6);
 $('next').click();assert($('reasons').children.some(x=>x.textContent.includes('80')));$('next').click();assert($('reasons').children.some(x=>x.textContent.includes('unknown')));
});
test('imports retain original text, label origin independently, render strings safely and export exact source',async()=>{
 const {$}=await harness(),source=envelope();source.evidence.sessionId='<img src=x onerror=alert(1)>';const raw='\n '+JSON.stringify(source,null,2)+'\n';
 await $('file').listeners.change({target:{files:[file(raw)]}});assert.match($('mode').textContent,/IMPORTED/);assert.equal($('session').textContent,source.evidence.sessionId);
 let blob;const previous=URL.createObjectURL,revoke=URL.revokeObjectURL;URL.createObjectURL=value=>{blob=value;return 'blob:test';};URL.revokeObjectURL=()=>{};
 try{$('download').click();assert.equal(await blob.text(),raw);$('report-download').click();assert.deepEqual(JSON.parse(await blob.text()),analyze(raw));}finally{URL.createObjectURL=previous;URL.revokeObjectURL=revoke;}
});
test('bad, oversized and invalid UTF-8 imports retain old source and stop playback',async()=>{
 const {$,ui}=await harness();const before=$('input-hash').textContent;$('play').click();assert(ui.snapshot().playing);
 for(const candidate of [file('{'),{size:1048577,arrayBuffer:()=>assert.fail('oversized input was read')},{size:1,arrayBuffer:async()=>new Uint8Array([255]).buffer}]){
  await $('file').listeners.change({target:{files:[candidate]}});assert.equal($('input-hash').textContent,before);assert.match($('import-status').textContent,/Could not load/);assert.equal(ui.snapshot().playing,false);
 }
});
test('clear, loading cancellation and late import completion cannot resurrect old data',async()=>{
 const {$,ui}=await harness();let resolve;const pending=$('file').listeners.change({target:{files:[{size:1,arrayBuffer:()=>new Promise(r=>{resolve=r;})}]}});
 assert.equal(ui.snapshot().busy,true);assert.equal($('download').disabled,true);$('clear').click();assert.equal($('empty').hidden,false);assert.equal($('loaded').hidden,true);
 resolve(new TextEncoder().encode(adapter.syntheticText()).buffer);await pending;assert.equal(ui.snapshot().hasRecord,false);assert.equal($('download').disabled,true);
 await $('demo').click();assert.equal(ui.snapshot().hasRecord,true);
});
test('playback ends at the last frame, pauses on hide, and does not change source identity',async()=>{
 const {$,doc,tick,playing}=await harness();const hash=$('input-hash').textContent;$('play').click();assert(playing());for(let i=0;i<4;i++)tick();assert.equal(playing(),false);assert.equal($('position').textContent,'5 / 5');
 $('play').click();assert.equal($('position').textContent,'1 / 5');doc.hidden=true;doc.listeners.visibilitychange();assert.equal(playing(),false);assert.equal($('input-hash').textContent,hash);
});
test('initial adapter error presents an actionable empty state without invented hashes',async()=>{
 const {$,ui}=await harness({ingestText:async()=>{throw Error('WebCrypto is unavailable. Use HTTPS or localhost.');}});assert.equal(ui.snapshot().hasRecord,false);assert.equal($('empty').hidden,false);assert.match($('import-status').textContent,/HTTPS/);assert.equal($('report-hash').textContent,'');
});

test('exact boundary values are never rounded into contradictory labels; absent gap stays absent',async()=>{
 const {$}=await harness(),source=envelope();source.evidence.frames[0].readings[0].value=79.9999;
 await $('file').listeners.change({target:{files:[file(JSON.stringify(source))]}});
 assert.equal($('readings').children[0].children[1].textContent,'79.9999 °C');assert.match($('verdict').textContent,/PASS/);
 source.evidence.frames[0].readings[0].value=-0.00001;
 await $('file').listeners.change({target:{files:[file(JSON.stringify(source))]}});
 assert.equal($('readings').children[0].children[1].textContent,'-0.00001 °C');assert.match($('verdict').textContent,/REFUSED/);
 source.evidence.frames[0].readings=[];
 await $('file').listeners.change({target:{files:[file(JSON.stringify(source))]}});
 assert.match($('readings').children[0].children[0].textContent,/No readings supplied/);
});
test('pagehide invalidates pending import and restores usable previous results',async()=>{
 const {$,ui,clock}=await harness();let resolve;const pending=$('file').listeners.change({target:{files:[{size:1,arrayBuffer:()=>new Promise(r=>{resolve=r;})}]}});
 assert(ui.snapshot().busy);clock.listeners.pagehide();assert.equal(ui.snapshot().busy,false);assert.equal($('download').disabled,false);
 resolve(new TextEncoder().encode(adapter.syntheticText()).buffer);await pending;assert.equal(ui.snapshot().busy,false);assert.equal(ui.snapshot().origin,'synthetic');
});

test('all five browser-adapter scenarios render exact backend identities and frame decisions',async()=>{
 const browserAdapter=await import('../../src/browser.mjs');
 for(const scenario of ['mixed','passing','threshold','unknown-age','failed-provider']){
  const raw=browserAdapter.syntheticText(scenario),expected=analyze(raw);
  const {$}=await harness({...browserAdapter,syntheticText:()=>raw});
  assert.equal($('input-hash').textContent,expected.inputSha256,scenario);
  assert.equal($('report-hash').textContent,expected.reportSha256,scenario);
  assert.equal($('refused').textContent,expected.refusedFrameCount,scenario);
  for(let i=0;i<expected.frameCount;i++){
   assert.equal($('verdict').dataset.status,expected.frames[i].status,`${scenario} frame ${i}`);
   if(i+1<expected.frameCount)$('next').click();
  }
 }
});

test('semantic column mapping and numeric alignment hooks stay paired with exact data',async()=>{
 const {$}=await harness();
 const readings=$('readings').children[0].children;
 assert.deepEqual(readings.map(c=>c.dataset.column),['identity','value','quality','timestamp','age','evidence']);
 assert.equal(readings[1].className,'cell-number');assert.match(readings[1].textContent,/°C$/);
 assert.equal(readings[0].className,undefined);
 const series=$('series').children[0].children;
 assert.deepEqual(series.map(c=>c.dataset.column),['identity','count','minimum','mean','maximum']);
 for(const cell of series.slice(1))assert.equal(cell.className,'cell-number');
});

test('switching to signals pauses evidence replay without clearing source or selected frame',async()=>{
 const {$,ui,clock,tick}=await harness();const hash=$('input-hash').textContent;$('play').click();tick();assert(ui.snapshot().playing);const position=ui.snapshot().position;
 clock.listeners.gaugepanelchange({detail:{active:'signals'}});assert.equal(ui.snapshot().playing,false);assert.equal(ui.snapshot().position,position);assert.equal($('input-hash').textContent,hash);
 clock.listeners.gaugepanelchange({detail:{active:'evidence'}});assert.equal(ui.snapshot().position,position);assert.equal(ui.snapshot().playing,false);
});

test('one ingest passes the exact branded candidate to one analysis without analyzeText',async()=>{
 let ingests=0,analyses=0,candidate;
 const {ui}=await harness({ingestText:async raw=>{ingests++;candidate=ingest(raw);return candidate;},analyzeSource:async record=>{analyses++;assert.equal(record,candidate);return analyzeSource(record);},analyzeText:()=>assert.fail('raw input must not be analyzed twice')});
 assert.equal(ui.snapshot().hasRecord,true);assert.equal(ingests,1);assert.equal(analyses,1);
});
test('cancellation after ingest prevents analysis and retains the previous source',async()=>{
 let delay=false,resolve,analyses=0;
 const {$,clock,ui}=await harness({ingestText:raw=>delay?new Promise(r=>{resolve=()=>r(ingest(raw));}):ingest(raw),analyzeSource:record=>{analyses++;return analyzeSource(record);}});
 const old=$('input-hash').textContent;delay=true;const pending=$('demo').click();
 await new Promise(r=>setImmediate(r));clock.listeners.pagehide();resolve();await pending;
 assert.equal(analyses,1);assert.equal($('input-hash').textContent,old);assert.equal(ui.snapshot().busy,false);
});
test('source export reports a download request rather than confirmed completion',async()=>{
 const {$}=await harness();$('download').click();assert.match($('import-status').textContent,/Download requested/);assert.doesNotMatch($('import-status').textContent,/Downloaded/);
});
