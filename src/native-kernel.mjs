/** Optional reviewed executable boundary. This is not an OS sandbox or a hardware interface. */
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {open, lstat} from 'node:fs/promises';
import {constants} from 'node:fs';
import {isAbsolute, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {canonicalJSON, contentSHA256} from './content-identity.mjs';
import {analyzeSimulatedTrace, SIMULATED_MODEL, SyntheticTraceInputError} from './simulated-interface.mjs';
import {generateSyntheticTrace, inspectSyntheticTrace, runOfflineFuzz, minimizeSyntheticTrace, OfflineHarnessInputError} from './offline-fuzz.mjs';

const freeze = value => {
  if (value && typeof value === 'object') {Object.values(value).forEach(freeze); Object.freeze(value);}
  return value;
};
export const NATIVE_MODEL_REVISION = '9a1756392b8bb821da774b02c91e9dfc1bdb68b0f22be7b975174363b25bb7e5';
export const NATIVE_LIMITS = freeze({maxRequestBytes: 1048576, maxResponseBytes: 67108864, maxTraceBytes: 65536,
  maxSteps: 128, maxCases: 128, maxCaseSteps: 4096, maxOracleCalls: 512, maxOracleCommandWork: 65536});
const MAX_BINARY_BYTES = 67108864, MAX_STDERR_BYTES = 65536;
const INITIAL = freeze({epoch: 0, tick: 0, buffers: [], queue: [], usedJobIds: []});
const MODEL = freeze({id: SIMULATED_MODEL.id, contractSha256: NATIVE_MODEL_REVISION});
const sha = value => createHash('sha256').update(value).digest('hex');
export class NativeKernelError extends Error {
  constructor(classification, message) {super(message); this.name = 'NativeKernelError'; this.classification = classification;}
}
const fail = (classification, message) => {throw new NativeKernelError(classification, message);};
function requireValue(condition, classification, message) {if (!condition) fail(classification, message);}
function exact(value, keys, classification, path) {
  requireValue(value !== null && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k)), classification, `${path}: expected exactly the documented object members`);
}
function finiteJSON(value, classification, path = '$') {
  if (typeof value === 'number') requireValue(Number.isSafeInteger(value) && !Object.is(value, -0), classification, `${path}: expected safe finite integers; negative zero refused`);
  if (typeof value === 'string') requireValue(value.isWellFormed(), classification, `${path}: native transport requires well-formed Unicode scalar strings`);
  if (value && typeof value === 'object') for (const [key, child] of Object.entries(value)) {
    requireValue(key.isWellFormed(), classification, `${path}: malformed Unicode member name`);
    finiteJSON(child, classification, `${path}.${key}`);
  }
}
function rawTextBound(raw) {
  requireValue(typeof raw === 'string' && raw.length <= NATIVE_LIMITS.maxTraceBytes && Buffer.byteLength(raw) <= NATIVE_LIMITS.maxTraceBytes,
    'input-refusal', 'Raw trace must be text of at most 65536 UTF-8 bytes and UTF-16 units');
}
function reference(request) {
  const {operation, seed, input} = request;
  if (operation === 'generate') return generateSyntheticTrace({seed, ...input});
  if (operation === 'fuzz') return runOfflineFuzz({seed, ...input});
  if (operation === 'minimize') return minimizeSyntheticTrace(input.rawText, {target: input.target, maxOracleCalls: input.maxOracleCalls});
  try {return analyzeSimulatedTrace(input.rawText);} catch (error) {
    if (error instanceof SyntheticTraceInputError) return inspectSyntheticTrace(input.rawText);
    throw error;
  }
}
/** Native-only Unicode restrictions never change the existing Node/scientific APIs. */
export function prepareNativeRequest(operation, input, seed = 1) {
  // Only JSON-shape failures here are input errors; unexpected reference exceptions propagate.
  try {canonicalJSON(input);} catch (error) {fail('input-refusal', error.message);}
  try {
    requireValue(contentSHA256(SIMULATED_MODEL) === NATIVE_MODEL_REVISION, 'input-refusal', 'Node model revision differs from the pinned native contract');
    requireValue(['analyze', 'generate', 'fuzz', 'minimize'].includes(operation), 'input-refusal', 'Unsupported native operation');
    requireValue(Number.isSafeInteger(seed) && !Object.is(seed, -0) && seed >= 0 && seed <= 0xffffffff, 'input-refusal', 'seed must be uint32');
    const fields = {analyze: ['rawText'], generate: ['steps', 'scenario'], fuzz: ['cases', 'steps'], minimize: ['rawText', 'target', 'maxOracleCalls']};
    exact(input, fields[operation], 'input-refusal', '$.input');
    finiteJSON(input, 'input-refusal');
    if (Object.hasOwn(input, 'rawText')) rawTextBound(input.rawText);
    const request = {schema: 'microgauge-native-request/1', modelRevision: NATIVE_MODEL_REVISION, operation, seed, limits: NATIVE_LIMITS, input: JSON.parse(JSON.stringify(input))};
    reference(request); // Validate all configuration and target availability using the independent Node implementation.
    requireValue(Buffer.byteLength(JSON.stringify(request) + '\n') <= NATIVE_LIMITS.maxRequestBytes, 'input-refusal', 'Native request byte limit exceeded');
    return freeze(request);
  } catch (error) {
    if (error instanceof NativeKernelError) throw error;
    if (error instanceof OfflineHarnessInputError || error instanceof SyntheticTraceInputError) fail('input-refusal', error.message);
    throw error;
  }
}

/** Separate bounded duplicate/depth scanner; scientific parseDocument remains untouched. */
function parseResponse(raw) {
  const bad = 'malformed-native-output';
  requireValue(typeof raw === 'string' || Buffer.isBuffer(raw) || raw instanceof Uint8Array, bad, 'Native response must be UTF-8 bytes or text');
  const byteLength = typeof raw === 'string' ? Buffer.byteLength(raw) : raw.byteLength;
  requireValue(byteLength <= NATIVE_LIMITS.maxResponseBytes, bad, 'Native response byte limit exceeded');
  let text;
  try {text = typeof raw === 'string' ? raw : new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(raw);} catch {fail(bad, 'Native response is not valid UTF-8');}
  requireValue(text.isWellFormed(), bad, 'Native response contains non-scalar Unicode');
  const scopes = [];
  try {
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '{' || c === '[') {scopes.push(c === '{' ? new Set() : null); requireValue(scopes.length <= 16, bad, 'Native response nesting limit exceeded');}
      else if (c === '}' || c === ']') scopes.pop();
      else if (c === '"') {
        const start = i;
        for (i++; i < text.length; i++) {if (text[i] === '\\') i++; else if (text[i] === '"') break;}
        let next = i + 1;
        while (next < text.length && /\s/.test(text[next])) next++;
        if (text[next] === ':') {
          const key = JSON.parse(text.slice(start, i + 1)), names = scopes.at(-1);
          requireValue(names instanceof Set && !names.has(key), bad, 'Native response has duplicate decoded object members');
          names.add(key);
        }
      }
    }
    const value = JSON.parse(text);
    finiteJSON(value, bad);
    return {value, text, byteLength};
  } catch (error) {
    if (error instanceof NativeKernelError) throw error;
    if (error instanceof SyntaxError) fail(bad, 'Native response is malformed JSON');
    throw error;
  }
}
/** Match exact keys and JSON types before comparing semantic values. */
function compare(actual, expected, path) {
  const bad = 'malformed-native-output', mismatch = 'native-mismatch';
  if (expected === null) {requireValue(actual === null, bad, `${path}: expected null`); return;}
  requireValue(typeof actual === typeof expected && actual !== null, bad, `${path}: wrong JSON type`);
  if (Array.isArray(expected)) {
    requireValue(Array.isArray(actual), bad, `${path}: expected array`);
    requireValue(actual.length === expected.length, mismatch, `${path}: array length differs from Node replay`);
    expected.forEach((value, i) => compare(actual[i], value, `${path}[${i}]`));
  } else if (typeof expected === 'object') {
    exact(actual, Object.keys(expected), bad, path);
    for (const [key, value] of Object.entries(expected)) compare(actual[key], value, `${path}.${key}`);
  } else requireValue(actual === expected, mismatch, `${path}: value differs from Node replay`);
}
function state(value, path) {
  const bad = 'malformed-native-output';
  exact(value, ['epoch', 'tick', 'buffers', 'queue', 'usedJobIds'], bad, path);
  const integer = (v, max) => Number.isSafeInteger(v) && v >= 0 && v <= max && !Object.is(v, -0);
  const id = v => typeof v === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(v);
  const bytes = v => Array.isArray(v) && v.length <= 64 && v.every(b => integer(b, 255));
  requireValue(integer(value.epoch, 128) && integer(value.tick, 1000000000), bad, `${path}: invalid state counters`);
  requireValue(Array.isArray(value.buffers) && value.buffers.length <= 8 && Array.isArray(value.queue) && value.queue.length <= 16 &&
    Array.isArray(value.usedJobIds) && value.usedJobIds.length <= 128 && value.usedJobIds.every(id), bad, `${path}: invalid state collections`);
  for (const buffer of value.buffers) {
    exact(buffer, ['bufferId', 'bytes'], bad, `${path}.buffers`);
    requireValue(id(buffer.bufferId) && bytes(buffer.bytes) && buffer.bytes.length > 0, bad, `${path}: invalid buffer`);
  }
  requireValue(value.buffers.reduce((n, b) => n + b.bytes.length, 0) <= 256, bad, `${path}: excessive buffer memory`);
  for (const job of value.queue) {
    exact(job, ['jobId', 'sourceId', 'destinationId', 'sourceOffset', 'destinationOffset', 'length', 'submittedTick', 'bytes'], bad, `${path}.queue`);
    requireValue(id(job.jobId) && id(job.sourceId) && id(job.destinationId) && integer(job.sourceOffset, 64) && integer(job.destinationOffset, 64) &&
      integer(job.length, 64) && job.length > 0 && integer(job.submittedTick, 1000000000) && bytes(job.bytes) && job.bytes.length === job.length, bad, `${path}: invalid queued snapshot`);
  }
}
function inspection(actual, raw, path) {
  const bad = 'malformed-native-output';
  exact(actual, ['classification', 'signatures', 'error', 'analysis'], bad, path);
  const inspected = inspectSyntheticTrace(raw);
  compare(actual.classification, inspected.classification, `${path}.classification`);
  compare(actual.signatures, inspected.signatures, `${path}.signatures`);
  if (inspected.classification === 'expected-parser-rejection') {
    compare(actual.error, {code: inspected.error.code, path: inspected.error.path}, `${path}.error`);
    compare(actual.analysis, null, `${path}.analysis`); return;
  }
  compare(actual.error, null, `${path}.error`);
  const report = analyzeSimulatedTrace(raw), a = actual.analysis;
  exact(a, ['initialState', 'finalState', 'events', 'measurements'], bad, `${path}.analysis`);
  compare(a.initialState, INITIAL, `${path}.analysis.initialState`);
  state(a.finalState, `${path}.analysis.finalState`);
  compare(a.finalState, report.finalState, `${path}.analysis.finalState`);
  compare(a.measurements, report.measurements, `${path}.analysis.measurements`);
  requireValue(Array.isArray(a.events), bad, `${path}.analysis.events: expected array`);
  requireValue(a.events.length === report.events.length, 'native-mismatch', `${path}: event count differs from Node replay`);
  a.events.forEach((event, index) => {
    exact(event, ['index', 'command', 'outcome', 'classification', 'reasonCode', 'effects', 'afterState'], bad, `${path}.events[${index}]`);
    const {beforeStateSha256, afterStateSha256, ...expected} = report.events[index];
    const {afterState, ...semantics} = event;
    compare(semantics, expected, `${path}.events[${index}]`);
    state(afterState, `${path}.events[${index}].afterState`);
    requireValue(contentSHA256(afterState) === afterStateSha256, 'native-mismatch', `${path}.events[${index}]: state differs from independent Node replay`);
  });
}
function operationResult(actual, request, expected) {
  const {operation, seed, input} = request, bad = 'malformed-native-output';
  if (operation === 'analyze') {inspection(actual, input.rawText, '$.result'); return;}
  if (operation === 'generate') {
    exact(actual, ['rawText', 'inspection'], bad, '$.result');
    compare(actual.rawText, expected, '$.result.rawText'); inspection(actual.inspection, expected, '$.result.inspection'); return;
  }
  if (operation === 'fuzz') {
    exact(actual, ['cases', 'summary'], bad, '$.result'); compare(actual.summary, expected.summary, '$.result.summary');
    requireValue(Array.isArray(actual.cases), bad, '$.result.cases: expected array');
    requireValue(actual.cases.length === expected.cases.length, 'native-mismatch', 'Fuzz case count differs');
    actual.cases.forEach((entry, i) => {
      exact(entry, ['index', 'caseSeed', 'recipe', 'rawText', 'inspection'], bad, `$.result.cases[${i}]`);
      const reference = expected.cases[i];
      for (const key of ['index', 'caseSeed', 'recipe', 'rawText']) compare(entry[key], reference[key], `$.result.cases[${i}].${key}`);
      inspection(entry.inspection, reference.rawText, `$.result.cases[${i}].inspection`);
    }); return;
  }
  exact(actual, ['target', 'mode', 'original', 'minimized', 'oracleCalls', 'attempts', 'stoppingReason', 'globallyMinimal'], bad, '$.result');
  for (const key of ['target', 'oracleCalls', 'stoppingReason', 'globallyMinimal']) compare(actual[key], expected[key], `$.result.${key}`);
  compare(actual.mode, expected.configuration.mode, '$.result.mode');
  for (const key of ['original', 'minimized']) {
    exact(actual[key], ['rawText', 'units', 'inspection'], bad, `$.result.${key}`);
    compare(actual[key].rawText, expected[key].rawText, `$.result.${key}.rawText`);
    compare(actual[key].units, expected[key].units, `$.result.${key}.units`);
    inspection(actual[key].inspection, expected[key].rawText, `$.result.${key}.inspection`);
    requireValue(inspectSyntheticTrace(actual[key].rawText).signatures.includes(input.target), 'native-mismatch', 'Minimizer lost the explicit target');
  }
  compare(actual.attempts, expected.attempts.map(({rawTextSha256, ...entry}) => entry), '$.result.attempts');
}
/** Validated native results never replace Node-owned provenance or independent reports. */
export function validateNativeResponse(raw, request, exitCode = 0) {
  exact(request, ['schema', 'modelRevision', 'operation', 'seed', 'limits', 'input'], 'input-refusal', '$request');
  const prepared = prepareNativeRequest(request.operation, request.input, request.seed);
  requireValue(canonicalJSON(request) === canonicalJSON(prepared), 'input-refusal', 'Request identity does not match this protocol');
  const parsed = parseResponse(raw), r = parsed.value, bad = 'malformed-native-output';
  exact(r, ['schema', 'modelRevision', 'operation', 'seed', 'limits', 'outcome', 'result', 'error'], bad, '$');
  requireValue(r.schema === 'microgauge-native-response/1' && r.modelRevision === NATIVE_MODEL_REVISION && canonicalJSON(r.limits) === canonicalJSON(NATIVE_LIMITS), bad, 'Native protocol/model/limit identity mismatch');
  requireValue(['ok', 'input-error', 'model-fault'].includes(r.outcome), bad, 'Unknown native outcome');
  if (r.outcome !== 'ok') {
    requireValue((r.operation === null && r.seed === null) || (r.operation === request.operation && r.seed === request.seed), bad, 'Failure response identity mismatch');
    requireValue(r.result === null, bad, 'Failure result must be null'); exact(r.error, ['code', 'path'], bad, '$.error');
    const codes = r.outcome === 'input-error' ? ['INVALID_REQUEST', 'REQUEST_LIMIT', 'INVALID_JSON', 'INVALID_UTF8'] : ['INTERNAL_FAULT', 'RESPONSE_LIMIT'];
    requireValue(codes.includes(r.error.code) && typeof r.error.path === 'string' && r.error.path.length <= 256 && /^\$(?:[.\[\]A-Za-z0-9_-])*$/.test(r.error.path), bad, 'Invalid failure code/path');
    requireValue(exitCode === (r.outcome === 'input-error' ? 2 : 3), 'native-unexpected-failure', 'Native outcome and exit code disagree');
    fail(r.outcome === 'input-error' ? 'native-input-rejection' : 'native-model-fault', `Native ${r.error.code} at ${r.error.path}`);
  }
  requireValue(exitCode === 0, 'native-unexpected-failure', 'Successful native output had nonzero exit code');
  requireValue(r.operation === request.operation && r.seed === request.seed && r.error === null, bad, 'Native response request identity mismatch');
  const expected = reference(request);
  operationResult(r.result, request, expected);
  const classification = request.operation === 'analyze' ? r.result.classification : request.operation === 'generate' ? r.result.inspection.classification : request.operation === 'minimize' ? expected.classification : 'verified-fuzz';
  return freeze({verified: true, scope: 'synthetic-model-only', actionable: false, hardwareAccess: false, hardwareClaimsVerified: false, nativeTiming: false,
    model: MODEL, classification, result: expected, responseSha256: sha(typeof raw === 'string' ? Buffer.from(raw) : raw), responseBytes: parsed.byteLength});
}

async function boundedFile(path, limit, classification) {
  let file;
  try {
    const entry = await lstat(path);
    requireValue(entry.isFile() && !entry.isSymbolicLink(), classification, 'Explicit path must be a regular file, not a symlink');
    file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK | (constants.O_NOFOLLOW || 0));
    const info = await file.stat();
    requireValue(info.isFile() && info.size <= limit, classification, 'File is not regular or exceeds the byte limit');
    const chunks = []; let total = 0;
    while (true) {
      const buffer = Buffer.alloc(Math.min(65536, limit + 1 - total));
      const {bytesRead} = await file.read(buffer, 0, buffer.length, null);
      if (!bytesRead) break; total += bytesRead;
      requireValue(total <= limit, classification, 'File grew beyond its byte limit'); chunks.push(buffer.subarray(0, bytesRead));
    }
    return {bytes: Buffer.concat(chunks, total), info};
  } catch (error) {
    if (error instanceof NativeKernelError) throw error;
    if (typeof error?.code === 'string' && typeof error?.syscall === 'string') fail(classification, 'Unable to read the explicit regular file');
    throw error;
  } finally {await file?.close();}
}
export async function readNativeTraceFile(path) {
  requireValue(typeof path === 'string' && path.length > 0, 'input-refusal', 'An explicit trace file is required');
  const {bytes} = await boundedFile(path, NATIVE_LIMITS.maxTraceBytes, 'input-refusal');
  try {return new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(bytes);} catch {fail('input-refusal', 'Trace file must be valid UTF-8');}
}
async function nodeSourceIdentity() {
  const names = ['native-kernel.mjs', 'simulated-interface.mjs', 'offline-fuzz.mjs', 'content-identity.mjs', 'canonical-json.mjs', 'evidence.mjs', 'procedure.mjs'];
  const files = [];
  for (const name of names) {
    const {bytes} = await boundedFile(fileURLToPath(new URL(name, import.meta.url)), 1048576, 'native-unexpected-failure');
    files.push({path: `src/${name}`, byteLength: bytes.length, sha256: sha(bytes)});
  }
  return {files, sha256: contentSHA256(files)};
}
function execute(binaryPath, requestBytes, timeoutMs) {
  return new Promise((resolve, reject) => {
    const child = spawn(binaryPath, [], {shell: false, cwd: dirname(binaryPath), env: {}, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe']});
    let outputBytes = 0, stderrBytes = 0, settled = false;
    const output = [], diagnostics = [];
    const stop = (classification, message) => {
      if (settled) return;
      settled = true; clearTimeout(timer);
      child.kill('SIGKILL');
      // Descendants can retain pipe handles. Do not wait for close to enforce the caller deadline.
      child.stdin.destroy(); child.stdout.destroy(); child.stderr.destroy(); child.unref();
      reject(new NativeKernelError(classification, message));
    };
    const timer = setTimeout(() => stop('native-timeout', 'Native process exceeded its explicit timeout'), timeoutMs);
    child.stdout.on('data', chunk => {
      if (settled) return;
      outputBytes += chunk.length;
      if (outputBytes > NATIVE_LIMITS.maxResponseBytes) stop('native-output-limit', 'Native stdout limit exceeded');
      else output.push(chunk);
    });
    child.stderr.on('data', chunk => {
      if (settled) return;
      stderrBytes += chunk.length;
      if (stderrBytes > MAX_STDERR_BYTES) stop('native-output-limit', 'Native stderr limit exceeded');
      else diagnostics.push(chunk);
    });
    child.on('error', () => stop('native-unexpected-failure', 'Unable to launch the explicit native binary'));
    child.stdin.on('error', error => {if (error.code !== 'EPIPE') stop('native-unexpected-failure', 'Native stdin failed');});
    child.on('close', (exitCode, signal) => {
      if (settled) return;
      settled = true; clearTimeout(timer);
      if (signal || ![0, 2, 3].includes(exitCode)) return reject(new NativeKernelError('native-unexpected-failure', 'Native process exited unexpectedly'));
      resolve({bytes: Buffer.concat(output, outputBytes), stderrSha256: sha(Buffer.concat(diagnostics, stderrBytes)), stderrBytes, exitCode});
    });
    child.stdin.end(requestBytes);
  });
}
/** Explicit pinned executable only: no shell, caller arguments, loader, plugin, download or installation route. */
export async function runNativeKernel(operation, input, options) {
  try {canonicalJSON(options);} catch (error) {fail('input-refusal', error.message);}
  requireValue(options && !Array.isArray(options) && Object.keys(options).every(k => ['binaryPath', 'binarySha256', 'seed', 'timeoutMs'].includes(k)), 'input-refusal', 'Unsupported native process options');
  const {binaryPath, binarySha256, seed = 1, timeoutMs = 30000} = options;
  requireValue(typeof binaryPath === 'string' && isAbsolute(binaryPath) && !binaryPath.includes('\0'), 'input-refusal', 'An explicit absolute reviewed binary path is required');
  requireValue(typeof binarySha256 === 'string' && /^[a-f0-9]{64}$/.test(binarySha256), 'input-refusal', 'An explicit reviewed binary SHA-256 is required');
  requireValue(Number.isSafeInteger(timeoutMs) && timeoutMs >= 1 && timeoutMs <= 120000, 'input-refusal', 'Timeout must be 1..120000 milliseconds');
  const request = prepareNativeRequest(operation, input, seed), requestBytes = Buffer.from(JSON.stringify(request) + '\n');
  const before = await boundedFile(binaryPath, MAX_BINARY_BYTES, 'input-refusal');
  requireValue(sha(before.bytes) === binarySha256, 'input-refusal', 'Reviewed binary SHA-256 does not match the explicit file');
  const source = await nodeSourceIdentity();
  const execution = await execute(binaryPath, requestBytes, timeoutMs);
  const after = await boundedFile(binaryPath, MAX_BINARY_BYTES, 'native-unexpected-failure');
  requireValue(sha(after.bytes) === binarySha256 && before.info.dev === after.info.dev && before.info.ino === after.info.ino, 'native-unexpected-failure', 'Binary identity changed during execution');
  const validated = validateNativeResponse(execution.bytes, request, execution.exitCode);
  const {responseSha256, responseBytes, ...body} = validated;
  return freeze({schema: 'microgauge-native-verification/1', ...body, native: {protocol: 'microgauge-native-request/1', request,
    requestSha256: sha(requestBytes), requestBytes: requestBytes.length, responseSha256, responseBytes, binarySha256, binaryBytes: before.bytes.length,
    nodeSourceSha256: source.sha256, nodeSourceFiles: source.files, exitCode: execution.exitCode, stderrSha256: execution.stderrSha256, stderrBytes: execution.stderrBytes, timeoutMs},
    notice: 'Optional synthetic software tooling only. Every native result was compared with independent Node replay. Hashes identify bytes; they do not authenticate a binary, attest execution, prove model correctness or qualify hardware. Process limits are not an OS sandbox.'});
}
