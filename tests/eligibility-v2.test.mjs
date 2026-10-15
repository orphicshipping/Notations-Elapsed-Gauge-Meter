import test from 'node:test';
import assert from 'node:assert/strict';
import {migrate, analyzeV2} from '../src/scientific-v2.mjs';
import {syntheticText} from '../src/demo-fixtures.mjs';
function fixture(){const d=structuredClone(migrate(syntheticText()));d.evidence.frames=[d.evidence.frames[0]];d.uncertainty=[d.uncertainty[0].map(()=>({state:'supplied',standardUncertainty:0,coverageFactor:2,source:'synthetic test'}))];return d;}
function report(edit){const d=fixture();edit(d);return analyzeV2(JSON.stringify(d));}
test('failed provider at 95 refuses before conformance',()=>{
 const r=report(d=>{d.evidence.provider.status='failed';d.evidence.frames[0].readings[0].value=95;});
 assert.equal(r.frames[0].decision,'REFUSED');assert.ok(r.frames[0].readings.every(x=>x.decision===null));assert.equal(r.counts.REFUSED,1);
});
test('invalid 60 has no reading decision and refuses frame',()=>{
 const r=report(d=>{d.evidence.frames[0].readings[0].status='invalid';d.evidence.frames[0].readings[0].value=60;});
 assert.equal(r.frames[0].decision,'REFUSED');assert.equal(r.frames[0].readings[0].decision,null);
});
test('empty frame refuses with required metric reason',()=>{
 const r=report(d=>{d.evidence.frames[0].readings=[];d.uncertainty[0]=[];});
 assert.equal(r.frames[0].decision,'REFUSED');assert.ok(r.frames[0].eligibilityReasons.includes('REQUIRED_METRIC_MISSING'));
});
test('unknown age, unqualified readings, missing provider evidence and sentinel cannot enter conformance',()=>{
 for(const edit of [d=>d.evidence.frames[0].readings[0].sensorTimestamp=null,d=>d.evidence.frames[0].readings[0].qualified=false,d=>d.evidence.provider.evidenceIds=[],d=>d.evidence.frames[0].readings[0].value=-1]){
 const r=report(edit);assert.equal(r.frames[0].decision,'REFUSED');assert.equal(r.frames[0].readings[0].decision,null);assert.equal(r.actionable,false);
 }
});
test('mixed eligible FAIL and ineligible reading refuses frame while retaining eligible conformance',()=>{
 const r=report(d=>{d.evidence.frames[0].readings[0].value=95;d.evidence.frames[0].readings[1].status='invalid';});
 assert.equal(r.frames[0].decision,'REFUSED');assert.equal(r.frames[0].readings[0].decision,'FAIL');assert.equal(r.frames[0].readings[1].decision,null);
});
test('eligible conformance remains three-way and missing required channel refuses',()=>{
 for(const [value,decision] of [[60,'PASS'],[95,'FAIL']]){const r=report(d=>d.evidence.frames[0].readings[0].value=value);assert.equal(r.frames[0].decision,decision);}
 const r=report(d=>{d.evidence.frames[0].readings.pop();d.uncertainty[0].pop();});assert.equal(r.frames[0].decision,'REFUSED');assert.equal(r.frames[0].readings[0].decision,'PASS');
});
