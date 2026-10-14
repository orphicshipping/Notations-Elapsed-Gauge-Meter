import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {canonicalJSON, contentSHA256} from '../src/content-identity.mjs';
import {PROCEDURE} from '../src/procedure.mjs';
import {analyze, ingest, SCHEMA} from '../src/scientific.mjs';
import {demoEvidence, evaluateFrame} from '../src/evidence.mjs';
const input = () => JSON.stringify({schema: SCHEMA, provenance: {kind: 'synthetic', sourceId: 'procedure-tests', sourceRevision: '1', description: 'Synthetic regression fixture'}, evidence: demoEvidence()});
const sha = text => createHash('sha256').update(text, 'utf8').digest('hex');
// Separate simple reference encoder for ordinary parsed JSON in report assertions.
const sorted = value => Array.isArray(value) ? value.map(sorted) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(k => [k, sorted(value[k])])) : value;

test('v1 canonical encoding has explicit key, array, Unicode and numeric behavior', () => {
  assert.equal(canonicalJSON({z: -0, a: [1, '°C', null, false]}), '{"a":[1,"°C",null,false],"z":0}');
  assert.equal(contentSHA256({b: 2, a: 1}), sha('{"a":1,"b":2}'));
  assert.equal(contentSHA256({a: 1, b: 2}), contentSHA256({b: 2, a: 1}));
  assert.notEqual(contentSHA256([1, 2]), contentSHA256([2, 1]));
  assert.notEqual(contentSHA256('é'), contentSHA256('e\u0301'));
  assert.equal(canonicalJSON({'10': 'ten', '2': 'two'}), '{"10":"ten","2":"two"}');
});

test('canonical encoder rejects values that ordinary JSON serialization would lose', () => {
  const sparse = Array(1), extra = [1]; extra.x = 2;
  const cycle = {}; cycle.self = cycle;
  const getter = Object.defineProperty({}, 'x', {enumerable: true, get() {throw new Error('must not execute');}});
  for (const value of [NaN, Infinity, -Infinity, undefined, 1n, () => 1, new Date(), new Map(), sparse, extra, cycle, getter, {a: undefined}, {[Symbol('a')]: 1}, Object.defineProperty({}, 'hidden', {value: 1})]) assert.throws(() => canonicalJSON(value), TypeError);
});

test('procedure v1 is immutable and has a pinned content identity', () => {
  assert.equal(PROCEDURE.id, 'microgauge.temperature-summary.v1');
  assert.equal(contentSHA256(PROCEDURE), '83f8adb7e96b9b820cc0d33f9902af517a4c56bc54a05e3367682d265ac69cc9');
  assert.throws(() => {PROCEDURE.temperature.rejectAtOrAbove = 81;}, TypeError);
  assert.throws(() => PROCEDURE.requiredMetrics.push('other'), TypeError);
});

test('semantic procedure edits change its digest without changing original source identity', () => {
  const raw = input(), before = ingest(raw).sha256;
  for (const edit of [p => {p.temperature.rejectAtOrAbove = 81;}, p => {p.suppliedSensorAge.maximumMs = 2001;}, p => {p.weighting = 'deduplicate';}, p => {p.arithmetic = 'other arithmetic';}, p => {p.selection = 'per-reading';}]) {
    const changed = structuredClone(PROCEDURE); edit(changed);
    assert.notEqual(contentSHA256(changed), contentSHA256(PROCEDURE));
    assert.equal(ingest(raw).sha256, before);
  }
});

test('reports bind input, procedure and result independently and deterministically', () => {
  const raw = input(), first = analyze(raw), second = analyze(raw);
  assert.deepEqual(first, second);
  assert.equal(first.inputSha256, sha(raw));
  assert.equal(first.procedure.sha256, sha(JSON.stringify(sorted(first.procedure.definition))));
  const {reportSha256, ...payload} = first;
  assert.equal(reportSha256, sha(JSON.stringify(sorted(payload))));
  const whitespace = analyze(' \n' + raw);
  assert.notEqual(first.inputSha256, whitespace.inputSha256);
  assert.equal(first.procedure.sha256, whitespace.procedure.sha256);
  assert.notEqual(first.reportSha256, whitespace.reportSha256);
  assert.deepEqual(first.series, whitespace.series);
  const tampered = structuredClone(payload); tampered.series[0].mean = 0;
  assert.notEqual(reportSha256, contentSHA256(tampered));
  // Anyone can recalculate a digest. It never promotes provenance or action authority.
  assert.equal(tampered.provenanceVerified, false);
  assert.equal(tampered.actionable, false);
  assert.equal(tampered.physicalEnergy, null);
});

test('declared procedure matches existing thermal and supplied-age boundaries', () => {
  const session = demoEvidence();
  session.frames = [session.frames[0]];
  const reading = session.frames[0].readings[0];
  reading.value = PROCEDURE.temperature.rejectAtOrAbove;
  assert.equal(evaluateFrame(session, 0).status, 'refused');
  reading.value = 79.999;
  reading.sensorTimestamp = '2026-01-01T11:59:59.000Z';
  assert.equal(evaluateFrame(session, 0).readings[0].ageMs, PROCEDURE.suppliedSensorAge.maximumMs);
  assert.equal(evaluateFrame(session, 0).status, 'offline-checks-only');
  reading.sensorTimestamp = '2026-01-01T11:59:58.999Z';
  assert.equal(evaluateFrame(session, 0).status, 'refused');
  reading.sensorTimestamp = null;
  const unknown = evaluateFrame(session, 0);
  assert.equal(unknown.readings[0].ageMs, null);
  assert.equal(unknown.readings[0].freshness, 'unknown');
  assert.equal(unknown.status, 'refused');
  assert.equal(unknown.actionable, false);
  assert.match(PROCEDURE.suppliedSensorAge.meaning, /Unverified supplied-metadata/);
});
