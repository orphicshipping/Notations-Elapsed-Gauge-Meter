(function(root){
'use strict';
const EPOCH='2026-01-01T12:00:00.000Z';
function sample(t, gaps=true){
 const phase=t%180, plugged=phase<105;
 return {t, timestamp:new Date(Date.parse(EPOCH)+t*1000).toISOString(),source:'synthetic-demo-v1',gpuC:gaps&&phase>=70&&phase<80?null: +(52+17*Math.sin(phase/180*Math.PI)**2+1.4*Math.sin(t*.28)).toFixed(1),cpuC:+(47+22*Math.sin((phase+16)/180*Math.PI)**2+2.4*Math.sin(t*.34)).toFixed(1),batteryW:gaps&&phase>=120&&phase<126?null:+(plugged? 19+4*Math.sin(t*.09):-15-3*Math.sin(t*.12)).toFixed(2),powerSource:plugged?'External power (simulated)':'Battery (simulated)'};
}
// Left-endpoint integration: sample power represents the following one-second interval.
function energy(samples){let charge=0,discharge=0,known=0,total=0;for(let i=0;i<samples.length-1;i++){let dt=samples[i+1].t-samples[i].t,p=samples[i].batteryW;total+=dt;if(p===null)continue;known+=dt;if(p>=0)charge+=p*dt/3600;else discharge-=p*dt/3600;}return {chargeWh:charge,dischargeWh:discharge,throughputWh:charge+discharge,knownSeconds:known,totalSeconds:total};}
const api={EPOCH,sample,energy}; if(typeof module!=='undefined')module.exports=api;else root.GaugeModel=api;
})(globalThis);
