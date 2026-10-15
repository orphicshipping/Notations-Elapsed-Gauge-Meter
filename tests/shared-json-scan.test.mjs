import test from 'node:test';
import assert from 'node:assert/strict';
import {mock} from 'node:test';
import * as evidence from '../src/evidence.mjs';
import * as core from '../src/scientific-core.mjs';
import {syntheticText} from '../src/demo-fixtures.mjs';

test('scientific and legacy document decoding share the exact guarded entry point',()=>{
 assert.equal(typeof evidence.parseDocument,'function');assert.equal(core.parseDocument,evidence.parseDocument);
 const text=JSON.stringify(evidence.demoEvidence());assert.deepEqual(evidence.parseEvidence(text),evidence.parseDocument(text));
 for(const raw of ['{"x":1,"x":2}','{"x":1,"\\u0078":2}','['.repeat(17)+'0'+']'.repeat(17)]) assert.throws(()=>evidence.parseDocument(raw));
 assert.throws(()=>evidence.parseEvidence(text.replace('"schema":','"schema":"discarded","schema":')),/duplicate/);
});
test('one guarded document parse per v1 load without nested serialization',()=>{
 const raw=syntheticText('mixed'), nested=JSON.stringify(JSON.parse(raw).evidence);
 const native=JSON.parse.bind(JSON);let documentParses=0,keyParses=0;
 const spy=mock.method(JSON,'parse',(text,...args)=>{if(text===raw||text===nested)documentParses++;else if(text.startsWith('"'))keyParses++;return native(text,...args);});
 try{core.parseSource(raw);}finally{spy.mock.restore();}
 // Document parsing excludes JSON string-literal decoding of member names.
 const countKeys=value=>value&&typeof value==='object'?Object.entries(value).reduce((n,[k,v])=>n+(Array.isArray(value)?0:1)+countKeys(v),0):0;
 assert.equal(documentParses,1);assert.equal(keyParses,countKeys(native(raw)));
});
test('one guarded document parse per v2 load without nested serialization',async()=>{
 const {migrate,analyzeV2}=await import('../src/scientific-v2.mjs');
 const raw=JSON.stringify(migrate(syntheticText('mixed'))), native=JSON.parse.bind(JSON);
 const docs=[],keys=[];const spy=mock.method(JSON,'parse',(text,...args)=>{(text.startsWith('"')?keys:docs).push(text);return native(text,...args);});
 try{analyzeV2(raw);}finally{spy.mock.restore();}
 assert.equal(docs.length,1);assert.equal(docs[0],raw);
 const countKeys=value=>value&&typeof value==='object'?Object.entries(value).reduce((n,[k,v])=>n+(Array.isArray(value)?0:1)+countKeys(v),0):0;
 assert.equal(keys.length,docs.reduce((n,text)=>n+countKeys(native(text)),0));
});
test('decoded validation retains schema checks without minting a trusted source',()=>{
 const doc=JSON.parse(syntheticText('mixed'));
 assert.throws(()=>core.summarizeSource(core.validateSourceDocument(doc),'a'.repeat(64),'b'.repeat(64)),/validated/);
 for(const edit of [d=>d.evidence.frames[0].readings[0].value=NaN,d=>d.evidence.frames[0].readings[0].unit='W',d=>d.provenance.kind='invented',d=>d.evidence.provider.status='invented']){
 const invalid=structuredClone(doc);edit(invalid);assert.throws(()=>core.validateSourceDocument(invalid));
 }
});
