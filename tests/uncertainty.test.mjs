import test from 'node:test';
import assert from 'node:assert/strict';
import {analyze, SCHEMA} from '../src/scientific.mjs';
import {analyzeV2, ingestV2, migrate, decideReading, SCHEMA_V2} from '../src/scientific-v2.mjs';
import {demoEvidence} from '../src/evidence.mjs';
const v1 = () => ({schema: SCHEMA, provenance: {kind: 'synthetic', sourceId: 'test-only', sourceRevision: '1', description: 'Invented fixture'}, evidence: demoEvidence()});
const sup = (u, k = 2, source = 'invented test budget') => ({state: 'supplied', standardUncertainty: u, coverageFactor: k, source});
const v2 = (fill) => {const d = v1(); d.schema = SCHEMA_V2; d.uncertainty = d.evidence.frames.map((f, i) => f.readings.map((r, j) => fill(r, i, j))); return d;};
const L = {rejectAtOrAbove: 80, rejectBelow: 0};
// Seeded deterministic PRNG (mulberry32).
function rng(seed) {return () => {seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296;};}

test('not supplied is INDETERMINATE, never zero', () => {
  assert.equal(decideReading(40, {state: 'not-supplied'}).decision, 'INDETERMINATE');
  assert.equal(decideReading(40, undefined).decision, 'INDETERMINATE');
  assert.equal(decideReading(40, {state: 'not-supplied'}).expandedUncertainty, null);
});
test('boundary cases around the 80 °C reject-at-or-above limit', () => {
  assert.equal(decideReading(77.9, sup(1)).decision, 'PASS');        // hi 79.9
  assert.equal(decideReading(78, sup(1)).decision, 'INDETERMINATE'); // hi == 80 (reject at or above)
  assert.equal(decideReading(82, sup(1)).decision, 'FAIL');          // lo == 80
  assert.equal(decideReading(81.9, sup(1)).decision, 'INDETERMINATE');
  assert.equal(decideReading(80, sup(0)).decision, 'FAIL');
  assert.equal(decideReading(79.99999999999999, sup(0)).decision, 'PASS');
});
test('boundary cases around the 0 °C lower limit', () => {
  assert.equal(decideReading(2, sup(1)).decision, 'PASS');           // lo == 0 inclusive
  assert.equal(decideReading(1, sup(1)).decision, 'INDETERMINATE');
  assert.equal(decideReading(-2.1, sup(1)).decision, 'FAIL');
});
test('schema /2 rejects silent or malformed uncertainty', () => {
  const bad = [s => ({state: 'supplied', standardUncertainty: 1, coverageFactor: 2}), () => ({}), () => ({state: 'not-supplied', standardUncertainty: 0}),
    () => sup(-1), () => sup(NaN), () => sup(1, 0.5), () => sup(1, 2, ' '), () => ({...sup(1), extra: 1})];
  for (const f of bad) assert.throws(() => ingestV2(JSON.stringify(v2(f))), TypeError);
  const d = v2(() => sup(1)); d.uncertainty.pop(); assert.throws(() => ingestV2(JSON.stringify(d)), TypeError);
  const e = v2(() => sup(1)); e.uncertainty[0].pop(); assert.throws(() => ingestV2(JSON.stringify(e)), TypeError);
  assert.throws(() => ingestV2(JSON.stringify(v1())), TypeError);
});
test('migration keeps /1 values intact and marks every reading not supplied', () => {
  const raw1 = JSON.stringify(v1());
  const before = analyze(raw1);
  const m = migrate(raw1);
  assert.deepEqual(m.evidence, JSON.parse(raw1).evidence);
  assert.equal(m.migratedFrom.schema, SCHEMA);
  assert.ok(m.uncertainty.flat().every(s => s.state === 'not-supplied'));
  const r = analyzeV2(JSON.stringify(m));
  assert.equal(r.uncertaintyCompleteness.supplied, 0);
  assert.equal(r.counts.PASS, 0);
  assert.deepEqual(analyze(raw1), before);
  assert.equal(JSON.parse(raw1).evidence.frames[0].readings[0].value, demoEvidence().frames[0].readings[0].value);
});
test('frame decisions on demo evidence with supplied uncertainty', () => {
  const r = analyzeV2(JSON.stringify(v2(() => sup(0.5))));
  assert.equal(r.frames[3].decision, 'INDETERMINATE');  // 80 °C ± 1 straddles the limit; /1 refuses this frame outright
  assert.equal(analyzeV2(JSON.stringify(v2(() => sup(0)))).frames[3].decision, 'FAIL');
  assert.equal(r.frames[2].decision, 'REFUSED');  // recorded gap, no readings
  assert.equal(r.frames[0].decision, 'PASS');
  assert.ok(Object.isFrozen(r) && Object.isFrozen(r.frames[0].readings[0]));
});
test('AT34: failed reading at 95 with a qualified provider refuses before conformance', () => {
  const doc = v2(() => sup(0));
  doc.evidence.frames = [doc.evidence.frames[0]];
  doc.uncertainty = [doc.uncertainty[0]];
  assert.equal(doc.evidence.provider.status, 'qualified');
  const reading = doc.evidence.frames[0].readings[0];
  reading.value = 95;
  // The valid control must FAIL, so refusal cannot come from the provider or another gate.
  const control = analyzeV2(JSON.stringify(doc));
  assert.equal(control.frames[0].decision, 'FAIL');
  assert.equal(control.frames[0].readings[0].decision, 'FAIL');
  reading.status = 'failed';
  const report = analyzeV2(JSON.stringify(doc));
  assert.equal(report.frames[0].decision, 'REFUSED');
  assert.equal(report.frames[0].readings[0].decision, null);
  assert.equal(report.frames[0].readings[0].eligible, false);
  assert.deepEqual(report.frames[0].readings[0].eligibilityReasons, ['READING_NOT_VALID']);
  assert.deepEqual(report.counts, {PASS: 0, FAIL: 0, INDETERMINATE: 0, REFUSED: 1});
});
test('property: decisions are monotone, symmetric-safe and consistent (seeded)', () => {
  const rand = rng(20261014);
  for (let i = 0; i < 5000; i++) {
    const v = -20 + rand() * 120, u = rand() * 5, k = 1 + rand() * 2;
    const d = decideReading(v, sup(u, k)), U = u * k;
    if (d.decision === 'PASS') assert.ok(v + U < 80 && v - U >= 0);
    if (d.decision === 'FAIL') assert.ok(v - U >= 80 || v + U < 0);
    if (d.decision === 'INDETERMINATE') assert.ok(!(v + U < 80 && v - U >= 0) && !(v - U >= 80 || v + U < 0));
    // Growing uncertainty never turns INDETERMINATE into PASS/FAIL.
    if (d.decision === 'INDETERMINATE') assert.equal(decideReading(v, sup(u * 2, k)).decision, 'INDETERMINATE');
    // With zero uncertainty no INDETERMINATE arises and it matches the /1 rule.
    assert.equal(decideReading(v, sup(0, k)).decision, (v >= 80 || v < 0) ? 'FAIL' : 'PASS');
    // A PASS reading stays PASS when uncertainty shrinks.
    if (d.decision === 'PASS') assert.equal(decideReading(v, sup(u / 2, k)).decision, 'PASS');
  }
});
test('property: report is deterministic and order of uncertainty fill only affects its own reading (seeded)', () => {
  const rand = rng(7);
  for (let i = 0; i < 25; i++) {
    const vals = Array.from({length: 40}, () => rand() < 0.2 ? {state: 'not-supplied'} : sup(rand() * 3));
    let n = 0; const doc = v2(() => vals[n++ % vals.length]);
    const a = analyzeV2(JSON.stringify(doc)), b = analyzeV2(JSON.stringify(doc));
    assert.equal(a.reportSha256, b.reportSha256);
    assert.equal(a.uncertaintyCompleteness.supplied + a.uncertaintyCompleteness.notSupplied, doc.evidence.frames.reduce((s, f) => s + f.readings.length, 0));
    assert.equal(a.counts.PASS + a.counts.FAIL + a.counts.INDETERMINATE + a.counts.REFUSED, doc.evidence.frames.length);
  }
});

test('S5: non-finite or non-numeric input is REFUSED with NAN_INPUT, no comparison', () => {
  const s = {state: 'supplied', standardUncertainty: 1, coverageFactor: 2, source: 't'};
  for (const v of [NaN, Infinity, -Infinity, null, undefined, '50', '', {}, 50n]) {
    const d = decideReading(v, s);
    assert.equal(d.decision, 'REFUSED'); assert.equal(d.reasonCode, 'NAN_INPUT'); assert.equal(d.grade, 'invalid');
    assert.equal(d.interval, null); assert.equal(d.expandedUncertainty, null);
  }
  assert.equal(decideReading(NaN, {state: 'not-supplied'}).decision, 'REFUSED');
  assert.equal(decideReading(50, {...s, standardUncertainty: 1e308, coverageFactor: 10}).reasonCode, 'NAN_INPUT');
});

test('S4: declared limit sides at both edges (D6 half-open upper, closed lower)', async () => {
  const {LIMIT_SIDES} = await import('../src/uncertainty-core.mjs');
  assert.equal(LIMIT_SIDES.rejectAtOrAbove, 'reject-at-or-above'); assert.equal(LIMIT_SIDES.rejectBelow, 'reject-below');
  const z = {state: 'supplied', standardUncertainty: 0, coverageFactor: 1, source: 't'};
  const next = (x, d) => { const b = new Float64Array([x]), i = new BigInt64Array(b.buffer); i[0] += BigInt(d); return b[0]; };
  // upper L=80 reject-at-or-above
  assert.equal(decideReading(80, z).decision, 'FAIL');
  assert.equal(decideReading(next(80, -1), z).decision, 'PASS');
  assert.equal(decideReading(next(80, 1), z).decision, 'FAIL');
  // lower 0 reject-below: 0 is in range
  assert.equal(decideReading(0, z).decision, 'PASS');
  assert.equal(decideReading(-0, z).decision, 'PASS');
  assert.equal(decideReading(-Number.MIN_VALUE, z).decision, 'FAIL');
  assert.equal(decideReading(Number.MIN_VALUE, z).decision, 'PASS');
  // with U: v+U = L is INDETERMINATE; v-U = lo is PASS; v+U < lo is FAIL; v+U = lo is INDETERMINATE (hi in range, lo out)
  const u1 = {...z, standardUncertainty: 1};
  assert.equal(decideReading(79, u1).decision, 'INDETERMINATE');
  assert.equal(decideReading(1, u1).decision, 'PASS');
  assert.equal(decideReading(-1.5, u1).decision, 'FAIL');
  assert.equal(decideReading(-1, u1).decision, 'INDETERMINATE');
});

test('S1: k = t_0.975(floor(nu_eff)) exact lookup; WS; override recorded; nu_eff < 1 refused', async () => {
  const {studentT975, welchSatterthwaite} = await import('../src/uncertainty-core.mjs');
  const {readFileSync} = await import('node:fs');
  const near = (a, b, tol = 5e-4) => assert.ok(Math.abs(a - b) < tol, `${a} vs ${b}`);
  near(studentT975(1).k, 12.71, 5e-3); near(studentT975(5).k, 2.571); near(studentT975(10).k, 2.228); near(studentT975('infinite').k, 1.960);
  for (const bad of [0.99, 0, -1, NaN, -Infinity, '5', null]) assert.equal(studentT975(bad), null);
  const {vectors} = JSON.parse(readFileSync(new URL('../spec/vectors/coverage.json', import.meta.url), 'utf8'));
  const base = {state: 'supplied', source: 't', standardUncertainty: 1};
  for (const v of vectors) {
    const d = decideReading(50, {...base, degreesOfFreedom: v.nuEff});
    if (v.refused) { assert.equal(d.decision, 'REFUSED', v.label); assert.equal(d.reasonCode, v.refused, v.label); assert.equal(d.interval, null); continue; }
    assert.equal(d.kSource, 't-nu-eff', v.label); assert.equal(d.coverageFactor, v.k, v.label);
    assert.equal(d.nuEffRaw, v.nuEff, v.label); assert.equal(d.nuEffUsed, v.nuEffUsed, v.label);
  }
  const ws = welchSatterthwaite([{standardUncertainty: 1, degreesOfFreedom: 4}, {standardUncertainty: 1, degreesOfFreedom: 4}]);
  assert.equal(ws.combinedStandardUncertainty, Math.SQRT2); near(ws.nuEff, 8, 1e-12);
  assert.equal(welchSatterthwaite([{standardUncertainty: 1, degreesOfFreedom: 'infinite'}]).nuEff, 'infinite');
  const d1 = decideReading(70, {...base, standardUncertainty: Math.SQRT2, components: [{standardUncertainty: 1, degreesOfFreedom: 4}, {standardUncertainty: 1, degreesOfFreedom: 4}]});
  assert.equal(d1.kSource, 't-nu-eff'); assert.ok([7, 8].includes(d1.nuEffUsed)); assert.equal(d1.decision, 'PASS');
  const d3 = decideReading(70, {...base, coverageFactor: 2, degreesOfFreedom: 10});
  assert.equal(d3.coverageFactor, 2); assert.equal(d3.kSource, 'override'); assert.equal(d3.nuEffRaw, 10); assert.equal(d3.nuEffUsed, 10);
  assert.equal(decideReading(70, {...base}).reasonCode, 'COVERAGE_UNDETERMINED');
  // D6 unchanged with derived k: v+U = L is INDETERMINATE
  assert.equal(decideReading(80 - 1.95996, {...base, degreesOfFreedom: 'infinite'}).decision, (80 - 1.95996) + 1.95996 < 80 ? 'PASS' : 'INDETERMINATE');
});
