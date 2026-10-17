import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, writeFileSync, readFileSync, readdirSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';

const cli = fileURLToPath(new URL('../src/research-study-cli.mjs', import.meta.url));
const modelCLI = fileURLToPath(new URL('../src/offline-research-cli.mjs', import.meta.url));
const run = (args, cwd, nodeArgs = []) => spawnSync(process.execPath, [...nodeArgs, cli, ...args],
  {encoding: 'utf8', timeout: 10000, maxBuffer: 2 * 1024 * 1024, cwd});
const hash = value => createHash('sha256').update(value).digest('hex');
const temporary = action => {
  const dir = mkdtempSync(join(tmpdir(), 'elapsed meter study '));
  try {action(dir);} finally {rmSync(dir, {recursive: true});}
};

test('research CLI generates proposed experiments, validates/analyzes exact bytes, and emits replayable synthetic traces', () => temporary(dir => {
  const args = ['generate', '--seed', '7', '--count', '4'];
  const generated = run(args, dir);
  assert.equal(generated.status, 0, generated.stderr);
  assert.equal(generated.stderr, '');
  assert.equal(run(args, dir).stdout, generated.stdout);
  const document = JSON.parse(generated.stdout);
  assert.equal(document.schema, 'microgauge-research-study/1');
  assert.equal(document.candidates.length, 4);
  assert.deepEqual(document.observations, []);
  assert(document.candidates.every(c => c.kind === 'proposal' && c.resourceId === null && c.workloadId === null));
  const input = join(dir, 'proposed study.json');
  writeFileSync(input, generated.stdout);
  const valid = run(['validate', input], dir);
  assert.equal(valid.status, 0, valid.stderr);
  const validation = JSON.parse(valid.stdout);
  assert.equal(validation.status, 'valid');
  assert.equal(validation.provenanceVerified, false);
  assert.equal(validation.rawTextSha256, hash(generated.stdout));
  const analyzed = run(['analyze', input], dir);
  assert.equal(analyzed.status, 0, analyzed.stderr);
  const report = JSON.parse(analyzed.stdout);
  assert.equal(report.source.rawText, generated.stdout);
  assert.equal(report.source.rawTextSha256, hash(generated.stdout));
  assert.equal(report.source.contentSha256, validation.contentSha256);
  assert.equal(report.hardwareAccess, false);
  assert.equal(report.optimizationClaimsVerified, false);
  assert.deepEqual(report.comparison, {status: 'refused', reasonCode: 'COMPARISON_NOT_SUPPORTED'});
  const trace = run(['trace', input, '--candidate', 'candidate1'], dir);
  assert.equal(trace.status, 0, trace.stderr);
  assert.equal(run(['trace', input, '--candidate', 'candidate1'], dir).stdout, trace.stdout);
  assert.equal(JSON.parse(trace.stdout).provenance.kind, 'synthetic');
  const tracePath = join(dir, 'invented trace.json');
  writeFileSync(tracePath, trace.stdout);
  const replay = spawnSync(process.execPath, [modelCLI, 'analyze', tracePath], {cwd: dir, encoding: 'utf8', timeout: 10000, maxBuffer: 2 * 1024 * 1024});
  assert.equal(replay.status, 0, replay.stderr);
  const model = JSON.parse(replay.stdout);
  assert.equal(model.hardwareAccess, false);
  assert.equal(model.nativeTiming, false);
  assert.equal(model.measurements.commands, document.candidates[0].syntheticTrace.steps);
  assert.equal(readFileSync(input, 'utf8'), generated.stdout);
  assert.deepEqual(readdirSync(dir).sort(), ['invented trace.json', 'proposed study.json']);
}));

test('research CLI synthetic arithmetic remains labelled and successful refusal is distinct from input failure', () => temporary(dir => {
  const fixture = fileURLToPath(new URL('./fixtures/research-study/synthetic-metrics.json', import.meta.url));
  const result = run(['analyze', fixture], dir);
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.observations[0].observation.provenance.kind, 'synthetic');
  assert.equal(report.observations[0].rates.workPerSecond.value, 50);
  assert.equal(report.observations[0].rates.joulesPerWork.value, 0.1);
  assert.equal(report.observations[0].rates.averagePower.value, 5);
  const document = JSON.parse(readFileSync(fixture, 'utf8'));
  document.observations[0].duration.value = 0;
  const input = join(dir, 'zero duration.json'); writeFileSync(input, JSON.stringify(document));
  const refusal = run(['analyze', input], dir);
  assert.equal(refusal.status, 0, refusal.stderr);
  assert.equal(JSON.parse(refusal.stdout).observations[0].rates.workPerSecond.reasonCode, 'ZERO_DENOMINATOR');
}));

test('research CLI refuses malformed bytes, boundaries, nonregular inputs and incomplete/unsupported options without stdout', () => temporary(dir => {
  const path = join(dir, 'input.json');
  for (const bytes of [Buffer.from([0xff]), Buffer.from([0xef, 0xbb, 0xbf, 123, 125]), Buffer.alloc(65537, 32), Buffer.from('{'), Buffer.from('{"schema":1,"schema":2}')]) {
    writeFileSync(path, bytes);
    for (const command of ['validate', 'analyze']) {
      const result = run([command, path], dir);
      assert.equal(result.status, 1, `${command}: ${result.stderr}`);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /^Research study refused \[[A-Z0-9_]+\] \$/);
      assert.equal(result.stderr.trimEnd().split('\n').length, 1);
    }
  }
  writeFileSync(path, run(['generate'], dir).stdout);
  for (const args of [[], ['unknown'], ['validate'], ['validate', path, 'extra'], ['analyze', dir], ['analyze', join(dir, 'missing.json')],
    ['generate', '--seed', '-1'], ['generate', '--seed', '1e2'], ['generate', '--seed', '01'], ['generate', '--seed', '4294967296'],
    ['generate', '--count', '0'], ['generate', '--count', '17'], ['generate', '--seed', '1', '--seed', '2'], ['generate', '--count'],
    ['generate', '--plugin', 'anything'], ['trace', path], ['trace', path, '--candidate', 'missing'], ['trace', path, '--candidate', 'candidate1', '--candidate', 'candidate2'],
    ['trace', path, '--candidate', 'candidate1', '--run', 'true'], ['--help', 'extra']]) {
    const result = run(args, dir);
    assert.equal(result.status, 1, `${JSON.stringify(args)}: ${result.stderr}`);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /^Research study refused /);
  }
  const help = run(['--help'], dir);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Notations-Elapsed-Gauge-Meter/);
  assert.match(help.stdout, /not executable workloads/);
  assert.deepEqual(readdirSync(dir), ['input.json']);
}));

test('research CLI bounded read detects a growing regular file after an initially small stat', () => temporary(dir => {
  const preload = join(dir, 'bounded-read-fixture.mjs');
  writeFileSync(preload, `import fs from 'node:fs/promises'; import {syncBuiltinESMExports} from 'node:module';
fs.open = async () => ({stat: async () => ({isFile: () => true, size: 0}),
read: async (buffer, offset, length) => {buffer.fill(32, offset, offset + length); return {bytesRead: length};}, close: async () => {}});
syncBuiltinESMExports();`);
  const result = run(['analyze', 'test-only-growing-file'], dir, ['--import', pathToFileURL(preload).href]);
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /\[INPUT_LIMIT\]/);
}));

test('research CLI labels unexpected analyzer exceptions separately, bounds diagnostics and never treats errno-shaped errors as file failures', () => temporary(dir => {
  const input = join(dir, 'study.json'); writeFileSync(input, run(['generate'], dir).stdout);
  const moduleURL = new URL('../src/research-study.mjs', import.meta.url).href;
  const loader = join(dir, 'test-only-loader.mjs');
  for (const body of [
    `throw new Error('injected analyzer defect')`,
    `const error = new Error('M'.repeat(5000) + '\\n'); error.name = 'N'.repeat(5000); error.errno = -5; error.syscall = 'read'; throw error`
  ]) {
    const replacement = `export * from ${JSON.stringify(moduleURL + '?original')}; export function analyzeResearchStudy() {${body};}`;
    writeFileSync(loader, `export async function load(url, context, nextLoad) {if (url === ${JSON.stringify(moduleURL)}) return {format:'module',shortCircuit:true,source:${JSON.stringify(replacement)}};return nextLoad(url,context);}`);
    const result = run(['analyze', input], dir, ['--no-warnings', '--experimental-loader', pathToFileURL(loader).href]);
    assert.equal(result.status, 2, result.stderr);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /^Unexpected research study failure:/);
    assert.doesNotMatch(result.stderr, /Research study refused/);
    assert.equal(result.stderr.trimEnd().split('\n').length, 1);
    assert(result.stderr.length < 1024);
  }
}));
