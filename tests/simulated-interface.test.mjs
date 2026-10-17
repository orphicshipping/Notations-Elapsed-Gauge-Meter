// Every trace in this test is invented. No device or native driver is consulted.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {contentSHA256} from '../src/content-identity.mjs';
import {
  analyzeSimulatedTrace, parseSimulatedTrace, SyntheticTraceInputError,
  SIMULATED_TRACE_SCHEMA, SIMULATED_REPORT_SCHEMA, SIMULATED_LIMITS, SIMULATED_MODEL
} from '../src/simulated-interface.mjs';

const trace = (commands = []) => ({
  schema: 'microgauge-simulated-interface/1', traceId: 'invented-test',
  provenance: {kind: 'synthetic', generator: 'unit-tests', assertion: 'invented-command-sequence'}, commands
});
const raw = commands => JSON.stringify(trace(commands));
const run = commands => analyzeSimulatedTrace(raw(commands));
const alloc = (bufferId = 'a', size = 4, tick = 0) => ({op: 'allocate', tick, bufferId, size});
const write = (bufferId = 'a', bytes = [1, 2], offset = 0, tick = 0) => ({op: 'write', tick, bufferId, offset, bytes});
const enqueue = (jobId = 'j', tick = 0, extra = {}) => ({op: 'enqueue', tick, jobId, sourceId: 'a', destinationId: 'b', sourceOffset: 0, destinationOffset: 0, length: 2, ...extra});
const complete = (jobId = 'j', tick = 0) => ({op: 'complete', tick, jobId});
const reset = (tick = 0) => ({op: 'reset', tick});
const bytes = (report, id) => report.finalState.buffers.find(b => b.bufferId === id).bytes;
const sha256 = text => createHash('sha256').update(text, 'utf8').digest('hex');
function rejects(text, code) {
  assert.throws(() => parseSimulatedTrace(text), error => {
    assert.ok(error instanceof TypeError);
    assert.ok(error instanceof SyntheticTraceInputError);
    assert.equal(error.classification, 'malformed-protocol');
    assert.equal(error.code, code);
    assert.equal(typeof error.path, 'string');
    return true;
  });
}
function frozen(value) {
  if (value === null || typeof value !== 'object') return;
  assert.ok(Object.isFrozen(value));
  for (const item of Object.values(value)) frozen(item);
}
function invariants(report) {
  for (const key of ['actionable', 'hardwareAccess', 'hardwareClaimsVerified', 'nativeTiming']) assert.equal(report[key], false);
  assert.equal(report.scope, 'synthetic-model-only');
  assert.equal(report.schema, SIMULATED_REPORT_SCHEMA);
  let previous = report.initialStateSha256;
  report.events.forEach((event, index) => {
    assert.equal(event.index, index);
    assert.equal(event.beforeStateSha256, previous);
    assert.match(event.afterStateSha256, /^[a-f0-9]{64}$/);
    if (event.outcome === 'refused') {
      assert.equal(event.beforeStateSha256, event.afterStateSha256);
      assert.equal(event.classification, 'semantic-model-refusal');
      assert.equal(event.effects, null);
      assert.equal(typeof event.reasonCode, 'string');
    } else {
      assert.equal(event.outcome, 'accepted');
      assert.equal(event.classification, 'synthetic-transition');
      assert.equal(event.reasonCode, null);
    }
    previous = event.afterStateSha256;
  });
  assert.equal(previous, report.finalStateSha256);
  assert.equal(report.finalStateSha256, contentSHA256(report.finalState));
  const {reportSha256, ...body} = report;
  assert.equal(reportSha256, contentSHA256(body));
  assert.equal(report.model.contractSha256, contentSHA256(SIMULATED_MODEL));
  assert.ok(report.finalState.buffers.length <= SIMULATED_LIMITS.maxBuffers);
  const allocated = report.finalState.buffers.reduce((sum, b) => sum + b.bytes.length, 0);
  assert.ok(allocated <= SIMULATED_LIMITS.maxTotalBufferBytes);
  assert.ok(report.finalState.queue.length <= SIMULATED_LIMITS.maxQueuedJobs);
  assert.equal(report.measurements.finalAllocatedBytes, allocated);
  assert.equal(report.measurements.finalQueueDepth, report.finalState.queue.length);
  assert.equal(report.measurements.accepted + report.measurements.refused, report.events.length);
  assert.equal(report.measurements.commands, report.events.length);
  assert.equal(report.measurements.basis, 'software-model-and-supplied-logical-ticks');
  assert.equal(report.measurements.tickUnit, 'logical-tick');
  frozen(report);
}

test('S1: explicit contract, empty model and immutable safety claims', () => {
  assert.equal(SIMULATED_TRACE_SCHEMA, trace().schema);
  assert.equal(SIMULATED_REPORT_SCHEMA, 'microgauge-simulated-report/1');
  assert.deepEqual(SIMULATED_LIMITS, {maxInputBytes: 65536, maxCommands: 128, maxTick: 1000000000,
    maxBuffers: 8, maxBufferBytes: 64, maxTotalBufferBytes: 256, maxQueuedJobs: 16, maxIdentifierLength: 32});
  frozen(SIMULATED_MODEL); frozen(SIMULATED_LIMITS);
  const report = run([]);
  assert.equal(report.status, 'simulated');
  assert.deepEqual(report.finalState, {epoch: 0, tick: 0, buffers: [], queue: [], usedJobIds: []});
  assert.deepEqual(report.measurements.completionLatencyTicks, {count: 0, sum: 0, min: null, max: null});
  assert.equal(report.measurements.acceptedTickSpan, 0);
  invariants(report);
});

test('S2: type, byte/code-unit caps, duplicate decoded members and JSON depth are typed input errors', () => {
  for (const input of [undefined, null, {}, [], 42, new String(raw([]))]) rejects(input, 'INPUT_TYPE');
  const text = raw([]), padded = text + ' '.repeat(65536 - Buffer.byteLength(text));
  assert.equal(parseSimulatedTrace(padded).traceId, 'invented-test');
  rejects(padded + ' ', 'INPUT_LIMIT');
  rejects('💾'.repeat(20000), 'INPUT_LIMIT');
  for (const input of ['{', '[', '{"x":}', '{"x":1,}', '\ufeff' + text,
    '['.repeat(17) + '0' + ']'.repeat(17),
    text.replace('"traceId":', '"traceId":"first","trace\\u0049d":'),
    text.replace('"kind":"synthetic"', '"kind":"synthetic","kind":"synthetic"')]) rejects(input, 'INVALID_JSON');
});

test('S3: full strict schema refuses real-looking/native data and unsupported members', () => {
  for (const input of ['null', '[]', 'true', '1', '"synthetic"']) rejects(input, 'INVALID_PROTOCOL');
  const mutations = [
    d => d.schema = 'microgauge-scientific/1', d => d.traceId = '', d => d.traceId = 'a'.repeat(33),
    d => d.traceId = 'native/path', d => d.traceId = '\ud800', d => d.traceId = 'é',
    d => d.provenance.kind = 'observed', d => d.provenance.kind = 'replay',
    d => d.provenance.generator = 'not an identifier', d => d.provenance.assertion = 'captured-from-GPU',
    d => d.provenance.verified = true, d => delete d.provenance.assertion,
    d => d.actionable = true, d => d.hardwareAccess = true, d => d.nativeTimestamp = 10,
    d => d.driver = 'installed', d => d.commands = {}, d => delete d.commands,
    d => d.commands = [null], d => d.commands = [{op: 'mmio', tick: 0}],
    d => d.commands = [{...alloc(), ignored: true}], d => d.commands = [{op: 'allocate', tick: 0, bufferId: 'a'}],
    d => d.commands = Array.from({length: 129}, () => reset())
  ];
  for (const mutate of mutations) {const value = trace(); mutate(value); rejects(JSON.stringify(value), 'INVALID_PROTOCOL');}
  const polluted = raw([]).replace('"traceId":', '"__proto__":{},"traceId":');
  rejects(polluted, 'INVALID_PROTOCOL');
  assert.equal(Object.prototype.polluted, undefined);
  assert.equal(parseSimulatedTrace(raw(Array.from({length: 128}, () => reset()))).commands.length, 128);
});

test('S4: every numeric field obeys exact integer protocol domains', () => {
  const cases = [
    ['tick', reset(), [-1, 0.5, 1000000001, '0', null, true]],
    ['size', alloc(), [0, -1, 0.5, 65, '4', null]],
    ['offset', write(), [-1, 0.5, 65, null]],
    ['sourceOffset', enqueue(), [-1, 0.5, 65, null]],
    ['destinationOffset', enqueue(), [-1, 0.5, 65, null]],
    ['length', enqueue(), [0, -1, 0.5, 65, null]]
  ];
  for (const [key, command, invalid] of cases) {
    for (const value of invalid) rejects(raw([{...command, [key]: value}]), 'INVALID_PROTOCOL');
    rejects(raw([command]).replace(`"${key}":${command[key]}`, `"${key}":-0`), 'INVALID_PROTOCOL');
    rejects(raw([command]).replace(`"${key}":${command[key]}`, `"${key}":1e9999`), 'INVALID_PROTOCOL');
  }
  for (const value of [[], Array(65).fill(0), [256], [-1], [1.5], ['1'], [null], true]) rejects(raw([write('a', value)]), 'INVALID_PROTOCOL');
  rejects(raw([write('a', [0])]).replace('"bytes":[0]', '"bytes":[-0]'), 'INVALID_PROTOCOL');
  assert.equal(parseSimulatedTrace(raw([reset(1000000000)])).commands[0].tick, 1000000000);
});

test('S5: source raw identity, canonical identity and deterministic report identity are separate', () => {
  const value = trace([alloc(), write()]);
  const text = JSON.stringify(value, null, 2) + '\n';
  const report = analyzeSimulatedTrace(text);
  assert.equal(report.source.rawText, text);
  assert.equal(report.source.byteLength, Buffer.byteLength(text));
  assert.equal(report.source.rawTextSha256, sha256(text));
  assert.equal(report.source.contentSha256, contentSHA256(value));
  assert.deepEqual(report.source.provenance, value.provenance);
  assert.equal(report.source.traceId, value.traceId);
  assert.deepEqual(analyzeSimulatedTrace(text), report);
  const reordered = JSON.stringify({commands: value.commands, provenance: value.provenance, traceId: value.traceId, schema: value.schema});
  const other = analyzeSimulatedTrace(reordered);
  assert.notEqual(other.source.rawTextSha256, report.source.rawTextSha256);
  assert.equal(other.source.contentSha256, report.source.contentSha256);
  assert.equal(other.finalStateSha256, report.finalStateSha256);
  assert.notEqual(other.reportSha256, report.reportSha256);
  assert.throws(() => report.finalState.buffers[0].bytes[0] = 99, TypeError);
  frozen(parseSimulatedTrace(text));
  invariants(report); invariants(other);
});

test('S6: buffers are zeroed and ordered, writes and snapshot copies are distinct software counts', () => {
  const report = run([alloc('b', 4, 2), alloc('a', 4, 3), write('a', [7, 8], 1, 4),
    enqueue('j', 5, {sourceOffset: 1, destinationOffset: 2}), write('a', [9, 9], 1, 6), complete('j', 10)]);
  assert.deepEqual(bytes(report, 'a'), [0, 9, 9, 0]);
  assert.deepEqual(bytes(report, 'b'), [0, 0, 7, 8]);
  assert.deepEqual(report.finalState.buffers.map(b => b.bufferId), ['a', 'b']);
  assert.deepEqual(report.finalState.usedJobIds, ['j']);
  assert.deepEqual(report.events.at(-1).effects, {copiedBytes: 2, queueLatencyTicks: 5});
  assert.deepEqual(report.measurements, {basis: 'software-model-and-supplied-logical-ticks', tickUnit: 'logical-tick',
    commands: 6, accepted: 6, refused: 0, allocatedBytes: 8, peakAllocatedBytes: 8, finalAllocatedBytes: 8,
    writtenBytes: 4, copiedBytes: 2, enqueuedJobs: 1, completedJobs: 1, cancelledJobs: 0,
    peakQueueDepth: 1, finalQueueDepth: 0, resets: 0, acceptedTickSpan: 8,
    completionLatencyTicks: {count: 1, sum: 5, min: 5, max: 5}});
  invariants(report);
});

test('S7: same-buffer overlapping copies use enqueue snapshots and complete exactly once', () => {
  const report = run([alloc(), write('a', [1, 2, 3, 4]), enqueue('j', 1, {destinationId: 'a', length: 3, destinationOffset: 1}),
    complete('j', 2), complete('j', 3), enqueue('j', 4, {destinationId: 'a'})]);
  assert.deepEqual(bytes(report, 'a'), [1, 1, 2, 3]);
  assert.deepEqual(report.events.slice(-2).map(e => e.reasonCode), ['JOB_ALREADY_COMPLETED', 'JOB_ID_REUSED']);
  assert.equal(report.measurements.completedJobs, 1);
  assert.equal(report.measurements.copiedBytes, 3);
  assert.equal(report.finalState.tick, 2);
  invariants(report);
});

test('S8: in-protocol range errors are atomic semantic refusals and simulation continues', () => {
  const report = run([alloc('a', 4), alloc('b', 4), write('a', [1, 2], 3, 10),
    enqueue('badsrc', 10, {sourceOffset: 3}), enqueue('baddst', 10, {destinationOffset: 3}),
    write('a', [9], 3, 1), enqueue('good', 1, {sourceOffset: 3, destinationOffset: 3, length: 1}), complete('good', 2)]);
  assert.deepEqual(report.events.slice(2, 5).map(e => e.reasonCode), ['WRITE_OUT_OF_RANGE', 'SOURCE_OUT_OF_RANGE', 'DESTINATION_OUT_OF_RANGE']);
  assert.deepEqual(bytes(report, 'b'), [0, 0, 0, 9]);
  assert.equal(report.status, 'simulated-with-refusals');
  assert.equal(report.measurements.refused, 3);
  assert.equal(report.finalState.tick, 2);
  invariants(report);
});

test('S9: FIFO completions, unknown resources and exact refusal precedence', () => {
  const report = run([write(), enqueue(), complete(), alloc(), alloc('b'), alloc(),
    enqueue('j', 2), enqueue('k', 2), complete('k', 3), complete('j', 3), complete('k', 5)]);
  assert.deepEqual(report.events.filter(e => e.outcome === 'refused').map(e => e.reasonCode),
    ['BUFFER_UNKNOWN', 'SOURCE_UNKNOWN', 'JOB_UNKNOWN', 'BUFFER_EXISTS', 'COMPLETION_OUT_OF_ORDER']);
  assert.deepEqual(report.measurements.completionLatencyTicks, {count: 2, sum: 4, min: 1, max: 3});
  assert.equal(run([alloc(), enqueue()]).events[1].reasonCode, 'DESTINATION_UNKNOWN');
  assert.equal(run([alloc(), alloc('b'), enqueue(), enqueue('j', 0, {sourceId: 'missing'})]).events.at(-1).reasonCode, 'JOB_ID_REUSED');
  invariants(report);
});

test('S10: tick regression refuses before other semantics and equal ticks are legal', () => {
  const report = run([alloc('a', 4, 5), write('missing', [9], 0, 4), write('a', [4], 0, 5), reset(4)]);
  assert.equal(report.events[1].reasonCode, 'TICK_REGRESSION');
  assert.equal(report.events[3].reasonCode, 'TICK_REGRESSION');
  assert.equal(report.finalState.epoch, 0);
  assert.equal(report.finalState.tick, 5);
  assert.equal(report.measurements.acceptedTickSpan, 0);
  assert.deepEqual(bytes(report, 'a'), [4, 0, 0, 0]);
  invariants(report);
});

test('S11: buffer resource caps are semantic, exact bounds accepted', () => {
  const count = run([...Array.from({length: 8}, (_, i) => alloc('b' + i, 1)), alloc('extra', 1), alloc('b0', 1)]);
  assert.equal(count.events[8].reasonCode, 'BUFFER_COUNT_LIMIT');
  assert.equal(count.events[9].reasonCode, 'BUFFER_EXISTS');
  const memory = run([...Array.from({length: 4}, (_, i) => alloc('b' + i, 64)), alloc('extra', 1)]);
  assert.equal(memory.events.at(-1).reasonCode, 'BUFFER_BYTES_LIMIT');
  assert.equal(memory.measurements.peakAllocatedBytes, 256);
  assert.equal(memory.measurements.allocatedBytes, 256);
  invariants(count); invariants(memory);
});

test('S12: queue cap and refusal order do not mutate pending work', () => {
  const report = run([alloc(), alloc('b'), ...Array.from({length: 16}, (_, i) => enqueue('j' + i)),
    enqueue('overflow'), enqueue('j0'), enqueue('bad', 0, {sourceOffset: 4}), complete('j0'), enqueue('new')]);
  assert.deepEqual(report.events.slice(18, 21).map(e => e.reasonCode), ['QUEUE_LIMIT', 'JOB_ID_REUSED', 'SOURCE_OUT_OF_RANGE']);
  assert.equal(report.measurements.peakQueueDepth, 16);
  assert.equal(report.measurements.finalQueueDepth, 16);
  assert.equal(report.finalState.queue[0].jobId, 'j1');
  assert.deepEqual(report.finalState.queue[0].bytes, [0, 0]);
  invariants(report);
});

test('S13: reset cancels pending jobs, releases bytes, preserves time, permits new-epoch IDs', () => {
  const report = run([alloc('a', 4, 1), alloc('b', 4, 1), enqueue('j', 2), enqueue('k', 2), reset(3),
    complete('j', 4), alloc('a', 4, 4), alloc('b', 4, 4), enqueue('j', 5), complete('j', 5)]);
  assert.deepEqual(report.events[4].effects, {cancelledJobIds: ['j', 'k'], releasedBytes: 8});
  assert.equal(report.events[5].reasonCode, 'JOB_UNKNOWN');
  assert.equal(report.finalState.epoch, 1);
  assert.equal(report.measurements.cancelledJobs, 2);
  assert.equal(report.measurements.completedJobs, 1);
  assert.equal(report.measurements.resets, 1);
  assert.equal(report.measurements.allocatedBytes, 16);
  assert.equal(report.measurements.peakAllocatedBytes, 8);
  assert.equal(report.measurements.completionLatencyTicks.sum, 0);
  invariants(report);
});

test('S14: bounded maximum trace and every prefix replay satisfy state/forensic invariants', () => {
  const commands = Array.from({length: 128}, (_, i) => {
    switch (i % 8) {
      case 0: return reset(i);
      case 1: return alloc('a', 64, i);
      case 2: return alloc('b', 64, i);
      case 3: return write('a', Array(64).fill(i), 0, i);
      case 4: return enqueue('j', i, {length: 64});
      case 5: return write('b', [7], 64, i);
      case 6: return complete('j', i);
      default: return complete('j', i);
    }
  });
  const report = run(commands);
  assert.equal(report.measurements.refused, 32);
  assert.equal(report.measurements.copiedBytes, 16 * 64);
  invariants(report);
  for (let count = 0; count <= commands.length; count++) {
    const prefix = run(commands.slice(0, count));
    invariants(prefix);
    assert.equal(prefix.finalStateSha256, count ? report.events[count - 1].afterStateSha256 : report.initialStateSha256);
    assert.deepEqual(prefix.events, report.events.slice(0, count));
  }
});

test('S15: maximum logical tick sums are finite safe integers without native timing claims', () => {
  const commands = [alloc(), alloc('b')];
  for (let i = 0; i < 16; i++) commands.push(enqueue('j' + i));
  for (let i = 0; i < 16; i++) commands.push(complete('j' + i, 1000000000));
  const report = run(commands);
  assert.equal(report.measurements.completionLatencyTicks.sum, 16000000000);
  assert.ok(Number.isSafeInteger(report.measurements.completionLatencyTicks.sum));
  assert.equal(report.measurements.acceptedTickSpan, 1000000000);
  assert.match(report.notice, /synthetic/i);
  assert.match(report.notice, /logical/i);
  invariants(report);
});
