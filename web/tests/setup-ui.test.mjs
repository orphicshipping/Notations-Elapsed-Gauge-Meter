// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as api from '../../src/setup-profile.mjs';
import {initializeSetupUI} from '../setup-controller.mjs';
async function harness(overrides={},apiOverrides={}){
 const html=await readFile(new URL('../index.html',import.meta.url),'utf8'),nodes=new Map();
 class Element{constructor(){this.value='';this.checked=false;this.disabled=false;this.hidden=false;this.textContent='';this.listeners={};}set innerHTML(_){throw Error('HTML injection sink');}setAttribute(){}addEventListener(k,v){this.listeners[k]=v;}click(){return this.listeners.click?.();}}
 for(const m of html.matchAll(/\bid="([^"]+)"/g))nodes.set(m[1],new Element());
 const $=id=>nodes.get('setup-'+id);$('station').value='Local demo station';$('profile').value='fictional-gpu';$('label').value='Fictional GPU';
 const events=[],win={listeners:{},addEventListener(k,v){this.listeners[k]=v;},CustomEvent:class{constructor(type,{detail}){this.type=type;this.detail=detail;}},dispatchEvent:event=>events.push(event),setTimeout:()=>{},...overrides};
 const doc={getElementById:id=>{assert(nodes.has(id),id);return nodes.get(id);},createElement:()=>new Element()};
 const ui=initializeSetupUI({...api,...apiOverrides},doc,win);return {$,ui,win,events};
}
test('unknown metadata remains unknown and applied profile cannot drift with edited draft',async()=>{
 const {$,ui,events}=await harness();await ui.apply();const first=ui.snapshot().applied;
 assert.equal(first.configuration.profile.model,null);assert.equal(first.configuration.profile.dimensionsMm,null);assert.equal(first.configuration.model.predictive,false);
 assert(Object.isFrozen(first.configuration));$('model').value='New draft label';assert.equal(first.configuration.profile.model,null);
 assert.equal(events.at(-1).detail.active,'signals');assert.equal(events.find(e=>e.type==='gaugesetupapply').detail.run,first);
 await ui.apply();assert.notEqual(ui.snapshot().applied.runId,first.runId);assert.equal(ui.snapshot().previous.run,first);
});
test('previous generated data retained; further replacement requires download and saved confirmation',async()=>{
 let chart={samples:[{gpuC:62}],generator:'synthetic-demo-v1'};const {$,ui}=await harness({GaugeApp:{exportSnapshot:()=>structuredClone(chart)}});
 await ui.apply();const first=ui.snapshot().applied;assert.deepEqual(ui.snapshot().previous.syntheticChart,chart);
 chart.samples.push({gpuC:63});await ui.apply();assert.equal(ui.snapshot().applied,first);assert.match($('status').textContent,/Save the previous/);
 const previousCreate=URL.createObjectURL;let blob;URL.createObjectURL=data=>{blob=data;return 'blob:synthetic-test';};
 try{$('export-previous').click();assert.equal($('previous-saved').disabled,false);assert.equal(JSON.parse(await blob.text()).syntheticChart.samples.length,1);}
 finally{URL.createObjectURL=previousCreate;}
 $('previous-saved').checked=true;await ui.apply();assert.notEqual(ui.snapshot().applied.runId,first.runId);assert.equal(ui.snapshot().previous.syntheticChart.samples.length,2);assert.equal($('previous-saved').checked,false);
});
test('invalid partial dimensions fail without replacing applied state; zero/NaN are not unknown',async()=>{
 const {$,ui}=await harness();await ui.apply();const first=ui.snapshot().applied;
 $('length').value='10';await ui.apply();assert.equal(ui.snapshot().applied,first);assert.match($('status').textContent,/all three/);
 $('width').value='20';$('height').value='0';await ui.apply();assert.equal(ui.snapshot().applied,first);assert.match($('status').textContent,/positive/);
 $('height').value='NaN';await ui.apply();assert.equal(ui.snapshot().applied,first);
});
test('offline replay navigation does not apply or modify configuration; custom strings render as text',async()=>{
 const {$,ui,events}=await harness();$('replay').click();assert.equal(events.at(-1).detail.active,'evidence');assert.equal(ui.snapshot().applied,null);
 $('label').value='<img src=x onerror=alert(1)>';await ui.apply();assert.match($('applied-label').textContent,/<img/);assert.equal(ui.snapshot().applied.configuration.mode,'synthetic');
});
test('setup markup has no enabled networking controls and defaults to setup',async()=>{
 const html=await readFile(new URL('../index.html',import.meta.url),'utf8');assert.match(html,/<button[^>]*disabled[^>]*>OWN NETWORK · UNAVAILABLE/);assert.match(html,/id="tab-setup"[^>]*aria-selected="true"/);
 assert.match(html,/No connection, discovery, scanning or network configuration/);assert.match(html,/These fields do not adjust or change the synthetic generator/);
});

test('leaving page or Setup invalidates a pending Apply before run creation',async()=>{
 for(const event of ['pagehide','gaugepanelchange']){
  let resolve,captured;const {ui,win}=await harness({}, {applyProfile:draft=>{captured=draft;return new Promise(r=>{resolve=r;});}});
  const pending=ui.apply();assert(ui.snapshot().busy);win.listeners[event]({detail:{active:'evidence'}});assert.equal(ui.snapshot().busy,false);
  resolve(await api.applyProfile(captured));await pending;assert.equal(ui.snapshot().applied,null);assert.equal(ui.snapshot().revision,0);
 }
});
