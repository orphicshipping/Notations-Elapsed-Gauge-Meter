import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, writeFileSync, readFileSync, readdirSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';

const cli = fileURLToPath(new URL('../src/offline-research-cli.mjs', import.meta.url));
const run = (args, cwd) => spawnSync(process.execPath, [cli, ...args], {encoding: 'utf8', timeout: 10000, maxBuffer: 16 * 1024 * 1024, cwd});
const hash = raw => createHash('sha256').update(raw).digest('hex');

test('real CLI generate → analyze → fuzz → minimize workflow is deterministic and offline', () => {
  const dir = mkdtempSync(join(tmpdir(), 'microgauge research '));
  try {
    const generated = run(['generate', '--seed', '42', '--steps', '30', '--scenario', 'refusal'], dir);
    assert.equal(generated.status, 0, generated.stderr);
    assert.equal(run(['generate', '--seed', '42', '--steps', '30', '--scenario', 'refusal'], dir).stdout, generated.stdout);
    const input = join(dir, 'synthetic trace.json');
    writeFileSync(input, generated.stdout);
    const analyzed = run(['analyze', input], dir);
    assert.equal(analyzed.status, 0, analyzed.stderr);
    const report = JSON.parse(analyzed.stdout);
    assert.equal(report.source.rawText, generated.stdout);
    assert.equal(report.source.rawTextSha256, hash(generated.stdout));
    assert.equal(report.scope, 'synthetic-model-only');
    assert.equal(report.status, 'simulated-with-refusals');
    assert.equal(report.nativeTiming, false);
    const fuzzArgs = ['fuzz', '--seed', '123', '--cases', '20', '--steps', '24'];
    const fuzz = run(fuzzArgs, dir);
    assert.equal(fuzz.status, 0, fuzz.stderr);
    assert.equal(run(fuzzArgs, dir).stdout, fuzz.stdout);
    const sweep = JSON.parse(fuzz.stdout);
    assert.equal(sweep.summary.unexpectedFailures, 0);
    assert.ok(sweep.summary.expectedParserRejections > 0);
    assert.ok(sweep.summary.expectedModelRefusals > 0);
    const minimized = run(['minimize', input, '--target', 'refusal:JOB_UNKNOWN', '--max-oracle-calls', '100'], dir);
    assert.equal(minimized.status, 0, minimized.stderr);
    const result = JSON.parse(minimized.stdout);
    assert.equal(result.classification, 'expected-model-refusal');
    assert.equal(result.original.rawText, generated.stdout);
    assert.equal(result.minimized.units, 1);
    const witness = join(dir, 'reduced trace.json');
    writeFileSync(witness, result.minimized.rawText);
    const replay = run(['analyze', witness], dir);
    assert.equal(replay.status, 0, replay.stderr);
    assert.equal(JSON.parse(replay.stdout).events[0].reasonCode, 'JOB_UNKNOWN');
    assert.equal(readFileSync(input, 'utf8'), generated.stdout);
    assert.deepEqual(readdirSync(dir).sort(), ['reduced trace.json', 'synthetic trace.json']);
  } finally {rmSync(dir, {recursive: true});}
});

test('CLI rejects malformed UTF-8, BOM, oversized/non-regular files and invalid options without stdout', () => {
  const dir = mkdtempSync(join(tmpdir(), 'microgauge refused '));
  try {
    const path = join(dir, 'input.json');
    for (const bytes of [Buffer.from([0xff]), Buffer.from([0xef, 0xbb, 0xbf, 0x7b, 0x7d]), Buffer.alloc(65537, 32), Buffer.from('{')]) {
      writeFileSync(path, bytes);
      const result = run(['analyze', path], dir);
      assert.equal(result.status, 1);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /Offline research refused/);
    }
    for (const args of [[], ['unknown'], ['analyze'], ['analyze', dir], ['analyze', path, 'extra'],
      ['generate', '--seed', '-1'], ['generate', '--seed', '1', '--seed', '2'], ['generate', '--seed', '1e9'],
      ['generate', '--steps', '0'], ['generate', '--scenario', 'hardware'], ['generate', '--plugin', 'anything'],
      ['fuzz', '--cases', '128', '--steps', '128'], ['fuzz', '--cases', '129'], ['minimize', path],
      ['minimize', path, '--target', 'refusal:JOB_UNKNOWN', '--max-oracle-calls', '513']]) {
      const result = run(args, dir);
      assert.equal(result.status, 1, JSON.stringify(args));
      assert.equal(result.stdout, '');
    }
    const help = run(['--help'], dir);
    assert.equal(help.status, 0);
    assert.match(help.stdout, /synthetic/i);
    assert.deepEqual(readdirSync(dir), ['input.json']);
  } finally {rmSync(dir, {recursive: true});}
});

test('CLI labels unexpected analyzer exceptions distinctly (test-only module loader)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'microgauge fault '));
  try {
    const input = join(dir, 'trace.json');
    writeFileSync(input, run(['generate', '--scenario', 'valid'], dir).stdout);
    const modelURL = new URL('../src/simulated-interface.mjs', import.meta.url).href;
    const loader = join(dir, 'test-only-loader.mjs');
    const replacement = `export * from ${JSON.stringify(modelURL + '?unmodified')}; export function analyzeSimulatedTrace() {throw new Error('test-only injected CLI failure');}`;
    writeFileSync(loader, `export async function load(url, context, nextLoad) { if (url === ${JSON.stringify(modelURL)}) return {format: 'module', shortCircuit: true, source: ${JSON.stringify(replacement)}}; return nextLoad(url, context); }`);
    const result = spawnSync(process.execPath, ['--no-warnings', '--experimental-loader', pathToFileURL(loader).href, cli, 'analyze', input], {encoding: 'utf8', timeout: 10000});
    assert.equal(result.status, 2, result.stderr);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /Unexpected offline research failure: Error: test-only injected CLI failure/);
    assert.doesNotMatch(result.stderr, /Offline research refused/);
    const boundedReplacement = `export * from ${JSON.stringify(modelURL + '?unmodified')}; export function analyzeSimulatedTrace() {const error = new Error('M'.repeat(5000)); error.name = 'N'.repeat(5000); error.errno = -5; error.syscall = 'read'; throw error;}`;
    writeFileSync(loader, `export async function load(url, context, nextLoad) { if (url === ${JSON.stringify(modelURL)}) return {format: 'module', shortCircuit: true, source: ${JSON.stringify(boundedReplacement)}}; return nextLoad(url, context); }`);
    const bounded = spawnSync(process.execPath, ['--no-warnings', '--experimental-loader', pathToFileURL(loader).href, cli, 'analyze', input], {encoding: 'utf8', timeout: 10000});
    assert.equal(bounded.status, 2);
    assert.equal(bounded.stdout, '');
    assert.match(bounded.stderr, /^Unexpected offline research failure: /);
    assert.ok(bounded.stderr.length < 1300);
    assert.doesNotMatch(bounded.stderr, /Offline research refused/);
  } finally {rmSync(dir, {recursive: true});}
});
