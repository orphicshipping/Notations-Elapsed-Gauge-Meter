import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {applyProfile, createRun} from '../src/setup-profile.mjs';
import {canonicalJSON} from '../src/canonical-json.mjs';
const draft = () => ({stationLabel:'Offline station', mode:'synthetic', profile:{id:'fictional-gpu',revision:1,label:'Fictional GPU',chipVendor:null,boardManufacturer:null,model:null,dimensionsMm:null,manufactureDate:null,installationDate:null}});

test('unknown metadata stays unknown, immutable, nonpredictive and nonactionable', async () => {
  const applied = await applyProfile(draft()), p = applied.configuration.profile;
  for (const key of ['chipVendor','boardManufacturer','model','dimensionsMm','manufactureDate','installationDate']) assert.equal(p[key],null);
  assert.equal(applied.configuration.mode,'synthetic');
  assert.deepEqual(applied.configuration.model,{id:'synthetic-demo-v1',revision:1,predictive:false});
  assert.equal(applied.configuration.actionable,false);
  assert(Object.isFrozen(applied)); assert(Object.isFrozen(p)); assert(Object.isFrozen(applied.configuration.model));
  assert.throws(() => {p.label='changed';},TypeError);
});
test('content identity is deterministic and independent of run occurrences',async()=>{
  const a=await applyProfile(draft()), b=await applyProfile(draft());
  assert.equal(a.configurationSha256,b.configurationSha256);
  assert.equal(a.configurationSha256,createHash('sha256').update(canonicalJSON(a.configuration)).digest('hex'));
  const first=createRun(a,1), second=createRun(a,2);
  assert.notEqual(first.runId,second.runId); assert.equal(first.configurationSha256,second.configurationSha256);
  assert.equal(second.revision,2); assert.equal(second.configuration,a.configuration); assert.equal(second.actionable,false); assert(Object.isFrozen(second));
  assert.match(first.appliedAt,/^\d{4}-\d\d-\d\dT/);
  const changed=draft();changed.stationLabel='Another annotation';
  assert.notEqual((await applyProfile(changed)).configurationSha256,a.configurationSha256);
});
test('draft snapshot is taken before asynchronous hashing and nested edits cannot alter it',async()=>{
  const value=draft();value.profile.dimensionsMm={length:100,width:50,height:20};
  const pending=applyProfile(value);value.profile.dimensionsMm.length=900;value.profile.label='edited';
  const applied=await pending;
  assert.equal(applied.configuration.profile.dimensionsMm.length,100);assert.equal(applied.configuration.profile.label,'Fictional GPU');
  assert(Object.isFrozen(applied.configuration.profile.dimensionsMm));
});
test('descriptive dates validate real calendars without inferred age or chronology',async()=>{
  for(const date of ['2000-02-29','2024-02-29','0001-01-01','9999-12-31']){
    const d=draft();d.profile.manufactureDate=date;assert.equal((await applyProfile(d)).configuration.profile.manufactureDate,date);
  }
  for(const date of ['1900-02-29','2023-02-29','2024-04-31','0000-01-01','2024-00-01','2024-13-01','2024-01-00','2024-1-01','2024-01-01T00:00:00Z',0,'']){
    const d=draft();d.profile.installationDate=date;await assert.rejects(applyProfile(d),/date|Date/);
  }
  const d=draft();d.profile.manufactureDate='2026-10-15';d.profile.installationDate='2020-01-01';
  const result=await applyProfile(d);assert.equal(result.configuration.profile.installationDate,'2020-01-01');assert.equal('age' in result.configuration.profile,false);
});
test('reject unsupported modes, versions, fields, unbounded strings and malformed dimensions',async()=>{
  const mutations=[d=>d.mode='replay',d=>d.mode='live',d=>d.profile.revision=2,d=>d.profile.id='real-device',d=>d.stationLabel='',d=>d.profile.label=' '.repeat(3),d=>d.profile.model='x'.repeat(121),d=>d.profile.chipVendor=42,d=>d.stationLabel='line\nfeed',d=>d.extra=true,d=>d.profile.serial='not accepted',d=>delete d.profile.model,d=>d.profile.dimensionsMm={length:1,width:2},d=>d.profile.dimensionsMm={length:0,width:2,height:3},d=>d.profile.dimensionsMm={length:-1,width:2,height:3},d=>d.profile.dimensionsMm={length:NaN,width:2,height:3},d=>d.profile.dimensionsMm={length:Infinity,width:2,height:3},d=>d.profile.dimensionsMm={length:'1',width:2,height:3}];
  for(const mutate of mutations){const d=draft();mutate(d);await assert.rejects(applyProfile(d),TypeError);}
});
test('reject lossy JSON, accessors and forged applied profiles before a run',async()=>{
  const d=draft();let accessed=false;Object.defineProperty(d,'stationLabel',{get(){accessed=true;return 'bad';},enumerable:true});
  await assert.rejects(applyProfile(d),/Accessors/);assert.equal(accessed,false);
  const cyclic=draft();cyclic.profile.model=cyclic;await assert.rejects(applyProfile(cyclic),/nesting/);
  const a=await applyProfile(draft());assert.throws(()=>createRun({...a},1),/applied profile/);
  for(const revision of [0,-1,1.5,NaN,Infinity,Number.MAX_SAFE_INTEGER+1,'1'])assert.throws(()=>createRun(a,revision),/revision/);
});
test('missing WebCrypto refuses configuration identity without fallback',async()=>{
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,'crypto');
  try{Object.defineProperty(globalThis,'crypto',{value:undefined,configurable:true});await assert.rejects(applyProfile(draft()),/WebCrypto/);}
  finally{Object.defineProperty(globalThis,'crypto',descriptor);}
});
