// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
test('hidden charts initialize without drawing; switching pauses playback and preserves selected samples',async()=>{
 const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
 class Element{constructor(){this.hidden=false;this.checked=true;this.value='180';this.clientWidth=640;this.style={};this.children=[];}setAttribute(){}append(...nodes){this.children.push(...nodes);}replaceChildren(...nodes){this.children=nodes;}}
 const nodes=new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(m=>[m[1],new Element()]));nodes.get('panel-signals').hidden=true;
 const listeners={},frames=new Map(),timers=new Map();let next=1,draws=0;
 const window={GaugeRenderer:{draw(){draws++;},dispose(){}},addEventListener(k,v){listeners[k]=v;},removeEventListener(k){delete listeners[k];}};
 const document={hidden:false,getElementById:id=>{assert(nodes.has(id),id);return nodes.get(id);},querySelectorAll:()=>[],createElement:()=>new Element(),createTextNode:text=>({textContent:text}),addEventListener(){},removeEventListener(){}};
 const context=vm.createContext({document,window,console,Date,URL,Blob,structuredClone,clearInterval:id=>timers.delete(id),setInterval:fn=>{const id=next++;timers.set(id,fn);return id;},requestAnimationFrame:fn=>{const id=next++;frames.set(id,fn);return id;},cancelAnimationFrame:id=>frames.delete(id),setTimeout(){}});
 vm.runInContext(await readFile(new URL('../model.js',import.meta.url),'utf8'),context);
 vm.runInContext(await readFile(new URL('../app.js',import.meta.url),'utf8'),context);
 const flush=()=>{for(const [id,fn] of [...frames]){frames.delete(id);fn();}};
 assert.equal(draws,0);assert.equal(window.GaugeApp.snapshot().samples,181);
 nodes.get('panel-signals').hidden=false;listeners.gaugepanelchange({detail:{active:'signals'}});flush();assert(draws>0);
 nodes.get('inspect').value='100';nodes.get('inspect').oninput();nodes.get('run').onclick();assert.equal(timers.size,1);assert.equal(window.GaugeApp.snapshot().running,true);
 const before=window.GaugeApp.snapshot(),beforeDraws=draws;nodes.get('panel-signals').hidden=true;listeners.gaugepanelchange({detail:{active:'evidence'}});listeners.resize();listeners.gaugechartresize();flush();
 assert.equal(timers.size,0);assert.equal(draws,beforeDraws);assert.equal(window.GaugeApp.snapshot().running,false);assert.equal(window.GaugeApp.snapshot().selected,before.selected);assert.equal(window.GaugeApp.snapshot().samples,before.samples);
 nodes.get('panel-signals').hidden=false;listeners.gaugepanelchange({detail:{active:'signals'}});flush();assert(draws>beforeDraws);assert.equal(window.GaugeApp.snapshot().selected,100);assert.equal(window.GaugeApp.snapshot().running,false);
 const retained=window.GaugeApp.exportSnapshot(),count=retained.samples.length;
 listeners.gaugesetupapply({detail:{run:{runId:'synthetic-test-run',configuration:{profile:{label:'Metadata only'}}}}});
 assert.equal(window.GaugeApp.snapshot().samples,1);assert.equal(window.GaugeApp.snapshot().setupRunId,'synthetic-test-run');assert.equal(retained.samples.length,count);assert.equal(nodes.get('reset').disabled,true);assert.equal(nodes.get('gaps').disabled,true);assert.equal(window.GaugeApp.exportSnapshot().generatorSettings.includeMissingSamples,true);assert.match(retained.batteryConvention,/Synthetic battery-terminal/);assert.match(retained.integration,/Unknown intervals excluded/);
 nodes.get('reset').onclick();assert.equal(window.GaugeApp.snapshot().setupRunId,'synthetic-test-run');nodes.get('gaps').checked=false;nodes.get('gaps').onchange();assert.equal(nodes.get('gaps').checked,true);
 assert.equal(window.GaugeApp.exportSnapshot().samples[0].gpuC,context.GaugeModel.sample(0).gpuC);
});
