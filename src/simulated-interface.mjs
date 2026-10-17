/** Invented offline model only. See spec/simulated-interface-1.md; no GPU contract is implied. */
import {createHash} from 'node:crypto';
import {parseDocument} from './evidence.mjs';
import {contentSHA256} from './content-identity.mjs';

function freeze(value) {
  if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

export const SIMULATED_TRACE_SCHEMA = 'microgauge-simulated-interface/1';
export const SIMULATED_REPORT_SCHEMA = 'microgauge-simulated-report/1';
export const SIMULATED_LIMITS = freeze({
  maxInputBytes: 65536, maxCommands: 128, maxTick: 1000000000,
  maxBuffers: 8, maxBufferBytes: 64, maxTotalBufferBytes: 256,
  maxQueuedJobs: 16, maxIdentifierLength: 32
});
const operationFields = freeze({
  allocate: ['op', 'tick', 'bufferId', 'size'],
  write: ['op', 'tick', 'bufferId', 'offset', 'bytes'],
  enqueue: ['op', 'tick', 'jobId', 'sourceId', 'destinationId', 'sourceOffset', 'destinationOffset', 'length'],
  complete: ['op', 'tick', 'jobId'],
  reset: ['op', 'tick']
});
const initialState = () => ({epoch: 0, tick: 0, buffers: [], queue: [], usedJobIds: []});

/** A content-addressed declaration, not proof that this implementation or any driver is correct. */
export const SIMULATED_MODEL = freeze({
  id: 'microgauge.synthetic-buffer-queue.v1', encoding: 'microgauge-json-v1',
  inputSchema: SIMULATED_TRACE_SCHEMA, reportSchema: SIMULATED_REPORT_SCHEMA,
  authority: 'Invented synthetic protocol. No native GPU, ISA, MMIO, driver, firmware or timing correspondence asserted.',
  limits: SIMULATED_LIMITS,
  protocol: {
    envelopeKeys: ['schema', 'traceId', 'provenance', 'commands'],
    provenanceKeys: ['kind', 'generator', 'assertion'],
    provenanceKind: 'synthetic', provenanceAssertion: 'invented-command-sequence',
    identifierPattern: '^[A-Za-z][A-Za-z0-9_-]{0,31}$',
    objectKeys: 'Every listed member required; all other members refused.',
    integerRule: 'Parsed finite safe ECMAScript integer, negative zero refused; bounds inclusive.',
    tickRange: [0, SIMULATED_LIMITS.maxTick],
    sizeAndLengthRange: [1, SIMULATED_LIMITS.maxBufferBytes],
    offsetRange: [0, SIMULATED_LIMITS.maxBufferBytes],
    writeBytesLengthRange: [1, SIMULATED_LIMITS.maxBufferBytes], byteRange: [0, 255],
    commandCountRange: [0, SIMULATED_LIMITS.maxCommands],
    rawText: 'String, at most maxInputBytes code units and UTF-8 bytes; preserved unchanged.',
    jsonGuard: 'parseDocument: decoded duplicate members refused; maximum nesting 16.',
    operationFields
  },
  state: {
    initial: initialState(),
    buffers: 'Sorted ASCII bufferId; each {bufferId, bytes}; bytes are zero-initialized.',
    queue: 'FIFO {jobId, sourceId, destinationId, sourceOffset, destinationOffset, length, submittedTick, bytes}; snapshot at enqueue.',
    usedJobIds: 'Sorted ASCII IDs of all accepted enqueues since reset; completed IDs retained.'
  },
  transitions: {
    common: 'First refuse TICK_REGRESSION against last accepted tick. Refusal changes no state. Accepted command sets tick. Continue after refusals.',
    allocate: ['BUFFER_EXISTS', 'BUFFER_COUNT_LIMIT', 'BUFFER_BYTES_LIMIT', 'Create size zero bytes.'],
    write: ['BUFFER_UNKNOWN', 'WRITE_OUT_OF_RANGE', 'Replace bytes at offset.'],
    enqueue: ['JOB_ID_REUSED', 'SOURCE_UNKNOWN', 'DESTINATION_UNKNOWN', 'SOURCE_OUT_OF_RANGE', 'DESTINATION_OUT_OF_RANGE', 'QUEUE_LIMIT',
      'Append a source snapshot and remember ID. Later source writes do not affect it. Overlap allowed.'],
    complete: ['If absent: JOB_ALREADY_COMPLETED for used ID, otherwise JOB_UNKNOWN.', 'If not FIFO head: COMPLETION_OUT_OF_ORDER.',
      'Write snapshot to destination and remove head. Retain ID. Logical latency is completion tick minus submittedTick.'],
    reset: 'Increment epoch; clear buffers, queue and usedJobIds. Cancel pending jobs without completing them. IDs may be reused.',
    scheduling: 'Only explicit commands run; there is no asynchronous or automatic work.'
  },
  measurements: {
    basis: 'software-model-and-supplied-logical-ticks', tickUnit: 'logical-tick',
    counts: 'Accepted/refused commands; accepted allocation bytes, explicit write bytes, completed copy bytes, enqueues, completions, cancellations, resets.',
    active: 'Peak and final active allocated bytes and queue depth; observe initial state and every accepted transition.',
    acceptedTickSpan: 'Last accepted tick minus first accepted tick, or zero with fewer than two accepted commands.',
    completionLatencyTicks: 'Count, sum, min and max of supplied completion tick minus submittedTick. Empty min/max null.',
    excludes: ['runtime', 'wall-time', 'native-device-timing', 'physical-throughput', 'hardware-qualification', 'action-authorization']
  },
  forensicIdentity: 'SHA-256 of exact UTF-8 raw text, canonical envelope, complete canonical states, this contract and report excluding its reportSha256. No signatures/authentication.'
});
const modelIdentity = freeze({id: SIMULATED_MODEL.id, contractSha256: contentSHA256(SIMULATED_MODEL)});
const NOTICE = 'Synthetic software model only. Supplied logical ticks are invented assertions, not native GPU timing. No hardware access, qualification, authenticity verification or action authorization.';

export class SyntheticTraceInputError extends TypeError {
  constructor(code, path, message) {
    super(`Invalid synthetic trace at ${path}: ${message}`);
    this.name = 'SyntheticTraceInputError';
    this.code = code;
    this.path = path;
    this.classification = 'malformed-protocol';
  }
}
function requireInput(condition, code, path, message) {
  if (!condition) throw new SyntheticTraceInputError(code, path, message);
}
function protocol(condition, path, message) {
  requireInput(condition, 'INVALID_PROTOCOL', path, message);
}
function exactObject(value, keys, path) {
  protocol(value !== null && typeof value === 'object' && !Array.isArray(value), path, 'expected an object');
  protocol(Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key)), path, 'object must contain exactly the specified members');
}
function identifier(value, path) {
  protocol(typeof value === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(value), path, 'expected a 1–32 character ASCII identifier');
}
function integer(value, min, max, path) {
  protocol(Number.isSafeInteger(value) && !Object.is(value, -0) && value >= min && value <= max, path, `expected an integer in [${min}, ${max}] (negative zero refused)`);
}

/** Entire protocol is validated before execution; only typed input failures are wrapped. */
export function parseSimulatedTrace(rawText) {
  requireInput(typeof rawText === 'string', 'INPUT_TYPE', '$', 'input must be JSON text');
  requireInput(rawText.length <= SIMULATED_LIMITS.maxInputBytes && new TextEncoder().encode(rawText).byteLength <= SIMULATED_LIMITS.maxInputBytes,
    'INPUT_LIMIT', '$', 'input exceeds 65,536 UTF-8 bytes or code units');
  let trace;
  try {
    trace = parseDocument(rawText);
  } catch (error) {
    if (error instanceof SyntaxError || (error instanceof TypeError && error.message.startsWith('Invalid scientific evidence: '))) {
      throw new SyntheticTraceInputError('INVALID_JSON', '$', 'malformed JSON, duplicate member or excessive nesting');
    }
    throw error;
  }
  exactObject(trace, ['schema', 'traceId', 'provenance', 'commands'], '$');
  protocol(trace.schema === SIMULATED_TRACE_SCHEMA, '$.schema', `expected ${SIMULATED_TRACE_SCHEMA}`);
  identifier(trace.traceId, '$.traceId');
  exactObject(trace.provenance, ['kind', 'generator', 'assertion'], '$.provenance');
  protocol(trace.provenance.kind === 'synthetic', '$.provenance.kind', 'only explicit synthetic inputs are accepted');
  identifier(trace.provenance.generator, '$.provenance.generator');
  protocol(trace.provenance.assertion === 'invented-command-sequence', '$.provenance.assertion', 'expected invented-command-sequence');
  protocol(Array.isArray(trace.commands) && trace.commands.length <= SIMULATED_LIMITS.maxCommands, '$.commands', 'expected 0–128 commands');
  trace.commands.forEach((command, index) => {
    const path = `$.commands[${index}]`;
    protocol(command !== null && typeof command === 'object' && !Array.isArray(command), path, 'expected a command object');
    protocol(typeof command.op === 'string' && Object.hasOwn(operationFields, command.op), `${path}.op`, 'unknown synthetic operation');
    exactObject(command, operationFields[command.op], path);
    integer(command.tick, 0, SIMULATED_LIMITS.maxTick, `${path}.tick`);
    for (const key of ['bufferId', 'jobId', 'sourceId', 'destinationId']) if (Object.hasOwn(command, key)) identifier(command[key], `${path}.${key}`);
    for (const key of ['size', 'length']) if (Object.hasOwn(command, key)) integer(command[key], 1, SIMULATED_LIMITS.maxBufferBytes, `${path}.${key}`);
    for (const key of ['offset', 'sourceOffset', 'destinationOffset']) if (Object.hasOwn(command, key)) integer(command[key], 0, SIMULATED_LIMITS.maxBufferBytes, `${path}.${key}`);
    if (command.op === 'write') {
      protocol(Array.isArray(command.bytes) && command.bytes.length > 0 && command.bytes.length <= SIMULATED_LIMITS.maxBufferBytes, `${path}.bytes`, 'expected 1–64 bytes');
      command.bytes.forEach((byte, i) => integer(byte, 0, 255, `${path}.bytes[${i}]`));
    }
  });
  return freeze(trace);
}

const allocatedBytes = state => state.buffers.reduce((sum, buffer) => sum + buffer.bytes.length, 0);
const findBuffer = (state, id) => state.buffers.find(buffer => buffer.bufferId === id);
const refused = reasonCode => ({reasonCode, effects: null});
const accepted = effects => ({reasonCode: null, effects});

/** Mutate only after every precondition for the selected operation has passed. */
function transition(state, command) {
  if (command.tick < state.tick) return refused('TICK_REGRESSION');
  let result;
  switch (command.op) {
    case 'allocate': {
      if (findBuffer(state, command.bufferId)) return refused('BUFFER_EXISTS');
      if (state.buffers.length >= SIMULATED_LIMITS.maxBuffers) return refused('BUFFER_COUNT_LIMIT');
      if (allocatedBytes(state) + command.size > SIMULATED_LIMITS.maxTotalBufferBytes) return refused('BUFFER_BYTES_LIMIT');
      state.buffers.push({bufferId: command.bufferId, bytes: Array(command.size).fill(0)});
      state.buffers.sort((a, b) => a.bufferId < b.bufferId ? -1 : a.bufferId > b.bufferId ? 1 : 0);
      result = accepted({allocatedBytes: command.size});
      break;
    }
    case 'write': {
      const buffer = findBuffer(state, command.bufferId);
      if (!buffer) return refused('BUFFER_UNKNOWN');
      if (command.offset + command.bytes.length > buffer.bytes.length) return refused('WRITE_OUT_OF_RANGE');
      buffer.bytes.splice(command.offset, command.bytes.length, ...command.bytes);
      result = accepted({writtenBytes: command.bytes.length});
      break;
    }
    case 'enqueue': {
      if (state.usedJobIds.includes(command.jobId)) return refused('JOB_ID_REUSED');
      const source = findBuffer(state, command.sourceId);
      if (!source) return refused('SOURCE_UNKNOWN');
      const destination = findBuffer(state, command.destinationId);
      if (!destination) return refused('DESTINATION_UNKNOWN');
      if (command.sourceOffset + command.length > source.bytes.length) return refused('SOURCE_OUT_OF_RANGE');
      if (command.destinationOffset + command.length > destination.bytes.length) return refused('DESTINATION_OUT_OF_RANGE');
      if (state.queue.length >= SIMULATED_LIMITS.maxQueuedJobs) return refused('QUEUE_LIMIT');
      state.queue.push({jobId: command.jobId, sourceId: command.sourceId, destinationId: command.destinationId,
        sourceOffset: command.sourceOffset, destinationOffset: command.destinationOffset, length: command.length,
        submittedTick: command.tick, bytes: source.bytes.slice(command.sourceOffset, command.sourceOffset + command.length)});
      state.usedJobIds.push(command.jobId);
      state.usedJobIds.sort();
      result = accepted({snapshotBytes: command.length});
      break;
    }
    case 'complete': {
      const index = state.queue.findIndex(job => job.jobId === command.jobId);
      if (index < 0) return refused(state.usedJobIds.includes(command.jobId) ? 'JOB_ALREADY_COMPLETED' : 'JOB_UNKNOWN');
      if (index !== 0) return refused('COMPLETION_OUT_OF_ORDER');
      const job = state.queue[0];
      // Buffers cannot be removed independently. Reset clears the queue and buffers together.
      const destination = findBuffer(state, job.destinationId);
      destination.bytes.splice(job.destinationOffset, job.length, ...job.bytes);
      state.queue.shift();
      result = accepted({copiedBytes: job.length, queueLatencyTicks: command.tick - job.submittedTick});
      break;
    }
    case 'reset': {
      result = accepted({cancelledJobIds: state.queue.map(job => job.jobId), releasedBytes: allocatedBytes(state)});
      state.epoch++;
      state.buffers = [];
      state.queue = [];
      state.usedJobIds = [];
      break;
    }
    default: throw new Error('Internal synthetic model invariant: validated operation missing');
  }
  state.tick = command.tick;
  return result;
}

function measurements(commandCount) {
  return {
    basis: 'software-model-and-supplied-logical-ticks', tickUnit: 'logical-tick',
    commands: commandCount, accepted: 0, refused: 0, allocatedBytes: 0,
    peakAllocatedBytes: 0, finalAllocatedBytes: 0, writtenBytes: 0, copiedBytes: 0,
    enqueuedJobs: 0, completedJobs: 0, cancelledJobs: 0,
    peakQueueDepth: 0, finalQueueDepth: 0, resets: 0, acceptedTickSpan: 0,
    completionLatencyTicks: {count: 0, sum: 0, min: null, max: null}
  };
}
function measureAccepted(stats, state, command, effects) {
  stats.accepted++;
  if (command.op === 'allocate') stats.allocatedBytes += effects.allocatedBytes;
  if (command.op === 'write') stats.writtenBytes += effects.writtenBytes;
  if (command.op === 'enqueue') stats.enqueuedJobs++;
  if (command.op === 'complete') {
    stats.completedJobs++;
    stats.copiedBytes += effects.copiedBytes;
    const latency = stats.completionLatencyTicks;
    latency.count++;
    latency.sum += effects.queueLatencyTicks;
    latency.min = latency.min === null ? effects.queueLatencyTicks : Math.min(latency.min, effects.queueLatencyTicks);
    latency.max = latency.max === null ? effects.queueLatencyTicks : Math.max(latency.max, effects.queueLatencyTicks);
  }
  if (command.op === 'reset') {stats.resets++; stats.cancelledJobs += effects.cancelledJobIds.length;}
  stats.finalAllocatedBytes = allocatedBytes(state);
  stats.peakAllocatedBytes = Math.max(stats.peakAllocatedBytes, stats.finalAllocatedBytes);
  stats.finalQueueDepth = state.queue.length;
  stats.peakQueueDepth = Math.max(stats.peakQueueDepth, stats.finalQueueDepth);
}

/** Deterministic trace analysis. Unexpected implementation exceptions intentionally propagate. */
export function analyzeSimulatedTrace(rawText) {
  const trace = parseSimulatedTrace(rawText);
  const state = initialState();
  const initialStateSha256 = contentSHA256(state);
  const stats = measurements(trace.commands.length);
  let previous = initialStateSha256;
  let firstAcceptedTick = null;
  const events = trace.commands.map((command, index) => {
    const {reasonCode, effects} = transition(state, command);
    const isAccepted = reasonCode === null;
    if (isAccepted) {
      if (firstAcceptedTick === null) firstAcceptedTick = command.tick;
      measureAccepted(stats, state, command, effects);
      stats.acceptedTickSpan = command.tick - firstAcceptedTick;
    } else stats.refused++;
    const afterStateSha256 = contentSHA256(state);
    const event = {index, command, outcome: isAccepted ? 'accepted' : 'refused',
      classification: isAccepted ? 'synthetic-transition' : 'semantic-model-refusal', reasonCode,
      beforeStateSha256: previous, afterStateSha256, effects};
    previous = afterStateSha256;
    return event;
  });
  const report = {
    schema: SIMULATED_REPORT_SCHEMA, scope: 'synthetic-model-only',
    actionable: false, hardwareAccess: false, hardwareClaimsVerified: false, nativeTiming: false,
    status: stats.refused ? 'simulated-with-refusals' : 'simulated', notice: NOTICE,
    source: {traceId: trace.traceId, provenance: trace.provenance, rawText,
      byteLength: new TextEncoder().encode(rawText).byteLength,
      rawTextSha256: createHash('sha256').update(rawText, 'utf8').digest('hex'), contentSha256: contentSHA256(trace)},
    model: modelIdentity, initialStateSha256, finalStateSha256: previous, finalState: state,
    events, measurements: stats
  };
  return freeze({...report, reportSha256: contentSHA256(report)});
}
