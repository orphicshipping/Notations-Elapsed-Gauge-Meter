/** Witness-integrity regressions run in the ordinary Node gate without a Rust toolchain. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {contentSHA256} from '../src/content-identity.mjs';
import {analyzeSimulatedTrace} from '../src/simulated-interface.mjs';
import {inspectSyntheticTrace} from '../src/offline-fuzz.mjs';
import {NATIVE_MODEL_REVISION} from '../src/native-kernel.mjs';
import {reverseObjectKeys, assertReorderedPayload, SUCCESS_CONFIG, successfulTransitionWitnesses, assertSuccessfulTransitions} from './native-parity-witnesses.mjs';

test('recursive key-order witness preserves all nested members and ordered arrays', () => {
  const {rawText} = successfulTransitionWitnesses()[0], payload = JSON.parse(rawText);
  const reordered = JSON.stringify(reverseObjectKeys(payload));
  assertReorderedPayload(rawText, reordered);
  const changed = JSON.parse(reordered);
  assert.deepEqual(Object.keys(changed), Object.keys(payload).reverse());
  assert.deepEqual(Object.keys(changed.provenance), Object.keys(payload.provenance).reverse());
  assert.deepEqual(Object.keys(changed.commands[3]), Object.keys(payload.commands[3]).reverse());
  assert.deepEqual(changed.commands.map(command => command.op), payload.commands.map(command => command.op));
  assert.deepEqual(changed.commands[2].bytes, payload.commands[2].bytes);
  assert.equal(inspectSyntheticTrace(reordered).classification, 'accepted');
  assertSuccessfulTransitions(successfulTransitionWitnesses()[0], analyzeSimulatedTrace(reordered));
});

test('witness-integrity assertions kill the old replacer, reordered arrays, and no-op mutations', () => {
  const {rawText} = successfulTransitionWitnesses()[0], payload = JSON.parse(rawText);
  const legacy = JSON.stringify(payload, Object.keys(payload).reverse());
  assert.deepEqual(JSON.parse(legacy).provenance, {});
  assert.deepEqual(JSON.parse(legacy).commands, payload.commands.map(() => ({})));
  assert.throws(() => assertReorderedPayload(rawText, legacy), /preserve complete nested JSON/);
  assert.equal(inspectSyntheticTrace(legacy).classification, 'expected-parser-rejection');
  assert.equal(inspectSyntheticTrace(legacy).error.code, 'INVALID_PROTOCOL');
  const reversedCommands = JSON.stringify({...payload, commands: [...payload.commands].reverse()});
  const reversedBytes = structuredClone(payload); reversedBytes.commands[2].bytes.reverse();
  for (const mutant of [reversedCommands, JSON.stringify(reversedBytes)]) {
    assert.throws(() => assertReorderedPayload(rawText, mutant), /preserve complete nested JSON/);
  }
  assert.throws(() => assertReorderedPayload(rawText, rawText), /serialization must change/);
});

test('finite state-aware corpus pins its identity and requires all intended successful transitions', () => {
  const witnesses = successfulTransitionWitnesses();
  assert.deepEqual(witnesses, successfulTransitionWitnesses());
  assert.equal(SUCCESS_CONFIG.modelRevision, NATIVE_MODEL_REVISION);
  assert.equal(witnesses.length, 12);
  assert.equal(new Set(witnesses.map(w => w.rawText)).size, 12);
  assert.equal(contentSHA256(SUCCESS_CONFIG), 'ee8ff2a5e35b2105ed3cd3e33a49df7d9f3102c7ec016da5d51662249a24bd2c');
  assert.equal(contentSHA256(witnesses.map(({seed, rawText}) => ({seed, rawText}))), 'a3bb1b427539f6ec57e53365cf2069982830d838ee07f7e85ee2c95c5852bf1e');
  const totals = {commands: 0, accepted: 0, refused: 0, enqueuedJobs: 0, completedJobs: 0, cancelledJobs: 0, resets: 0};
  for (const witness of witnesses) {
    const report = analyzeSimulatedTrace(witness.rawText);
    assertSuccessfulTransitions(witness, report);
    for (const key of Object.keys(totals)) totals[key] += report.measurements[key];
  }
  assert.deepEqual(totals, {commands: 228, accepted: 228, refused: 0, enqueuedJobs: 72, completedJobs: 48, cancelledJobs: 24, resets: 12});
});

test('successful-transition coverage rejects grammar-valid refusal-degraded witnesses', () => {
  const witness = successfulTransitionWitnesses()[0];
  for (const [mutate, reason] of [
    [commands => {commands[3].sourceId = 'missing';}, 'SOURCE_UNKNOWN'],
    [commands => {commands[3].tick = 0;}, 'TICK_REGRESSION'],
    [commands => {commands[6].jobId = 'second';}, 'COMPLETION_OUT_OF_ORDER']
  ]) {
    const payload = JSON.parse(witness.rawText); mutate(payload.commands);
    const rawText = JSON.stringify(payload), report = analyzeSimulatedTrace(rawText);
    assert.ok(report.events.some(event => event.reasonCode === reason));
    // Keep the original witness: a passing reference/native refusal comparison alone is insufficient.
    assert.throws(() => assertSuccessfulTransitions(witness, report), /must be accepted/);
  }
});

test('successful-transition coverage detects lost cancellation and intermediate snapshot evidence', () => {
  const witness = successfulTransitionWitnesses()[0], report = analyzeSimulatedTrace(witness.rawText);
  const cancellation = structuredClone(report); cancellation.events[13].effects.cancelledJobIds = [];
  assert.throws(() => assertSuccessfulTransitions(witness, cancellation), /effects at command 13/);
  const snapshot = structuredClone(report); snapshot.events[6].afterStateSha256 = report.events[7].afterStateSha256;
  assert.throws(() => assertSuccessfulTransitions(witness, snapshot), /independent state at command 6/);
  const count = structuredClone(report); count.measurements.completedJobs = 0;
  assert.throws(() => assertSuccessfulTransitions(witness, count), /successful transition counts/);
});
