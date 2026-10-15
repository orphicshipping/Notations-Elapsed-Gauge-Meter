import test from 'node:test';
import assert from 'node:assert/strict';
import {mock} from 'node:test';
import {demoEvidence,validateEvidence,evaluateFrame} from '../src/evidence.mjs';
import {freeze} from '../src/scientific-core.mjs';
test('validated deeply frozen session evaluates frames without repeating schema timestamp checks',()=>{
 const session=freeze(demoEvidence());validateEvidence(session);
 const native=Date.parse.bind(Date);let calls=0;
 const spy=mock.method(Date,'parse',value=>{calls++;return native(value);});
 try{evaluateFrame(session,0);}finally{spy.mock.restore();}
 assert.equal(calls,1+session.frames[0].readings.length);
});
test('mutable legacy callers remain revalidated and frozen path preserves complete evaluations',()=>{
 const mutable=demoEvidence(),immutable=freeze(structuredClone(mutable));validateEvidence(immutable);
 for(let i=0;i<mutable.frames.length;i++)assert.deepEqual(evaluateFrame(immutable,i),evaluateFrame(mutable,i));
 mutable.frames[0].readings[0].unit='W';assert.throws(()=>evaluateFrame(mutable,0),/unit/);
 assert.throws(()=>evaluateFrame(immutable,-1),/index/);
 const shallow=demoEvidence();Object.freeze(shallow);validateEvidence(shallow);shallow.frames[0].readings[0].value=NaN;assert.throws(()=>evaluateFrame(shallow,0),/finite/);
});
test('frozen wrappers with inherited mutable records are not cached',()=>{
 const inherited=demoEvidence(), wrapper=Object.freeze(Object.create(inherited));
 validateEvidence(wrapper);inherited.frames[0].readings[0].unit='W';
 assert.throws(()=>evaluateFrame(wrapper,0),/unit/);
});
test('decoded envelope validation leaves caller-owned data mutable on success and failure',async()=>{
 const {validateSourceDocument,SCHEMA}=await import('../src/scientific-core.mjs');
 for(const invalid of [false,true]){
  const evidence=demoEvidence(),doc={schema:SCHEMA,evidence,provenance:{kind:invalid?'invalid':'synthetic',sourceId:'test',sourceRevision:'1',description:'synthetic test'}};
  if(invalid)assert.throws(()=>validateSourceDocument(doc));else validateSourceDocument(doc);
  assert.equal(Object.isFrozen(evidence),false);assert.equal(Object.isFrozen(evidence.frames[0].readings[0]),false);
  evidence.frames[0].readings[0].value=40;assert.equal(evidence.frames[0].readings[0].value,40);
 }
});
