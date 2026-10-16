// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {initializePanelTabs} from '../panel-controller.mjs';
function harness(loadCharts=async()=>{}){
 const nodes=new Map();let focused=null;const events=[],frames=[];
 for(const id of ['tab-setup','tab-evidence','tab-signals','panel-setup','panel-evidence','panel-signals','signals-load-status'])nodes.set(id,{id,attributes:{},listeners:{},hidden:false,tabIndex:0,textContent:'',setAttribute(k,v){this.attributes[k]=v;},addEventListener(k,v){this.listeners[k]=v;},focus(){focused=id;}});
 const doc={getElementById:id=>nodes.get(id)},win={scrollY:0,scrolls:[],listeners:{},addEventListener(k,v){this.listeners[k]=v;},Event:class{constructor(type){this.type=type;}},CustomEvent:class{constructor(type,options){this.type=type;this.detail=options.detail;}},dispatchEvent:e=>events.push(e),requestAnimationFrame:callback=>frames.push(callback),scrollTo(options){this.scrolls.push(options);this.scrollY=options.top;}};
 const controller=initializePanelTabs({document:doc,window:win,loadCharts});
 return {controller,nodes,win,events,flush:()=>{frames.splice(0).forEach(fn=>fn());},focused:()=>focused,key:(id,key)=>{let prevented=false;nodes.get(id).listeners.keydown({key,preventDefault(){prevented=true;}});return prevented;}};
}
test('tabs initialize without chart work, expose only active panel, and lazy load charts once',async()=>{
 let loads=0;const h=harness(async()=>loads++),{nodes,controller}=h;
 assert.equal(loads,0);assert.equal(nodes.get('panel-setup').hidden,false);assert.equal(nodes.get('panel-signals').hidden,true);assert.equal(nodes.get('tab-signals').tabIndex,-1);
 nodes.get('tab-signals').listeners.click();await controller.ready();assert.equal(loads,1);assert.equal(controller.snapshot().active,'signals');assert.equal(nodes.get('tab-signals').attributes['aria-selected'],'true');assert.equal(nodes.get('panel-evidence').hidden,true);
 controller.select('evidence');controller.select('signals');await controller.ready();assert.equal(loads,1);
});
test('Arrow/Home/End use three-tab roving focus and leave unrelated keys alone',()=>{
 const h=harness();assert(h.key('tab-setup','ArrowLeft'));assert.equal(h.focused(),'tab-evidence');
 assert(h.key('tab-evidence','Home'));assert.equal(h.focused(),'tab-setup');assert(h.key('tab-setup','End'));assert.equal(h.focused(),'tab-evidence');assert(h.key('tab-evidence','ArrowRight'));assert.equal(h.focused(),'tab-setup');assert.equal(h.key('tab-setup','PageDown'),false);
 assert.equal(h.nodes.get('tab-setup').tabIndex,0);assert.equal(h.nodes.get('tab-signals').tabIndex,-1);assert.equal(h.nodes.get('tab-evidence').tabIndex,-1);
});
test('each panel restores its own scroll position with no animation or stale frame jump',async()=>{
 const h=harness();h.controller.select('evidence');h.flush();h.win.scrollY=900;h.controller.select('signals');h.flush();assert.equal(h.win.scrollY,0);h.win.scrollY=400;
 h.controller.select('evidence');h.flush();assert.equal(h.win.scrollY,900);assert(h.win.scrolls.every(s=>s.behavior==='instant'));
 h.controller.select('signals');h.controller.select('evidence');h.flush();assert.equal(h.win.scrollY,900);assert.equal(h.controller.snapshot().positions.signals,400);
 await h.controller.ready();
});
test('late chart loading announces current panel without reopening hidden view; failures retain evidence',async()=>{
 let resolve;const h=harness(()=>new Promise(r=>{resolve=r;}));h.controller.select('signals');await Promise.resolve();h.controller.select('evidence');resolve();await h.controller.ready();assert.equal(h.controller.snapshot().active,'evidence');assert.equal(h.events.at(-1).detail.active,'evidence');
 const failed=harness(async()=>{throw Error('unavailable');});failed.controller.select('signals');await failed.controller.ready();assert.match(failed.nodes.get('signals-load-status').textContent,/could not load/);failed.controller.select('evidence');assert.equal(failed.nodes.get('panel-evidence').hidden,false);
});
test('tab and panel relationships are explicit and styling includes active and reduced-motion states',async()=>{
 const html=await readFile(new URL('../index.html',import.meta.url),'utf8'),css=await readFile(new URL('../style.css',import.meta.url),'utf8');
 assert.match(html,/role="tablist" aria-label="MicroGauge data panels"/);
 for(const id of ['setup','signals','evidence']){
  assert.match(html,new RegExp(`id="tab-${id}"[^>]*role="tab"[^>]*aria-controls="panel-${id}"`));
  assert.match(html,new RegExp(`id="panel-${id}" role="tabpanel" aria-labelledby="tab-${id}" tabindex="0"`));
 }
 assert.match(html,/src="panel-tabs.mjs"/);assert.doesNotMatch(html,/<script[^>]*src="boot.mjs"/);
 assert.match(css,/\.principal-tabs \[role=tab\]\[aria-selected=true\]/);assert.match(css,/@media\(prefers-reduced-motion:reduce\).*\.principal-switcher/);
});

test('setup view requests navigate without creating a different source or resetting panels',()=>{
 const h=harness();h.win.listeners.gaugeviewrequest({detail:{active:'evidence'}});assert.equal(h.controller.snapshot().active,'evidence');
 h.win.listeners.gaugeviewrequest({detail:{active:'invalid'}});assert.equal(h.controller.snapshot().active,'evidence');
});
