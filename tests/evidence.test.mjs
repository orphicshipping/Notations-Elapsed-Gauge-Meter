import test from 'node:test';
import assert from 'node:assert/strict';
import {parseEvidence, evaluateFrame, demoEvidence} from '../src/evidence.mjs';

const serialize = mutate => {const session = demoEvidence(); mutate?.(session); return JSON.stringify(session);};
const evaluate = mutate => {const session = demoEvidence(); mutate?.(session); return evaluateFrame(session, 0);};

test('demo contains unchanged readings, gap, threshold equality and unknown age', () => {
  const session = demoEvidence();
  assert.equal(session.frames.length, 5);
  assert.deepEqual(session.frames[0].readings.map(r => r.value), session.frames[1].readings.map(r => r.value));
  assert.deepEqual(session.frames.map((_, i) => evaluateFrame(session, i).status), ['offline-checks-only', 'offline-checks-only', 'refused', 'refused', 'refused']);
  for (let i = 0; i < 5; i++) {
    const result = evaluateFrame(session, i);
    assert.equal(result.actionable, false);
    assert.equal(result.providerClaimsVerified, false);
    assert.match(result.notice, /unverified/);
  }
});

test('round-trip preserves duplicate frames, readings, unchanged values, identities and gaps', () => {
  const session = demoEvidence();
  session.mode = 'replay';
  session.frames[0].readings.push({...session.frames[0].readings[0]});
  session.frames.push(structuredClone(session.frames[0]));
  assert.deepEqual(parseEvidence(JSON.stringify(session)), session);
  assert.equal(evaluateFrame(session, 0).readings.length, 3);
});

test('each required observation is checked, including unsafe duplicates', () => {
  assert.equal(evaluate(s => s.frames[0].readings.push({...s.frames[0].readings[0], value: 80})).status, 'refused');
  for (const status of ['invalid', 'sentinel', 'failed', 'unknown']) assert.equal(evaluate(s => s.frames[0].readings[0].status = status).status, 'refused');
  for (const value of [-1, -273.15, 80, 100]) assert.equal(evaluate(s => s.frames[0].readings[0].value = value).status, 'refused');
  assert.equal(evaluate(s => s.frames[0].readings[0].value = 79.999).status, 'offline-checks-only');
  assert.equal(evaluate(s => s.frames[0].readings[0].qualified = false).status, 'refused');
  assert.equal(evaluate(s => s.frames[0].readings.shift()).status, 'refused');
});

test('unknown and failed providers or missing provider evidence refuse', () => {
  for (const status of ['unknown', 'failed']) assert.equal(evaluate(s => s.provider.status = status).status, 'refused');
  assert.equal(evaluate(s => s.provider.evidenceIds = []).status, 'refused');
});

test('additional Celsius readings cannot bypass the temperature safety gate', () => {
  for (const value of [80, 90, -1]) {
    assert.equal(evaluate(s => s.frames[0].readings.push({...s.frames[0].readings[0], metric: 'ambient.temperature', value})).status, 'refused');
  }
});

test('additional Celsius readings fail closed on quality, qualification and freshness', () => {
  const additions = [
    ...['invalid', 'sentinel', 'failed', 'unknown'].map(status => ({status})),
    {qualified: false}, {sensorTimestamp: null}, {sensorEvidenceId: null},
    {sensorTimestamp: '2026-01-01T12:00:01.001Z'},
    {sensorTimestamp: '2026-01-01T11:59:58.999Z'},
  ];
  for (const extra of additions) {
    const result = evaluate(s => s.frames[0].readings.push({...s.frames[0].readings[0], metric: 'gpu.hotspot.temperature', ...extra}));
    assert.equal(result.status, 'refused');
    assert.ok(result.reasons.some(reason => reason.startsWith('gpu.hotspot.temperature')));
    assert.equal(result.actionable, false);
  }
  assert.equal(evaluate(s => s.frames[0].readings.push({...s.frames[0].readings[0], metric: 'gpu.hotspot.temperature'})).status, 'offline-checks-only');
});

test('duplicate JSON members are rejected before unsafe observations can disappear', () => {
  const source = serialize();
  for (const [original, replacement] of [
    ['"value":62', '"value":80,"value":62'],
    ['"value":62', '"value":80,"val\\u0075e":62'],
    ['"status":"qualified"', '"status":"failed","status":"qualified"'],
    ['"sensorTimestamp":"2026-01-01T12:00:00.000Z"', '"sensorTimestamp":null,"sensorTimestamp":"2026-01-01T12:00:00.000Z"'],
    ['"sessionId":"synthetic-offline-demo"', '"sessionId":"discarded","sessionId":"synthetic-offline-demo"'],
  ]) {
    assert.ok(source.includes(original));
    assert.throws(() => parseEvidence(source.replace(original, replacement)), /duplicate object member/);
  }
  // Repeated member names across distinct objects and punctuation inside strings
  // are legal and must remain untouched.
  const session = demoEvidence();
  session.sessionId = 'Quoted "value":80, braces { } [ ] and slash \\';
  session.frames.push(structuredClone(session.frames[0]));
  assert.deepEqual(parseEvidence(JSON.stringify(session)), session);
});

test('freshness requires timestamp and evidence; exact 2000 ms passes and future/stale fails', () => {
  const withTime = timestamp => evaluate(s => s.frames[0].readings[0].sensorTimestamp = timestamp);
  assert.equal(withTime('2026-01-01T11:59:59.000Z').status, 'offline-checks-only');
  assert.equal(withTime('2026-01-01T11:59:58.999Z').status, 'refused');
  assert.equal(withTime('2026-01-01T12:00:01.001Z').status, 'refused');
  assert.equal(withTime(null).status, 'refused');
  assert.equal(evaluate(s => s.frames[0].readings[0].sensorEvidenceId = null).status, 'refused');
  assert.equal(evaluate(s => {s.frames[0].readings[0].value = 63; s.frames[0].readings[0].sensorTimestamp = null;}).status, 'refused');
});

test('strict parser rejects malformed schemas, nonfinite numbers and unexpected data', () => {
  const mutations = [
    s => s.schema = 'other', s => s.mode = 'live', s => s.sessionId = '',
    s => s.provider.status = 'trusted', s => s.provider.evidenceIds = [''],
    s => s.requiredMetrics = ['gpu.temperature'], s => s.requiredMetrics = ['gpu.temperature', 'gpu.temperature'],
    s => s.frames = [], s => s.extra = 'unsupported',
    s => s.frames[0].bracket.start = '2026-02-30T12:00:00Z',
    s => s.frames[0].bracket.start = '2026-01-02T12:00:00Z',
    s => s.frames[0].bracket.end = '2026-01-01T12:00:01+00:00',
    s => s.frames[0].readings[0].value = null, s => s.frames[0].readings[0].value = '62',
    s => s.frames[0].readings[0].qualified = 'true', s => s.frames[0].readings[0].unit = 'C',
    s => delete s.frames[0].readings[0].sensorTimestamp,
    s => delete s.frames[0].readings[0].sensorEvidenceId,
    s => s.frames[0].readings[0].sensorTimestamp = '2026-01-01T25:00:00Z',
    s => s.frames[0].readings[0].sensorEvidenceId = '',
  ];
  for (const mutate of mutations) assert.throws(() => parseEvidence(serialize(mutate)), /Invalid evidence/);
  assert.throws(() => parseEvidence('{'), /malformed JSON/);
  assert.throws(() => parseEvidence(null), /JSON text/);
  assert.throws(() => parseEvidence(serialize().replace('"value":62', '"value":1e999')), /finite/);
  assert.throws(() => evaluate(s => s.frames[0].readings[0].value = NaN), /finite/);
});

test('input bytes, arrays and strings have enforced limits', () => {
  assert.throws(() => parseEvidence(' '.repeat(1024 * 1024 + 1)), /1 MiB/);
  assert.throws(() => parseEvidence('é'.repeat(600000)), /1 MiB/);
  for (const mutate of [
    s => s.sessionId = 'x'.repeat(257),
    s => s.frames[0].gapReason = 'x'.repeat(1025),
    s => s.frames = Array(2001).fill(s.frames[0]),
    s => s.frames[0].readings = Array(33).fill(s.frames[0].readings[0]),
    s => s.provider.evidenceIds = Array(33).fill('id'),
  ]) assert.throws(() => parseEvidence(serialize(mutate)), /Invalid evidence/);
});

test('evaluation is pure, cannot use a bad index, and demo calls return independent objects', () => {
  const session = demoEvidence();
  const before = structuredClone(session);
  evaluateFrame(session, 0);
  assert.deepEqual(session, before);
  for (const index of [-1, 5, 0.5, NaN, '0']) assert.throws(() => evaluateFrame(session, index), /index/);
  session.frames[0].readings[0].value = 100;
  assert.equal(demoEvidence().frames[0].readings[0].value, 62);
});
