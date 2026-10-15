/** Bounded synthetic measurements only; not a browser-frame or hardware benchmark. */
import {performance} from 'node:perf_hooks';
import {analyze, ingest, analyzeSource} from '../src/scientific.mjs';
import * as browser from '../src/browser.mjs';
import assert from 'node:assert/strict';

const LIMIT = 1024 * 1024, repeats = 20, warmups = 3;
function envelope(frames, readings = 2, unique = false) {
  const base = structuredClone(browser.syntheticEnvelope('passing'));
  const frame = base.evidence.frames[0];
  base.provenance.description = 'Invented bounded performance fixture; no observations.';
  base.evidence.frames = Array.from({length:frames}, (_, i) => ({...frame, id:`f${i}`,
    readings:Array.from({length:readings}, (_, j) => ({...frame.readings[j%2], resourceId:unique?`r${i}-${j}`:frame.readings[j%2].resourceId}))}));
  return JSON.stringify(base);
}
function largest(unique) {
  let low=1, high=2000;
  while(low<high){const mid=Math.ceil((low+high)/2);if(Buffer.byteLength(envelope(mid,2,unique))<=LIMIT)low=mid;else high=mid-1;}
  return envelope(low,2,unique);
}
const dense=largest(false), diverse=largest(true);
const cases=[['dense',dense],['many-series',diverse],['exact-byte-limit',dense+' '.repeat(LIMIT-Buffer.byteLength(dense))]];
const output={schema:'microgauge-local-benchmark/1',node:process.version,platform:process.platform,arch:process.arch,
  warmups,repeats,measurement:'process wall time using performance.now; sequential operations; no GC control',
  limitations:['Node-hosted WebCrypto, not a browser DOM/frame measurement.','Synthetic inputs only; no station workload or physical energy.','Timing is descriptive, not an acceptance threshold.','Former dual-path comparison uses the current adapters twice, not a separately built historical binary.'],cases:[]};
for(const [name,raw] of cases){
  const expected=analyze(raw), record=ingest(raw);
  assert.deepEqual(analyzeSource(record),expected);
  assert.deepEqual(await browser.analyzeSource(await browser.ingestText(raw)),expected);
  const paths={
    nodeSingle:()=>analyzeSource(ingest(raw)),
    nodeDual:()=>{ingest(raw);return analyze(raw);},
    webCryptoSingle:async()=>browser.analyzeSource(await browser.ingestText(raw)),
    webCryptoDual:async()=>{const [,report]=await Promise.all([browser.ingestText(raw),browser.analyzeText(raw)]);return report;}
  };
  const result={name,inputBytes:Buffer.byteLength(raw),frames:expected.frameCount,
    readings:expected.series.reduce((n,s)=>n+s.count,0),series:expected.series.length,
    reportBytes:Buffer.byteLength(JSON.stringify(expected)),inputSha256:expected.inputSha256,reportSha256:expected.reportSha256,paths:{}};
  for(const [path,run] of Object.entries(paths)){
    for(let i=0;i<warmups;i++)await run();
    const elapsed=[];
    for(let i=0;i<repeats;i++){const start=performance.now();const report=await run();elapsed.push(performance.now()-start);assert.equal(report.reportSha256,expected.reportSha256);}
    elapsed.sort((a,b)=>a-b);
    result.paths[path]={p50Ms:elapsed[Math.ceil(repeats*.5)-1],p95Ms:elapsed[Math.ceil(repeats*.95)-1],maxMs:elapsed.at(-1)};
  }
  output.cases.push(result);
}
const oversized=envelope(700,30);
assert.throws(()=>ingest(oversized),/1 MiB/);
output.outOfBounds={name:'21000-readings',frames:700,readings:21000,inputBytes:Buffer.byteLength(oversized),result:'refused by existing 1 MiB limit; not benchmarked as accepted input'};
process.stdout.write(JSON.stringify(output,null,2)+'\n');
