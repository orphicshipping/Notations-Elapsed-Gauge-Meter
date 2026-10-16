import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {decideReading} from '../src/scientific-v2.mjs';
import {canonicalJSON} from '../src/canonical-json.mjs';

const load = p => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));
const fromHex = h => { const d = new DataView(new ArrayBuffer(8)); d.setBigUint64(0, BigInt(h)); return d.getFloat64(0); };
const toHex = x => { const d = new DataView(new ArrayBuffer(8)); d.setFloat64(0, x); return '0x' + d.getBigUint64(0).toString(16).padStart(16, '0'); };

test('numeric contract limit bits are the round-to-nearest-even parse of their decimals', () => {
  const c = load('spec/numeric-contract.json');
  for (const lim of c.limits['microgauge.thermal-acceptance.v2']) assert.equal(toHex(Number(lim.decimal)), lim.binary64);
  assert.equal(c.canonicalForm, 'mg-cjson/1');
  // parse ties go to even: 2^53+1 -> 2^53, 2^53+3 -> 2^53+4
  assert.equal(Number('9007199254740993'), 9007199254740992);
  assert.equal(Number('9007199254740995'), 9007199254740996);
});

test('boundary vectors (limit, ±1 ulp, ±0, L±U) give the D6 decision', () => {
  const {vectors, limits} = load('spec/vectors/boundary.json');
  const lim = {unit: '°C', rejectAtOrAbove: fromHex(limits.upper), rejectBelow: fromHex(limits.lower)};
  assert.ok(vectors.length >= 13);
  for (const v of vectors) {
    const st = {state: 'supplied', standardUncertainty: fromHex(v.u), coverageFactor: fromHex(v.k), source: 'vector'};
    assert.equal(decideReading(fromHex(v.value), st, lim).decision, v.expected, v.label);
  }
});

test('mg-cjson/1 vectors reproduce byte-for-byte; non-finite is forbidden', () => {
  const {vectors} = load('spec/vectors/mg-cjson-1.json');
  for (const v of vectors) assert.equal(canonicalJSON(v.input), v.expected);
  for (const x of [NaN, Infinity, -Infinity]) assert.throws(() => canonicalJSON({x}), TypeError);
});
