import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {
  generateSyntheticTrace, inspectSyntheticTrace, runOfflineFuzz, minimizeSyntheticTrace,
  FUZZ_LIMITS, FUZZ_VERSION
} from '../src/offline-fuzz.mjs';
import {contentSHA256} from '../src/content-identity.mjs';
import {analyzeSimulatedTrace} from '../src/simulated-interface.mjs';

const hash = text => createHash('sha256').update(text, 'utf8').digest('hex');

test('seeded generation is reproducible, bounded, synthetic and never changes caller options', () => {
  const options = Object.freeze({seed: 42, steps: 24, scenario: 'valid'});
  const raw = generateSyntheticTrace(options);
  assert.equal(generateSyntheticTrace(options), raw);
  assert.equal(hash(raw), '9bd0b603548f08f6a65e16bb3df77c75c394f669a825904264a2f7dec550e47b');
  assert.notEqual(generateSyntheticTrace({...options, seed: 43}), raw);
  const document = JSON.parse(raw);
  assert.equal(document.commands.length, 24);
  assert.equal(document.provenance.kind, 'synthetic');
  assert.equal(document.traceId, 'seed42-valid-n24');
  const report = analyzeSimulatedTrace(raw);
  assert.equal(report.status, 'simulated');
  assert.equal(report.nativeTiming, false);
  assert.equal(report.measurements.completedJobs, 4);
  for (const options of [{seed: -1}, {seed: 2 ** 32}, {seed: -0}, {steps: 0}, {steps: 129}, {scenario: 'hardware'}, {unknown: 1}]) {
    assert.throws(() => generateSyntheticTrace(options));
  }
});

test('parser rejection, model refusal and ordinary acceptance remain distinct outcomes', () => {
  const good = inspectSyntheticTrace(generateSyntheticTrace({seed: 0, steps: 8, scenario: 'valid'}));
  assert.equal(good.classification, 'accepted');
  assert.equal(good.invariants.passed, true);
  const refusal = inspectSyntheticTrace(generateSyntheticTrace({seed: 0, steps: 8, scenario: 'refusal'}));
  assert.equal(refusal.classification, 'expected-model-refusal');
  assert.ok(refusal.signatures.includes('refusal:JOB_UNKNOWN'));
  const invalid = inspectSyntheticTrace('{');
  assert.equal(invalid.classification, 'expected-parser-rejection');
  assert.match(invalid.signatures[0], /^parser:INVALID_JSON:/);
});

test('fixed-seed fuzz preserves exact witnesses and complete configuration with no invented bugs', () => {
  const options = {seed: 123, cases: 20, steps: 24};
  const a = runOfflineFuzz(options);
  assert.deepEqual(runOfflineFuzz(options), a);
  assert.equal(a.configuration.version, FUZZ_VERSION);
  assert.deepEqual(a.configuration.limits, FUZZ_LIMITS);
  assert.equal(a.cases.length, 20);
  assert.equal(a.summary.unexpectedFailures, 0);
  assert.ok(a.summary.accepted > 0);
  assert.ok(a.summary.expectedModelRefusals > 0);
  assert.ok(a.summary.expectedParserRejections > 0);
  assert.match(a.model.contractSha256, /^[a-f0-9]{64}$/);
  for (const entry of a.cases) {
    assert.equal(hash(entry.rawText), entry.rawTextSha256);
    assert.deepEqual(inspectSyntheticTrace(entry.rawText), entry.result);
    assert.equal(entry.generation.seed, entry.caseSeed);
  }
  assert.equal(a.actionable, false);
  assert.equal(a.hardwareAccess, false);
  assert.throws(() => runOfflineFuzz({cases: 128, steps: 128}), /total|product/i);
  assert.throws(() => runOfflineFuzz({cases: 129}), /cases/);
  assert.throws(() => runOfflineFuzz({cases: 1, command: 'anything'}), /unsupported/);
});

test('unexpected errors and invariant violations remain failures (test-only fault injection)', () => {
  const raw = generateSyntheticTrace({steps: 6, scenario: 'valid'});
  const unexpected = inspectSyntheticTrace(raw, {analyze() {throw new Error('test-only injected failure');}});
  assert.equal(unexpected.classification, 'unexpected-code-failure');
  assert.deepEqual(unexpected.signatures, ['unexpected:analyze:Error:test-only injected failure']);
  const broken = inspectSyntheticTrace(raw, {analyze(text) {
    return {...analyzeSimulatedTrace(text), actionable: true};
  }});
  assert.equal(broken.classification, 'invariant-failure');
  assert.ok(broken.signatures.includes('invariant:NON_ACTIONABLE'));
  assert.ok(broken.signatures.includes('invariant:REPORT_HASH'));
  const mislabeled = inspectSyntheticTrace(raw, {analyze(text) {
    const {reportSha256, ...body} = structuredClone(analyzeSimulatedTrace(text));
    body.measurements.tickUnit = 'physical-nanoseconds';
    body.measurements.writtenBytes = '8';
    return {...body, reportSha256: contentSHA256(body)};
  }});
  assert.equal(mislabeled.classification, 'invariant-failure');
  assert.ok(mislabeled.signatures.includes('invariant:MEASUREMENT_BASIS'));
  assert.ok(mislabeled.signatures.includes('invariant:FINITE_MEASUREMENTS'));
  const fuzz = runOfflineFuzz({cases: 1, steps: 6}, {analyze() {throw new Error('test-only injected failure');}});
  assert.equal(fuzz.summary.unexpectedFailures, 1);
});

test('bounded minimization preserves an explicit expected refusal and provenance, not a discovered bug', () => {
  const raw = ' \n' + generateSyntheticTrace({seed: 11, steps: 30, scenario: 'refusal'}) + '\n';
  const target = 'refusal:JOB_UNKNOWN';
  const options = {target, maxOracleCalls: 100};
  const result = minimizeSyntheticTrace(raw, options);
  assert.deepEqual(minimizeSyntheticTrace(raw, options), result);
  assert.equal(result.classification, 'expected-model-refusal');
  assert.equal(result.original.rawText, raw);
  assert.equal(result.original.rawTextSha256, hash(raw));
  assert.equal(result.minimized.rawTextSha256, hash(result.minimized.rawText));
  assert.equal(JSON.parse(result.minimized.rawText).commands.length, 1);
  assert.deepEqual(JSON.parse(result.minimized.rawText).provenance, JSON.parse(raw).provenance);
  assert.ok(inspectSyntheticTrace(result.minimized.rawText).signatures.includes(target));
  assert.ok(result.oracleCalls <= 100);
  assert.equal(result.stoppingReason, 'deletion-fixed-point');
  assert.equal(result.globallyMinimal, false);
  assert.throws(() => minimizeSyntheticTrace(raw, {target: 'refusal:BUFFER_UNKNOWN'}), /not present/);
  assert.throws(() => minimizeSyntheticTrace(raw, {target, maxOracleCalls: 513}), /maxOracleCalls/);
  const bounded = minimizeSyntheticTrace(raw, {target, maxOracleCalls: 1});
  assert.equal(bounded.oracleCalls, 1);
  assert.equal(bounded.stoppingReason, 'oracle-budget-exhausted');
  assert.equal(bounded.minimized.rawText, raw);
});

test('malformed-input minimization and test-only failure minimization are bounded and correctly classified', () => {
  const invalid = '{'.repeat(50);
  const target = inspectSyntheticTrace(invalid).signatures[0];
  const result = minimizeSyntheticTrace(invalid, {target, maxOracleCalls: 60});
  assert.equal(result.classification, 'expected-parser-rejection');
  assert.ok(result.minimized.byteLength < result.original.byteLength);
  assert.ok(result.oracleCalls <= 60);
  const raw = generateSyntheticTrace({steps: 12, scenario: 'valid'});
  const injected = {analyze(text) {
    if (JSON.parse(text).commands.some(c => c.op === 'write')) throw new Error('test-only write fault');
    return analyzeSimulatedTrace(text);
  }};
  const failureTarget = 'unexpected:analyze:Error:test-only write fault';
  const failure = minimizeSyntheticTrace(raw, {target: failureTarget, maxOracleCalls: 60}, injected);
  assert.equal(failure.classification, 'unexpected-code-failure');
  assert.ok(failure.minimized.result.signatures.includes(failureTarget));
  assert.equal(JSON.parse(failure.minimized.rawText).commands.length, 1);
});


test('maximum total case-work bounds run without unexpected failures and input guards remain bounded', () => {
  for (const options of [{seed: 0, cases: 128, steps: 32}, {seed: 4294967295, cases: 32, steps: 128}]) {
    const result = runOfflineFuzz(options);
    assert.equal(result.summary.unexpectedFailures, 0);
    assert.equal(result.cases.length, options.cases);
    assert.ok(result.cases.every(c => c.byteLength <= FUZZ_LIMITS.maxInputBytes));
  }
  assert.throws(() => inspectSyntheticTrace(' '.repeat(65537)), /65536/);
  assert.throws(() => inspectSyntheticTrace('💾'.repeat(20000)), /65536/);
  assert.throws(() => minimizeSyntheticTrace(' '.repeat(65537), {target: 'parser:INVALID_JSON:$'}), /65536/);
});
