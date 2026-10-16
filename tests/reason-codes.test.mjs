import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {decideReading} from '../src/scientific-v2.mjs';

const spec = JSON.parse(readFileSync(new URL('../spec/reason-codes.json', import.meta.url), 'utf8'));
const CODES = new Set(spec.codes.map(c => c.code));
// Append-only: every code ever published must still be present (extend this list, never shorten it).
const PUBLISHED_V1 = ['PROVIDER_NOT_QUALIFIED', 'PROVIDER_EVIDENCE_MISSING', 'RECORDED_GAP', 'REQUIRED_METRIC_MISSING', 'READING_NOT_VALID', 'READING_NOT_QUALIFIED', 'SENSOR_AGE_NOT_ELIGIBLE', 'NEGATIVE_OR_SENTINEL', 'NAN_INPUT', 'READING_INELIGIBLE', 'UNCERTAINTY_NOT_SUPPLIED', 'INTERVAL_INSIDE_LIMITS', 'INTERVAL_OUTSIDE_LIMITS', 'INTERVAL_STRADDLES_LIMIT', 'OK', 'OPEN_TC', 'SUSPECT_REVERSED', 'OUT_OF_RANGE_LOW', 'OUT_OF_RANGE_HIGH', 'CJ_FAULT', 'STALE', 'CLOCK_UNSYNCED', 'COVERAGE_UNDETERMINED', 'NU_EFF_INVALID'];
const NOT_CODES = new Set(['PASS', 'FAIL', 'INDETERMINATE', 'REFUSED']);

test('reason-codes.json is a well-formed append-only enum', () => {
  assert.equal(CODES.size, spec.codes.length, 'no duplicate codes');
  for (const c of spec.codes) { assert.match(c.code, /^[A-Z][A-Z0-9_]*$/); assert.ok(['active', 'reserved', 'deprecated'].includes(c.status)); assert.ok(Number.isInteger(c.since)); }
  for (const c of PUBLISHED_V1) assert.ok(CODES.has(c), `published code ${c} must never be removed`);
  assert.deepEqual(spec.codes.slice(0, PUBLISHED_V1.length).map(c => c.code), PUBLISHED_V1, 'existing order is frozen; append only');
});

test('every UPPER_SNAKE string literal in src/ is a decision name or a registered code', () => {
  for (const f of readdirSync(new URL('../src/', import.meta.url)).filter(f => f.endsWith('.mjs'))) {
    const text = readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
    for (const [, lit] of text.matchAll(/'([A-Z][A-Z0-9]*_[A-Z0-9_]+|OK)'/g)) assert.ok(CODES.has(lit) || NOT_CODES.has(lit), `${f}: ${lit} not in spec/reason-codes.json`);
  }
});

test('decideReading always emits a registered reasonCode', () => {
  const s = u => ({state: 'supplied', standardUncertainty: u, coverageFactor: 2, source: 't'});
  for (const [v, st] of [[50, s(1)], [79, s(1)], [90, s(1)], [50, {state: 'not-supplied'}], [NaN, s(1)]]) assert.ok(CODES.has(decideReading(v, st).reasonCode));
});
