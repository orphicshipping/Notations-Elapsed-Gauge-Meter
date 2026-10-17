/** Test-only, finite synthetic witnesses. No reference replay is used to construct expectations. */
import assert from 'node:assert/strict';
import {contentSHA256} from '../src/content-identity.mjs';

export function reverseObjectKeys(value) {
  if (Array.isArray(value)) return value.map(reverseObjectKeys);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).reverse().map(key => [key, reverseObjectKeys(value[key])]));
  }
  return value;
}

export function assertReorderedPayload(original, reordered) {
  assert.deepEqual(JSON.parse(reordered), JSON.parse(original), 'Key reordering must preserve complete nested JSON payloads and array order');
  assert.notEqual(reordered, original, 'Key-order witness serialization must change');
}

export const SUCCESS_CONFIG = Object.freeze({
  version: 'native-parity-success-v1',
  modelRevision: '9a1756392b8bb821da774b02c91e9dfc1bdb68b0f22be7b975174363b25bb7e5',
  prng: 'uint32-lcg-1664525-1013904223',
  seeds: Object.freeze([0, 42, 0x80000000, 0xffffffff]),
  bufferSizes: Object.freeze([4, 8, 64]),
  cases: 12, commandsPerCase: 19,
  recipe: 'two-fifo-snapshots-overlap-two-cancellations-reset-id-reuse'
});

export function successfulTransitionWitnesses() {
  return SUCCESS_CONFIG.seeds.flatMap(seed => SUCCESS_CONFIG.bufferSizes.map(size => {
    let randomState = seed, tick = 1 + seed % 7;
    const next = () => (randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0);
    const original = Array.from({length: size}, () => next() >>> 24);
    const changed = original.map(byte => byte ^ 0xff);
    const afterReset = original.map(byte => byte ^ 0x55);
    const overwritten = changed[0] ^ 0xaa;
    const overlapped = [overwritten, ...changed.slice(0, -1)];
    const commands = [];
    const add = command => {tick += (next() >>> 24) % 4; commands.push({...command, tick});};
    const allocate = bufferId => add({op: 'allocate', bufferId, size});
    const write = bytes => add({op: 'write', bufferId: 'source', offset: 0, bytes});
    const enqueue = (jobId, sourceId = 'source', destinationId = 'destination', destinationOffset = 0, length = size) =>
      add({op: 'enqueue', jobId, sourceId, destinationId, sourceOffset: 0, destinationOffset, length});
    const complete = jobId => add({op: 'complete', jobId});
    allocate('source'); allocate('destination'); write(original);
    enqueue('first'); write(changed); enqueue('second');
    complete('first'); complete('second');
    enqueue('overlap', 'source', 'source', 1, size - 1);
    write([overwritten]); complete('overlap');
    enqueue('cancelA'); enqueue('cancelB', 'destination', 'source');
    add({op: 'reset'});
    allocate('source'); allocate('destination'); write(afterReset);
    enqueue('first'); complete('first');
    const ticks = commands.map(command => command.tick);
    const queued = (index, bytes) => {
      const {op, tick: submittedTick, ...fields} = commands[index];
      return {...fields, submittedTick, bytes};
    };
    const first = queued(3, original), second = queued(5, changed);
    const overlap = queued(8, changed.slice(0, -1));
    const cancelA = queued(11, overlapped), cancelB = queued(12, changed);
    const reused = queued(17, afterReset), zero = Array(size).fill(0);
    const state = (index, source, destination, queue, usedJobIds, epoch = 0) => ({
      epoch, tick: ticks[index],
      buffers: [{bufferId: 'destination', bytes: destination}, {bufferId: 'source', bytes: source}],
      queue, usedJobIds: [...usedJobIds].sort()
    });
    // The intermediate byte expectations distinguish FIFO ordering, enqueue snapshots,
    // overlap, and reset cancellation even when a later reset would erase the evidence.
    const states = {
      3: state(3, original, zero, [first], ['first']),
      5: state(5, changed, zero, [first, second], ['first', 'second']),
      6: state(6, changed, original, [second], ['first', 'second']),
      7: state(7, changed, changed, [], ['first', 'second']),
      8: state(8, changed, changed, [overlap], ['first', 'second', 'overlap']),
      10: state(10, overlapped, changed, [], ['first', 'second', 'overlap']),
      12: state(12, overlapped, changed, [cancelA, cancelB], ['first', 'second', 'overlap', 'cancelA', 'cancelB']),
      13: {epoch: 1, tick: ticks[13], buffers: [], queue: [], usedJobIds: []},
      17: state(17, afterReset, zero, [reused], ['first'], 1),
      18: state(18, afterReset, afterReset, [], ['first'], 1)
    };
    const latencies = [ticks[6] - ticks[3], ticks[7] - ticks[5], ticks[10] - ticks[8], ticks[18] - ticks[17]];
    const copied = (length, latency) => ({copiedBytes: length, queueLatencyTicks: latency});
    const effects = [
      {allocatedBytes: size}, {allocatedBytes: size}, {writtenBytes: size},
      {snapshotBytes: size}, {writtenBytes: size}, {snapshotBytes: size},
      copied(size, latencies[0]), copied(size, latencies[1]),
      {snapshotBytes: size - 1}, {writtenBytes: 1}, copied(size - 1, latencies[2]),
      {snapshotBytes: size}, {snapshotBytes: size}, {cancelledJobIds: ['cancelA', 'cancelB'], releasedBytes: 2 * size},
      {allocatedBytes: size}, {allocatedBytes: size}, {writtenBytes: size},
      {snapshotBytes: size}, copied(size, latencies[3])
    ];
    const caseId = `success-s${seed}-b${size}`;
    const rawText = JSON.stringify({schema: 'microgauge-simulated-interface/1', traceId: caseId,
      provenance: {kind: 'synthetic', generator: SUCCESS_CONFIG.version, assertion: 'invented-command-sequence'}, commands});
    return {caseId, seed, size, rawText, effects, states, measurements: {
      basis: 'software-model-and-supplied-logical-ticks', tickUnit: 'logical-tick',
      commands: 19, accepted: 19, refused: 0, allocatedBytes: 4 * size, peakAllocatedBytes: 2 * size,
      finalAllocatedBytes: 2 * size, writtenBytes: 3 * size + 1, copiedBytes: 4 * size - 1,
      enqueuedJobs: 6, completedJobs: 4, cancelledJobs: 2, peakQueueDepth: 2, finalQueueDepth: 0,
      resets: 1, acceptedTickSpan: ticks[18] - ticks[0],
      completionLatencyTicks: {count: 4, sum: latencies.reduce((a, b) => a + b, 0), min: Math.min(...latencies), max: Math.max(...latencies)}
    }};
  }));
}

export function assertSuccessfulTransitions(witness, report) {
  const {commands} = JSON.parse(witness.rawText), label = witness.caseId;
  assert.equal(commands.length, SUCCESS_CONFIG.commandsPerCase, `${label}: bounded command count`);
  assert.ok(commands.every((command, i) => i === 0 || command.tick >= commands[i - 1].tick), `${label}: monotonic ticks`);
  assert.equal(report.status, 'simulated', `${label}: every intended successful transition must be accepted`);
  assert.equal(report.model.contractSha256, SUCCESS_CONFIG.modelRevision);
  assert.equal(report.events.length, commands.length, `${label}: event count`);
  report.events.forEach((event, i) => {
    assert.equal(event.outcome, 'accepted', `${label}: command ${i} must be accepted`);
    assert.equal(event.reasonCode, null);
    assert.equal(event.classification, 'synthetic-transition');
    assert.deepEqual(event.command, commands[i]);
    assert.deepEqual(event.effects, witness.effects[i], `${label}: effects at command ${i}`);
  });
  assert.deepEqual(report.measurements, witness.measurements, `${label}: successful transition counts`);
  for (const [index, expected] of Object.entries(witness.states)) {
    assert.equal(report.events[index].afterStateSha256, contentSHA256(expected), `${label}: independent state at command ${index}`);
  }
  assert.deepEqual(report.finalState, witness.states[18], `${label}: final bytes and reused IDs`);
}
