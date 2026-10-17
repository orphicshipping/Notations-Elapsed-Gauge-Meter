import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp, writeFile, chmod, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {
  NATIVE_LIMITS, NATIVE_MODEL_REVISION, NativeKernelError,
  prepareNativeRequest, validateNativeResponse, runNativeKernel
} from '../src/native-kernel.mjs';
import {generateSyntheticTrace, runOfflineFuzz, minimizeSyntheticTrace} from '../src/offline-fuzz.mjs';
import {analyzeSimulatedTrace} from '../src/simulated-interface.mjs';

const sha = value => createHash('sha256').update(value).digest('hex');
const initialState = () => ({epoch: 0, tick: 0, buffers: [], queue: [], usedJobIds: []});
function inspection(raw) {
  let report;
  try {report = analyzeSimulatedTrace(raw);} catch (error) {
    return {classification: 'expected-parser-rejection', signatures: [`parser:${error.code}:${error.path}`], error: {code: error.code, path: error.path}, analysis: null};
  }
  const doc = JSON.parse(raw);
  const signatures = [...new Set(report.events.filter(e => e.outcome === 'refused').map(e => `refusal:${e.reasonCode}`))];
  return {classification: signatures.length ? 'expected-model-refusal' : 'accepted', signatures, error: null,
    analysis: {initialState: initialState(), finalState: report.finalState, measurements: report.measurements,
      events: report.events.map((event, i) => {
        const {beforeStateSha256, afterStateSha256, ...rest} = event;
        return {...rest, afterState: analyzeSimulatedTrace(JSON.stringify({...doc, commands: doc.commands.slice(0, i + 1)})).finalState};
      })}};
}
function response(request) {
  const {operation, seed, input} = request;
  let result;
  if (operation === 'analyze') result = inspection(input.rawText);
  if (operation === 'generate') {const rawText = generateSyntheticTrace({seed, ...input}); result = {rawText, inspection: inspection(rawText)};}
  if (operation === 'fuzz') {
    const reference = runOfflineFuzz({seed, ...input});
    result = {summary: reference.summary, cases: reference.cases.map(({index, caseSeed, recipe, rawText}) => ({index, caseSeed, recipe, rawText, inspection: inspection(rawText)}))};
  }
  if (operation === 'minimize') {
    const reference = minimizeSyntheticTrace(input.rawText, {target: input.target, maxOracleCalls: input.maxOracleCalls});
    const witness = value => ({rawText: value.rawText, units: value.units, inspection: inspection(value.rawText)});
    result = {target: reference.target, mode: reference.configuration.mode, original: witness(reference.original), minimized: witness(reference.minimized), oracleCalls: reference.oracleCalls,
      attempts: reference.attempts.map(({rawTextSha256, ...rest}) => rest), stoppingReason: reference.stoppingReason, globallyMinimal: false};
  }
  return {schema: 'microgauge-native-response/1', modelRevision: NATIVE_MODEL_REVISION, operation, seed, limits: NATIVE_LIMITS, outcome: 'ok', result, error: null};
}
const raw = generateSyntheticTrace({seed: 42, steps: 12, scenario: 'refusal'});
const request = (operation = 'analyze', input = {rawText: raw}, seed = 42) => prepareNativeRequest(operation, input, seed);
const checkError = (fn, classification) => assert.throws(fn, error => error instanceof NativeKernelError && error.classification === classification);

test('native boundary validates all operations and independently replays every transition', () => {
  const operations = [request(), request('generate', {steps: 12, scenario: 'valid'}), request('fuzz', {cases: 10, steps: 12}),
    request('minimize', {rawText: raw, target: 'refusal:JOB_UNKNOWN', maxOracleCalls: 50}),
    request('minimize', {rawText: '{'.repeat(30), target: 'parser:INVALID_JSON:$', maxOracleCalls: 30})];
  for (const req of operations) {
    const bytes = JSON.stringify(response(req)) + '\n';
    const result = validateNativeResponse(bytes, req, 0);
    assert.equal(result.verified, true);
    assert.equal(result.responseSha256, sha(bytes));
    assert.equal(result.model.contractSha256, NATIVE_MODEL_REVISION);
    assert.equal(result.actionable, false);
    assert.equal(result.hardwareAccess, false);
    assert.equal(result.nativeTiming, false);
  }
});

test('input refusals occur before process execution; malformed trace inspections remain valid results', () => {
  for (const [op, input, seed] of [['shell', {}, 1], ['generate', {steps: 0, scenario: 'valid'}, 1], ['generate', {steps: 1, scenario: 'valid', extra: 1}, 1],
    ['fuzz', {cases: 128, steps: 128}, 1], ['analyze', {rawText: ' '.repeat(65537)}, 1], ['analyze', {rawText: '\ud800'}, 1],
    ['analyze', {rawText: '{}'}, -0], ['analyze', {rawText: '{}'}, 2 ** 32], ['minimize', {rawText: raw, target: 'refusal:BUFFER_UNKNOWN', maxOracleCalls: 30}, 1]]) {
    checkError(() => prepareNativeRequest(op, input, seed), 'input-refusal');
  }
  const req = request('analyze', {rawText: '{'});
  const result = validateNativeResponse(JSON.stringify(response(req)), req, 0);
  assert.equal(result.classification, 'expected-parser-rejection');
});

test('untrusted JSON refuses duplicate decoded keys, deep nesting, nonfinite/unsafe numbers and malformed transport', () => {
  const req = request(), good = JSON.stringify(response(req));
  for (const value of [good.replace('{', '{"schema":"duplicate",'), good.replace('{', '{"sch\\u0065ma":"duplicate",'), '['.repeat(17) + '0' + ']'.repeat(17),
    good + '{}', good.replace('"seed":42', '"seed":1e999'), good.replace('"seed":42', '"seed":9007199254740992'), good.replace('"seed":42', '"seed":-0'),
    good.replace('"seed":42', '"seed":42.5'), '\ufeff' + good, Buffer.from([0xff]), ' '.repeat(NATIVE_LIMITS.maxResponseBytes + 1)]) {
    checkError(() => validateNativeResponse(value, req, 0), 'malformed-native-output');
  }
});

test('exact response identity, keys and nested semantic types fail closed', () => {
  const req = request();
  for (const mutate of [r => {r.extra = 1;}, r => {r.modelRevision = '0'.repeat(64);}, r => {r.schema += 'x';}, r => {r.seed++;}, r => {r.operation = 'fuzz';},
    r => {r.limits.maxSteps++;}, r => {r.result.analysis.finalState.extra = false;}, r => {r.result.analysis.events[0].effects.allocatedBytes = '8';},
    r => {r.result.analysis.events[0].afterState.buffers[0].bytes[0] = 256;}, r => {r.result.analysis.measurements.commands = null;}, r => {r.result.analysis.events[0].command.extra = 1;}]) {
    const value = structuredClone(response(req)); mutate(value);
    assert.throws(() => validateNativeResponse(JSON.stringify(value), req, 0), NativeKernelError);
  }
});

test('native lies cannot pass via plausible final state, changed witnesses, signatures, counts or target', () => {
  const req = request();
  for (const mutate of [r => {r.result.analysis.events[0].afterState.buffers[0].bytes[0] = 1;}, r => {r.result.signatures = [];}, r => {r.result.analysis.measurements.writtenBytes++;}, r => {r.result.analysis.events.pop();}]) {
    const value = structuredClone(response(req)); mutate(value);
    checkError(() => validateNativeResponse(JSON.stringify(value), req, 0), 'native-mismatch');
  }
  const fuzz = request('fuzz', {cases: 10, steps: 6});
  const liedFuzz = response(fuzz); liedFuzz.result.cases[0].rawText += ' ';
  checkError(() => validateNativeResponse(JSON.stringify(liedFuzz), fuzz, 0), 'native-mismatch');
  const min = request('minimize', {rawText: raw, target: 'refusal:JOB_UNKNOWN', maxOracleCalls: 30});
  for (const mutate of [r => {r.result.target = 'refusal:BUFFER_UNKNOWN';}, r => {r.result.minimized.rawText = generateSyntheticTrace({steps: 1, scenario: 'valid'});}, r => {r.result.attempts[0].matchedTarget = !r.result.attempts[0].matchedTarget;}]) {
    const value = structuredClone(response(min)); mutate(value);
    checkError(() => validateNativeResponse(JSON.stringify(value), min, 0), 'native-mismatch');
  }
});

test('native rejection, model fault, exit mismatch and unexpected process failure are distinct', () => {
  const req = request();
  const failure = {...response(req), outcome: 'input-error', result: null, error: {code: 'INVALID_REQUEST', path: '$'}, operation: null, seed: null};
  checkError(() => validateNativeResponse(JSON.stringify(failure), req, 2), 'native-input-rejection');
  checkError(() => validateNativeResponse(JSON.stringify({...failure, outcome: 'model-fault', error: {code: 'INTERNAL_FAULT', path: '$'}}), req, 3), 'native-model-fault');
  checkError(() => validateNativeResponse(JSON.stringify(response(req)), req, 2), 'native-unexpected-failure');
  checkError(() => validateNativeResponse(JSON.stringify({...failure, error: {code: 'pretend', path: '$'}}), req, 2), 'malformed-native-output');
});

async function fakeBinary(t, script) {
  const dir = await mkdtemp(join(tmpdir(), 'microgauge-native-fake-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const binaryPath = join(dir, 'reviewed-fake-binary');
  const bytes = `#!${process.execPath}\n${script}\n`;
  await writeFile(binaryPath, bytes); await chmod(binaryPath, 0o700);
  return {binaryPath, binarySha256: sha(bytes)};
}
test('explicit process boundary records byte identities without native dependencies', async t => {
  const req = request(), output = JSON.stringify(response(req)) + '\n';
  const binary = await fakeBinary(t, `process.stdin.resume();process.stdin.on('end',()=>process.stdout.write(${JSON.stringify(output)}));`);
  const result = await runNativeKernel('analyze', {rawText: raw}, {...binary, seed: 42});
  assert.equal(result.native.binarySha256, binary.binarySha256);
  assert.equal(result.native.responseSha256, sha(output));
  assert.equal(result.native.requestSha256, sha(JSON.stringify(req) + '\n'));
  assert.equal(result.native.requestBytes, Buffer.byteLength(JSON.stringify(req) + '\n'));
  assert.match(result.native.nodeSourceSha256, /^[a-f0-9]{64}$/);
  assert.equal(result.classification, 'expected-model-refusal');
  assert.equal(result.result.source.rawText, raw);
  await assert.rejects(runNativeKernel('analyze', {rawText: raw}, {...binary, binarySha256: '0'.repeat(64)}), e => e.classification === 'input-refusal');
});

test('process limits enforce timeout, stderr cap, exit and malformed UTF-8 distinctly', async t => {
  const fixtures = [
    ['setInterval(()=>{},1000);', {timeoutMs: 30}, 'native-timeout'],
    ["process.stderr.write('x'.repeat(70000));", {}, 'native-output-limit'],
    ['process.exit(9);', {}, 'native-unexpected-failure'],
    ['process.stdout.write(Buffer.from([255]));', {}, 'malformed-native-output']
  ];
  for (const [script, options, classification] of fixtures) {
    const binary = await fakeBinary(t, script);
    await assert.rejects(runNativeKernel('analyze', {rawText: raw}, {...binary, ...options}), e => e.classification === classification, classification);
  }
});

test('native CLI requires explicit pinned binary and never loads caller scripts/plugins', () => {
  const cli = fileURLToPath(new URL('../src/native-research-cli.mjs', import.meta.url));
  for (const args of [['generate'], ['generate', '--binary', 'relative'], ['generate', '--eval', 'anything'], ['fuzz', '--plugin', 'anything']]) {
    const r = spawnSync(process.execPath, [cli, ...args], {encoding: 'utf8', timeout: 10000});
    assert.equal(r.status, 1); assert.equal(r.stdout, ''); assert.match(r.stderr, /input-refusal/);
  }
  const help = spawnSync(process.execPath, [cli, '--help'], {encoding: 'utf8', timeout: 10000});
  assert.equal(help.status, 0); assert.match(help.stdout, /not an OS sandbox/);
});


test('timeout settles even when a descendant retains inherited output pipes', async t => {
  const binary = await fakeBinary(t, `const {spawn}=require('node:child_process');spawn(${JSON.stringify(process.execPath)},['-e','setTimeout(()=>{},1200)'],{stdio:['ignore',1,2]});setInterval(()=>{},1000);`);
  const started = performance.now();
  await assert.rejects(runNativeKernel('analyze', {rawText: raw}, {...binary, timeoutMs: 100}), e => e.classification === 'native-timeout');
  assert.ok(performance.now() - started < 900, 'Deadline must not wait for descendant pipe closure');
});


test('unexpected reference TypeErrors remain unexpected failures, never caller input refusals', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'microgauge-native-loader-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const moduleURL = new URL('../src/offline-fuzz.mjs', import.meta.url).href;
  const loader = join(dir, 'test-only-loader.mjs');
  const replacement = `export * from ${JSON.stringify(moduleURL + '?unmodified')};export function generateSyntheticTrace(){throw new TypeError('test-only reference fault');}`;
  await writeFile(loader, `export async function load(url,context,nextLoad){if(url===${JSON.stringify(moduleURL)})return {format:'module',shortCircuit:true,source:${JSON.stringify(replacement)}};return nextLoad(url,context);}`);
  const cli = fileURLToPath(new URL('../src/native-research-cli.mjs', import.meta.url));
  const result = spawnSync(process.execPath, ['--no-warnings','--experimental-loader',pathToFileURL(loader).href,cli,'generate','--binary','/never-launched','--binary-sha256','0'.repeat(64)], {encoding:'utf8',timeout:10000});
  assert.equal(result.status, 2); assert.equal(result.stdout, '');
  assert.match(result.stderr, /unexpected-code-failure: test-only reference fault/);
  assert.doesNotMatch(result.stderr, /input-refusal/);
});

test('all native CLI success paths run with Node-only fake boundary outputs', async t => {
  const requests = {generate: request('generate', {steps: 12, scenario: 'valid'}), analyze: request(), fuzz: request('fuzz', {cases: 10, steps: 6}),
    minimize: request('minimize', {rawText: raw, target: 'refusal:JOB_UNKNOWN', maxOracleCalls: 30})};
  const outputs = Object.fromEntries(Object.entries(requests).map(([op, req]) => [op, JSON.stringify(response(req)) + '\n']));
  const binary = await fakeBinary(t, `let raw='';process.stdin.on('data',b=>raw+=b);process.stdin.on('end',()=>process.stdout.write(${JSON.stringify(outputs)}[JSON.parse(raw).operation]));`);
  const dir = await mkdtemp(join(tmpdir(), 'microgauge-native-cli-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const input = join(dir, 'trace.json'); await writeFile(input, raw);
  const cli = fileURLToPath(new URL('../src/native-research-cli.mjs', import.meta.url));
  for (const args of [['generate','--steps','12','--scenario','valid'],['analyze',input],['fuzz','--cases','10','--steps','6'],['minimize',input,'--target','refusal:JOB_UNKNOWN','--max-oracle-calls','30']]) {
    const result = spawnSync(process.execPath, [cli,...args,'--seed','42','--binary',binary.binaryPath,'--binary-sha256',binary.binarySha256], {encoding:'utf8',timeout:10000,maxBuffer:1048576});
    assert.equal(result.status, 0, result.stderr); assert.equal(JSON.parse(result.stdout).verified, true);
  }
});
