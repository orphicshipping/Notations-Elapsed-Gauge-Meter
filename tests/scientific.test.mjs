import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {ingest, analyze, SCHEMA} from '../src/scientific.mjs';
import {demoEvidence} from '../src/evidence.mjs';
const envelope = () => ({schema: SCHEMA, provenance: {kind: 'synthetic', sourceId: 'test-only', sourceRevision: '1', description: 'Deterministic test fixture; never measured'}, evidence: demoEvidence()});
const raw = mutate => {const doc = envelope(); mutate?.(doc); return JSON.stringify(doc);};

test('ingestion preserves exact source text, content hash and all records immutably', () => {
  const input = raw(d => {d.evidence.frames.push(structuredClone(d.evidence.frames[0])); d.evidence.frames[0].readings.push({...d.evidence.frames[0].readings[0]});});
  const record = ingest(' \n' + input);
  assert.equal(record.raw, ' \n' + input);
  assert.equal(record.sha256, createHash('sha256').update(record.raw).digest('hex'));
  assert.deepEqual(record.evidence, JSON.parse(input).evidence);
  assert.throws(() => {record.evidence.frames[0].readings[0].value = 0;}, TypeError);
});

test('analysis reports subset statistics without omitting blocked frames or energy caveats', () => {
  const result = analyze(raw());
  assert.equal(result.status, 'refused');
  assert.equal(result.frameCount, 5);
  assert.equal(result.refusedFrameCount, 3);
  assert.equal(result.frames[4].readings[0].ageMs, null);
  assert.equal(result.frames[4].readings[0].freshness, 'unknown');
  assert.equal(result.frames[2].reasons[0].includes('gap'), true);
  assert.deepEqual(result.series.map(s => [s.count, s.includedCount, s.mean]), [[4, 2, 62], [4, 2, 54]]);
  assert.equal(result.physicalEnergy, null);
  assert.equal(result.actionable, false);
  assert.equal(result.provenanceVerified, false);
  assert.equal(result.providerClaimsVerified, false);
});

test('kinds remain distinct and asserted; replay retains explicit original classification', () => {
  for (const kind of ['synthetic', 'reference', 'observed', 'replay']) {
    const result = analyze(raw(d => {d.evidence.mode = 'replay'; d.provenance.kind = kind; if (kind === 'replay') d.provenance.originKind = 'synthetic';}));
    assert.equal(result.provenance.kind, kind);
    assert.equal(result.provenanceVerified, false);
    assert.equal(result.actionable, false);
    if (kind === 'replay') assert.equal(result.provenance.originKind, 'synthetic');
  }
  for (const kind of ['reference', 'observed', 'replay']) assert.throws(() => ingest(raw(d => {d.provenance.kind = kind; if (kind === 'replay') d.provenance.originKind = 'synthetic';})), /demo evidence must remain synthetic/);
  assert.throws(() => ingest(raw(d => {d.evidence.mode = 'replay'; d.provenance.kind = 'replay';})), /originKind/);
  assert.throws(() => ingest(raw(d => {d.provenance.originKind = 'observed';})), /only valid for replay/);
});

test('every unsafe frame fails closed and contributes no qualified statistics', () => {
  for (const mutate of [
    d => {d.evidence.provider.status = 'unknown';},
    d => {d.evidence.provider.status = 'failed';},
    d => {d.evidence.provider.evidenceIds = [];},
    d => {d.evidence.frames[0].readings[0].value = 80;},
    d => {d.evidence.frames[0].readings[0].value = -1;},
    d => {d.evidence.frames[0].readings[0].qualified = false;},
    d => {d.evidence.frames[0].readings[0].status = 'sentinel';},
    d => {d.evidence.frames[0].readings[0].sensorTimestamp = null;},
    d => {d.evidence.frames[0].readings[0].sensorEvidenceId = null;},
    d => {d.evidence.frames[0].readings.pop();}
  ]) {
    const result = analyze(raw(d => {d.evidence.frames = [d.evidence.frames[0]]; mutate(d);}));
    assert.equal(result.status, 'refused');
    for (const series of result.series) {assert.equal(series.includedCount, 0); assert.equal(series.mean, null);}
  }
});

test('unchanged readings, duplicate identities and order retained; resources never pooled', () => {
  const result = analyze(raw(d => {d.evidence.frames = [d.evidence.frames[1], d.evidence.frames[0], d.evidence.frames[0]]; d.evidence.frames[0].readings[0].resourceId = 'other-gpu';}));
  assert.deepEqual(result.frames.map(f => f.frameId), ['demo-frame-2', 'demo-frame-0', 'demo-frame-0']);
  assert.equal(result.series.length, 3);
  assert.equal(result.series.find(s => s.resourceId === 'demo-gpu-0').count, 2);
  assert.equal(result.frames.every(f => f.actionable === false), true);
});

test('value changes and later poll brackets never confer freshness', () => {
  const result = analyze(raw(d => {d.evidence.frames = [d.evidence.frames[0], d.evidence.frames[1]]; d.evidence.frames[1].readings[0].value = 63; d.evidence.frames[1].readings[0].sensorTimestamp = d.evidence.frames[0].readings[0].sensorTimestamp;}));
  assert.equal(result.frames[1].readings[0].ageMs, 3000);
  assert.equal(result.frames[1].status, 'refused');
});

test('strict envelope rejects duplicates, nonfinite, unknown fields, limits and malformed input', () => {
  for (const value of ['', 'null', '[]', '{', raw().replace('"value":62', '"value":1e999'), raw().replace('"kind":"synthetic"', '"kind":"observed","k\\u0069nd":"synthetic"'), raw().replace('"value":62', '"value":80,"value":62'), '['.repeat(17) + ']'.repeat(17), ' '.repeat(1024 * 1024 + 1)]) assert.throws(() => ingest(value));
  for (const mutate of [d => {d.schema = 'other';}, d => {d.extra = 1;}, d => {d.provenance.verified = true;}, d => {d.provenance.sourceId = '';}, d => {d.provenance.kind = 'trusted';}, d => {delete d.evidence;}, d => {delete d.provenance;}]) assert.throws(() => ingest(raw(mutate)));
});

test('CLI writes JSON for valid input, refuses invalid UTF-8, oversized and malformed files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'microgauge-test-'));
  try {
    const path = join(dir, 'evidence.json');
    const cli = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));
    for (const [content, status] of [[raw(), 0], ['{', 1], [Buffer.from([0xff]), 1], [Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(raw())]), 1], [' '.repeat(1024 * 1024 + 1), 1]]) {
      writeFileSync(path, content);
      const result = spawnSync(process.execPath, [cli, path], {encoding: 'utf8', timeout: 10000});
      assert.equal(result.status, status);
      if (status === 0) assert.equal(JSON.parse(result.stdout).actionable, false);
      else {assert.equal(result.stdout, ''); assert.match(result.stderr, /refused input/);}
    }
    assert.equal(spawnSync(process.execPath, [cli], {encoding: 'utf8'}).status, 1);
    assert.equal(spawnSync(process.execPath, [cli, dir], {encoding: 'utf8'}).status, 1);
  } finally {rmSync(dir, {recursive: true});}
});

test('maximum frame count preserves every gap and index', () => {
  const result = analyze(raw(d => {const first = d.evidence.frames[0]; d.evidence.frames = Array.from({length: 2000}, (_, i) => ({id: `gap-${i}`, bracket: first.bracket, readings: [], gapReason: 'test gap'}));}));
  assert.equal(result.frames.length, 2000);
  assert.equal(result.frames[1999].index, 1999);
  assert.equal(result.refusedFrameCount, 2000);
  assert.deepEqual(result.series, []);
});


test('parsed signed zero remains unchanged in the ingested record', () => {
  const input = raw().replace('"value":62', '"value":-0');
  assert.equal(Object.is(ingest(input).evidence.frames[0].readings[0].value, -0), true);
});

test('varied-value statistics use exactly the passing samples within each resource', () => {
  const result = analyze(raw(d => {
    d.evidence.frames = [d.evidence.frames[0], d.evidence.frames[1]];
    d.evidence.frames[0].readings[0].value = 10;
    d.evidence.frames[1].readings[0].value = 30;
  }));
  const gpu = result.series.find(s => s.metric === 'gpu.temperature');
  assert.deepEqual([gpu.minimum, gpu.maximum, gpu.mean, gpu.includedCount], [10, 30, 20, 2]);
});
