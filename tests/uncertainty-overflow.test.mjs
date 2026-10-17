import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {syncBuiltinESMExports} from 'node:module';
import {demoEvidence} from '../src/evidence.mjs';
import {parseSourceV2, summarizeSourceV2, decideReading as decideCore} from '../src/uncertainty-core.mjs';
import {analyzeV2, ingestV2, decideReading, SCHEMA_V2} from '../src/scientific-v2.mjs';

const supplied = (u, k) => ({state: 'supplied', standardUncertainty: u, coverageFactor: k, source: 'Invented boundary fixture'});
const source = (value, statement) => {
  const evidence = demoEvidence();
  evidence.frames = [evidence.frames[0]];
  evidence.frames[0].readings[0].value = value;
  return {schema: SCHEMA_V2, provenance: {kind: 'synthetic', sourceId: 'overflow-test', sourceRevision: '1', description: 'Invented binary64 boundaries; no measurements'},
    evidence, uncertainty: [[statement, supplied(0, 1)]]};
};
const PRODUCT = 'Invalid scientific evidence: expanded uncertainty k * u must be finite';
const ENDPOINT = 'Invalid scientific evidence: uncertainty interval endpoints value +/- U must be finite';
const overflowCases = [
  {name: 'product overflow', value: 62, statement: supplied(Number.MAX_VALUE, 2), message: PRODUCT},
  {name: 'product overflow at k = 10', value: 62, statement: supplied(Number.MAX_VALUE, 10), message: PRODUCT},
  {name: 'finite U with upper endpoint overflow', value: Number.MAX_VALUE / 2, statement: supplied(Number.MAX_VALUE / 2, 1.9), message: ENDPOINT}
];

for (const {name, value, statement, message} of overflowCases) {
  test(`/2 ${name}: accepted source, typed analysis refusal before report hashing`, t => {
    const raw = JSON.stringify(source(value, statement));
    const parsed = parseSourceV2(raw), ingested = ingestV2(raw);
    assert.deepEqual(parsed.uncertainty[0][0], statement);
    assert.deepEqual(ingested.uncertainty[0][0], statement);
    assert.equal(ingested.raw, raw);
    assert.ok(Object.isFrozen(parsed) && Object.isFrozen(ingested));
    // Both public decision entry paths and the unhashed summary must refuse;
    // no record carrying Infinity may escape to a caller or the report encoder.
    for (const decide of [decideCore, decideReading]) assert.throws(() => decide(value, statement), {name: 'TypeError', message});
    assert.throws(() => summarizeSourceV2(parsed, ingested.sha256), {name: 'TypeError', message});
    const spy = t.mock.method(crypto, 'createHash');
    syncBuiltinESMExports();
    try {
      assert.throws(() => analyzeV2(raw), {name: 'TypeError', message});
      // Exactly one hash is the source identity. The old failure reached a
      // second createHash call inside contentSHA256 and then canonicalJSON.
      assert.equal(spy.mock.callCount(), 1, 'Report hashing must not begin');
    } finally {spy.mock.restore(); syncBuiltinESMExports();}
  });
}

test('/2 direct decision also refuses a non-finite lower endpoint', () => {
  const value = -Number.MAX_VALUE / 2, statement = supplied(Number.MAX_VALUE / 2, 1.9);
  assert.ok(Number.isFinite(statement.standardUncertainty * statement.coverageFactor));
  assert.equal(value - statement.standardUncertainty * statement.coverageFactor, -Infinity);
  assert.throws(() => decideReading(value, statement), {name: 'TypeError', message: ENDPOINT});
});

test('/2 finite binary64 boundaries and unchanged k range remain reportable', () => {
  for (const [value, u, k] of [[0, Number.MAX_VALUE, 1], [Number.MAX_VALUE / 2, Number.MAX_VALUE / 2, 1],
    [Number.MAX_VALUE, 0, 10], [62, Number.MIN_VALUE, 10], ...[1, 1.9, 2, 2.5, 3, 4, 5, 6, 7, 8, 9, 10].map(k => [40, 1, k])]) {
    const statement = supplied(u, k), decision = decideReading(value, statement);
    assert.equal(decision.expandedUncertainty, k * u);
    assert.deepEqual(decision.interval, [value - k * u, value + k * u]);
    assert.ok(decision.interval.every(Number.isFinite));
    const raw = JSON.stringify(source(value, statement)), report = analyzeV2(raw);
    const reading = report.frames[0].readings[0];
    assert.equal(reading.uncertainty.coverageFactor, k);
    for (const key of ['decision', 'reason', 'expandedUncertainty', 'interval']) assert.deepEqual(reading[key], decision[key]);
    assert.match(report.reportSha256, /^[a-f0-9]{64}$/);
    assert.equal(analyzeV2(raw).reportSha256, report.reportSha256);
  }
  assert.deepEqual(decideReading(-Number.MAX_VALUE / 2, supplied(Number.MAX_VALUE / 2, 1)).interval, [-Number.MAX_VALUE, 0]);
  for (const k of [0.999, 10.001]) assert.throws(() => ingestV2(JSON.stringify(source(40, supplied(1, k)))), TypeError);
});

test('/2 ineligible readings skip overflowing arithmetic and preserve refusal records', () => {
  const gates = [
    d => {d.evidence.provider.status = 'unknown';},
    d => {d.evidence.provider.evidenceIds = [];},
    d => {d.evidence.frames[0].gapReason = 'Invented gap';},
    d => {d.evidence.frames[0].readings[0].status = 'failed';},
    d => {d.evidence.frames[0].readings[0].qualified = false;},
    d => {d.evidence.frames[0].readings[0].sensorTimestamp = null;},
    d => {d.evidence.frames[0].readings[0].value = -Number.MAX_VALUE / 2;}
  ];
  for (const {value, statement} of overflowCases) for (const gate of gates) {
    const doc = source(value, statement); gate(doc);
    const report = analyzeV2(JSON.stringify(doc)), reading = report.frames[0].readings[0];
    assert.equal(report.frames[0].decision, 'REFUSED');
    assert.equal(reading.eligible, false);
    assert.ok(reading.eligibilityReasons.length > 0);
    assert.equal(reading.decision, null);
    assert.equal(reading.reason, 'reading ineligible for conformance');
    assert.equal(reading.expandedUncertainty, null);
    assert.equal(reading.interval, null);
    assert.deepEqual(reading.uncertainty, statement);
    assert.match(report.reportSha256, /^[a-f0-9]{64}$/);
  }
});

test('/2 extreme finite values without supplied uncertainty stay indeterminate', () => {
  const statement = {state: 'not-supplied'};
  const report = analyzeV2(JSON.stringify(source(Number.MAX_VALUE, statement)));
  assert.equal(report.frames[0].decision, 'INDETERMINATE');
  assert.equal(report.frames[0].readings[0].expandedUncertainty, null);
  assert.equal(report.frames[0].readings[0].interval, null);
});
