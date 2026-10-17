/** Separate real-binary gate. Absence is a failure, never a skipped/pass claim. */
import assert from 'node:assert/strict';
import {readFile, mkdtemp, writeFile, rm} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {join, resolve, dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {runNativeKernel, prepareNativeRequest, validateNativeResponse, NATIVE_LIMITS, NATIVE_MODEL_REVISION} from '../src/native-kernel.mjs';
import {generateSyntheticTrace, inspectSyntheticTrace} from '../src/offline-fuzz.mjs';
import {contentSHA256} from '../src/content-identity.mjs';
import {nativeSourceIdentity} from '../scripts/build-native-kernel.mjs';
import {reverseObjectKeys, assertReorderedPayload, SUCCESS_CONFIG, successfulTransitionWitnesses, assertSuccessfulTransitions} from './native-parity-witnesses.mjs';
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const args = process.argv.slice(2);
let binaryPath, binarySha256;
if (args.length === 4 && args[0] === '--binary' && args[2] === '--binary-sha256') {
  binaryPath = resolve(args[1]); binarySha256 = args[3];
} else if (args.length === 0) {
  const receipt = JSON.parse(await readFile(join(root, 'native/target/native-build-identity.json'), 'utf8'));
  const {receiptSha256, ...body} = receipt;
  assert.equal(contentSHA256(body), receiptSha256, 'Build receipt changed');
  assert.equal(receipt.schema, 'microgauge-native-build/1');
  assert.equal(receipt.modelRevision, NATIVE_MODEL_REVISION);
  const expectedPath = `native/target/release/microgauge-native${process.platform === 'win32' ? '.exe' : ''}`;
  assert.equal(receipt.binaryPath, expectedPath, 'Build receipt may not select arbitrary files');
  assert.deepEqual(receipt.nativeSource, await nativeSourceIdentity(root), 'Native source differs from the observed build');
  binaryPath = join(root, expectedPath); binarySha256 = receipt.binarySha256;
} else throw new Error('Use no arguments after an explicit build, or --binary PATH --binary-sha256 HASH');
assert.equal(sha(await readFile(binaryPath)), binarySha256, 'Native binary changed');
let checked = 0;
const run = async (operation, input, seed = 1) => {
  const result = await runNativeKernel(operation, input, {binaryPath, binarySha256, seed});
  assert.equal(result.verified, true); assert.equal(result.actionable, false); assert.equal(result.hardwareAccess, false); assert.equal(result.nativeTiming, false);
  checked++; return result;
};
// Golden identity plus deterministic seed coverage, including all uint32 edge values.
const seeds = [0, 1, 42, 0x7fffffff, 0x80000000, 0xffffffff];
let lcg = 0x781234ab;
for (let i = 0; i < 12; i++) {lcg = (Math.imul(lcg, 1664525) + 1013904223) >>> 0; seeds.push(lcg);}
for (const seed of seeds) for (const scenario of ['valid', 'mixed', 'refusal']) {
  const steps = seed % 128 + 1;
  const result = await run('generate', {steps, scenario}, seed);
  assert.equal(result.result, generateSyntheticTrace({seed, steps, scenario}));
  await run('analyze', {rawText: result.result}, seed);
}
const golden = await run('generate', {steps: 24, scenario: 'valid'}, 42);
assert.equal(sha(golden.result), '9bd0b603548f08f6a65e16bb3df77c75c394f669a825904264a2f7dec550e47b');
for (const seed of [0, 1, 42, 0xffffffff]) await run('fuzz', {cases: 20, steps: 24}, seed);
await run('fuzz', {cases: 128, steps: 32}, 0);
await run('fuzz', {cases: 32, steps: 128}, 0xffffffff);
const raw = generateSyntheticTrace({seed: 42, steps: 30, scenario: 'refusal'});
for (const maxOracleCalls of [1, 2, 30, 512]) await run('minimize', {rawText: raw, target: 'refusal:JOB_UNKNOWN', maxOracleCalls});
// Malformed original witnesses remain parser refusals; no invented implementation failures.
const invalid = ['{', '{'.repeat(50), '[]', 'null', '"\\ud800"', '"\\udc00"', '"\\ud800\\udc00"', '{"x":"\\ud800","x":0}',
  raw.replace('"tick":', '"ti\\u0063k":0,"tick":'), raw.replace(/"tick":\d+/, '"tick":-0'), raw.replace(/"tick":\d+/, '"tick":1e999'),
  raw.replace(/"tick":\d+/, '"tick":1.1'), '['.repeat(17) + '0' + ']'.repeat(17), '\ufeff' + raw];
for (const rawText of invalid) {
  await run('analyze', {rawText});
  const target = inspectSyntheticTrace(rawText).signatures[0];
  await run('minimize', {rawText, target, maxOracleCalls: 30});
}
// Explicit transition precedence/caps, snapshot overlap, FIFO, reset and ID-reuse cases.
const alloc = (bufferId, size = 8, tick = 0) => ({op: 'allocate', tick, bufferId, size});
const enqueue = (jobId, sourceId = 'a', destinationId = 'b', sourceOffset = 0, destinationOffset = 0, length = 1, tick = 0) =>
  ({op: 'enqueue', tick, jobId, sourceId, destinationId, sourceOffset, destinationOffset, length});
const complete = (jobId, tick = 0) => ({op: 'complete', tick, jobId});
const write = (bufferId, offset = 0, bytes = [17], tick = 0) => ({op: 'write', tick, bufferId, offset, bytes});
const trace = commands => JSON.stringify({schema: 'microgauge-simulated-interface/1', traceId: 'nativeEdges', provenance: {kind: 'synthetic', generator: 'parity-v1', assertion: 'invented-command-sequence'}, commands});
const edges = [
  [alloc('a', 8, 4), {op: 'reset', tick: 3}, alloc('a', 8, 4)],
  Array.from({length: 9}, (_, i) => alloc(`a${i}`, 1)),
  Array.from({length: 5}, (_, i) => alloc(`a${i}`, 64)),
  [write('unknown'), alloc('a'), write('a', 8), enqueue('j'), alloc('b'), enqueue('j', 'missing'), enqueue('j', 'a', 'missing'), enqueue('j', 'a', 'b', 8), enqueue('j', 'a', 'b', 0, 8)],
  [alloc('a'), alloc('b'), ...Array.from({length: 17}, (_, i) => enqueue(`j${i}`)), complete('j1'), complete('j0'), complete('j0'), enqueue('j0'), complete('missing')],
  [alloc('a'), write('a', 0, [1, 2, 3]), enqueue('j', 'a', 'a', 0, 1, 3), write('a', 0, [99]), complete('j', 7), enqueue('k', 'a', 'a'), {op: 'reset', tick: 8}, alloc('a', 4, 8), enqueue('j', 'a', 'a', 0, 0, 1, 8), complete('j', 9)]
];
const seen = new Set();
for (const commands of edges) {
  const rawText = trace(commands), result = await run('analyze', {rawText});
  result.result.events.filter(e => e.reasonCode).forEach(e => seen.add(e.reasonCode));
  for (const target of inspectSyntheticTrace(rawText).signatures) await run('minimize', {rawText, target, maxOracleCalls: 64});
}
assert.deepEqual([...seen].sort(), ['TICK_REGRESSION','BUFFER_EXISTS','BUFFER_COUNT_LIMIT','BUFFER_BYTES_LIMIT','BUFFER_UNKNOWN','WRITE_OUT_OF_RANGE','JOB_ID_REUSED','SOURCE_UNKNOWN','DESTINATION_UNKNOWN','SOURCE_OUT_OF_RANGE','DESTINATION_OUT_OF_RANGE','QUEUE_LIMIT','JOB_ALREADY_COMPLETED','JOB_UNKNOWN','COMPLETION_OUT_OF_ORDER'].sort());
// Preserve arbitrary grammar-valid negative coverage. These traces may be refusal-dominated;
// they are not evidence of successful enqueue, completion, or cancellation coverage.
const grammarSummary = {commands: 0, accepted: 0, refused: 0, tickRegressions: 0, enqueuedJobs: 0, completedJobs: 0, cancelledJobs: 0};
for (let caseIndex = 0; caseIndex < 24; caseIndex++) {
  const next = () => {lcg = (Math.imul(lcg, 1664525) + 1013904223) >>> 0; return lcg;};
  const commands = Array.from({length: 48}, () => {
    const op = next() % 5, tick = next() % 24, id = `b${next() % 6}`, job = `j${next() % 6}`;
    if (op === 0) return alloc(id, next() % 64 + 1, tick);
    if (op === 1) return write(id, next() % 65, [next() % 256], tick);
    if (op === 2) return enqueue(job, id, `b${next() % 6}`, next() % 65, next() % 65, next() % 64 + 1, tick);
    if (op === 3) return complete(job, tick);
    return {op: 'reset', tick};
  });
  const report = (await run('analyze', {rawText: trace(commands)}, lcg)).result;
  for (const key of Object.keys(grammarSummary)) {
    grammarSummary[key] += key === 'tickRegressions' ? report.events.filter(event => event.reasonCode === 'TICK_REGRESSION').length : report.measurements[key];
  }
}
assert.equal(grammarSummary.commands, 1152);
// A separate finite state-aware corpus requires real accepted transitions and independently
// constructed byte/state expectations, not merely agreement on a stream of refusals.
const successes = successfulTransitionWitnesses();
assert.equal(SUCCESS_CONFIG.modelRevision, NATIVE_MODEL_REVISION);
assert.equal(successes.length, 12);
const successSummary = {commands: 0, accepted: 0, refused: 0, enqueuedJobs: 0, completedJobs: 0, cancelledJobs: 0, resets: 0};
for (const witness of successes) {
  const result = await run('analyze', {rawText: witness.rawText}, witness.seed);
  assert.equal(result.classification, 'accepted');
  assertSuccessfulTransitions(witness, result.result);
  for (const key of Object.keys(successSummary)) successSummary[key] += result.result.measurements[key];
}
assert.deepEqual(successSummary, {commands: 228, accepted: 228, refused: 0, enqueuedJobs: 72, completedJobs: 48, cancelledJobs: 24, resets: 12});
// Start with an entirely accepted witness. A JSON.stringify key-list replacer would
// silently erase nested provenance/command fields and only test INVALID_PROTOCOL.
const reordered = JSON.stringify(reverseObjectKeys(JSON.parse(golden.result)));
assertReorderedPayload(golden.result, reordered);
assert.equal(inspectSyntheticTrace(golden.result).classification, 'accepted');
const reorderedResult = await run('analyze', {rawText: reordered}, 42);
assert.equal(reorderedResult.classification, 'accepted');
assert.equal(reorderedResult.result.status, 'simulated');
assert.equal(reorderedResult.result.measurements.accepted, 24);
assert.equal(reorderedResult.result.measurements.refused, 0);
assert.equal(reorderedResult.result.source.contentSha256, contentSHA256(JSON.parse(golden.result)));
// Raw native negatives exercise its own parser rather than only the Node preflight.
const good = prepareNativeRequest('analyze', {rawText: raw}, 42);
function direct(bytes) {return spawnSync(binaryPath, [], {shell: false, input: bytes, timeout: 10000, maxBuffer: NATIVE_LIMITS.maxResponseBytes, env: {}});}
for (const bytes of [Buffer.from([255]), Buffer.alloc(NATIVE_LIMITS.maxRequestBytes + 1, 32), Buffer.from('{} {}'),
  Buffer.from(JSON.stringify(good).replace('{', '{"schema":"duplicate",')), Buffer.from(JSON.stringify({...good, extra: true})),
  Buffer.from(JSON.stringify({...good, modelRevision: '0'.repeat(64)})), Buffer.from(JSON.stringify({...good, seed: -1})),
  Buffer.from(JSON.stringify({...good, limits: {...NATIVE_LIMITS, maxSteps: 999}})), Buffer.from(JSON.stringify(good).replace('"seed":42', '"seed":-0'))]) {
  const result = direct(bytes);
  assert.equal(result.status, 2, result.stderr?.toString());
  const response = JSON.parse(result.stdout);
  assert.equal(response.outcome, 'input-error'); assert.equal(response.result, null); checked++;
}
const rawOk = direct(Buffer.from(JSON.stringify(good) + '\n'));
assert.equal(rawOk.status, 0); validateNativeResponse(rawOk.stdout, good, rawOk.status); checked++;
// Full CLI generate -> analyze -> fuzz -> minimize -> witness replay using the real binary.
const dir = await mkdtemp(join(tmpdir(), 'microgauge-native-parity-'));
try {
  const cli = join(root, 'src/native-research-cli.mjs');
  const invoke = (operation, ...options) => {
    const result = spawnSync(process.execPath, [cli, operation, ...options, '--binary', binaryPath, '--binary-sha256', binarySha256], {cwd: dir, encoding: 'utf8', timeout: 30000, maxBuffer: NATIVE_LIMITS.maxResponseBytes});
    assert.equal(result.status, 0, result.stderr); checked++; return JSON.parse(result.stdout);
  };
  const generated = invoke('generate', '--seed', '42', '--steps', '30', '--scenario', 'refusal');
  const file = join(dir, 'trace.json'); await writeFile(file, generated.result);
  invoke('analyze', file); invoke('fuzz', '--seed', '42', '--cases', '20', '--steps', '24');
  const reduced = invoke('minimize', file, '--target', 'refusal:JOB_UNKNOWN', '--max-oracle-calls', '100');
  const witness = join(dir, 'witness.json'); await writeFile(witness, reduced.result.minimized.rawText);
  const replay = invoke('analyze', witness); assert.equal(replay.result.events[0].reasonCode, 'JOB_UNKNOWN');
} finally {await rm(dir, {recursive: true, force: true});}
process.stdout.write(`Compiled-native parity passed: ${checked} independent operations/negative cases; binary ${binarySha256}. Synthetic-only; no hardware or timing claims.\n`);
process.stdout.write(`Grammar-valid negative corpus: 24 cases; ${JSON.stringify(grammarSummary)}.\n`);
process.stdout.write(`State-aware successful corpus: ${successes.length} cases; ${JSON.stringify(successSummary)}; model ${SUCCESS_CONFIG.modelRevision}; configuration ${contentSHA256(SUCCESS_CONFIG)}; corpus ${contentSHA256(successes.map(({seed, rawText}) => ({seed, rawText})))}. Finite witnesses, not exhaustive state-space coverage.\n`);
