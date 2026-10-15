/** Local Node 24 orchestrator. Never edits production, installs, launches a browser or uses a network. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp, mkdir, readdir, readFile, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {CASES, BENCH_BYTE_LIMIT, boundedInteger, makeFixture, measureStages, webCryptoSHA256} from './bench-stage-core.mjs';
const ROOT = fileURLToPath(new URL('../', import.meta.url));
const sha256 = raw => createHash('sha256').update(raw, 'utf8').digest('hex');
const PATCHES = Object.freeze({
  'evidence.mjs': [['const MAX_BYTES = 1024 * 1024;', `const MAX_BYTES = ${BENCH_BYTE_LIMIT};`], ['session.frames.length <= 2000', 'session.frames.length <= 7000']],
  'scientific-core.mjs': [['export const MAX_BYTES = 1024 * 1024;', `export const MAX_BYTES = ${BENCH_BYTE_LIMIT};`]]
});
export function liftCaps(file, source) {
  for (const [before, after] of PATCHES[file] ?? []) {
    assert.equal(source.split(before).length, 2, `${file}: cap replacement must match exactly once`);
    source = source.replace(before, after);
  }
  return source;
}
export async function prepareCaplift() {
  const directory = await mkdtemp(join(tmpdir(), 'microgauge-p2-'));
  try {
    await mkdir(join(directory, 'src'));
    const files = [];
    for (const file of (await readdir(join(ROOT, 'src'))).filter(f => f.endsWith('.mjs')).sort()) {
      const source = await readFile(join(ROOT, 'src', file), 'utf8'), patched = liftCaps(file, source);
      await writeFile(join(directory, 'src', file), patched);
      files.push({file, sourceSha256: sha256(source), patchedSha256: sha256(patched)});
    }
    assert.ok(Object.keys(PATCHES).every(file => files.some(f => f.file === file)), 'Cap patch target missing');
    return {directory, provenance: {byteCap: BENCH_BYTE_LIMIT, frameCap: 7000, patches: PATCHES, files}};
  } catch (error) {await rm(directory, {recursive: true, force: true}); throw error;}
}
export function parseOptions(args) {
  const options = {repeats: 5, warmups: 1, cases: CASES.map(c => c.id), hash: 'both'};
  for (const arg of args) {
    const match = /^--(repeats|warmups|case|hash)=(.+)$/.exec(arg);
    if (!match) throw new TypeError('Use --repeats=1..30 --warmups=0..5 --case=<id>|all --hash=node|webcrypto|both');
    const [, key, value] = match;
    if (key === 'repeats' || key === 'warmups') options[key] = boundedInteger(Number(value), key === 'repeats' ? 1 : 0, key === 'repeats' ? 30 : 5, key);
    else if (key === 'case') {assert.ok(value === 'all' || CASES.some(c => c.id === value), 'Unknown case'); options.cases = value === 'all' ? CASES.map(c => c.id) : [value];}
    else {assert.ok(['node', 'webcrypto', 'both'].includes(value), 'Unknown hash runtime'); options.hash = value;}
  }
  return options;
}
async function modules(directory, version) {
  const load = file => import(pathToFileURL(join(directory, 'src', file)).href);
  const core = await load(version === 1 ? 'scientific-core.mjs' : 'uncertainty-core.mjs');
  const adapter = await load(version === 1 ? 'scientific.mjs' : 'scientific-v2.mjs');
  const {canonicalJSON: canonical} = await load('canonical-json.mjs'), {PROCEDURE} = await load('procedure.mjs');
  return {parse: version === 1 ? core.parseSource : core.parseSourceV2, summarize: version === 1 ? core.summarizeSource : core.summarizeSourceV2,
    canonical, procedureSha256: sha256(canonical(PROCEDURE)), analyze: version === 1 ? adapter.analyze : adapter.analyzeV2};
}
export async function benchmark(options = parseOptions([])) {
  assert.equal(Number(process.versions.node.split('.')[0]), 24, 'This P2 receipt requires Node 24');
  boundedInteger(options.repeats, 1, 30, 'repeats'); boundedInteger(options.warmups, 0, 5, 'warmups');
  assert.ok(Array.isArray(options.cases) && options.cases.length > 0 && options.cases.length <= CASES.length && new Set(options.cases).size === options.cases.length);
  assert.ok(options.cases.every(id => CASES.some(c => c.id === id)) && ['node', 'webcrypto', 'both'].includes(options.hash));
  const copy = await prepareCaplift();
  try {
    const output = {schema: 'microgauge-stage-benchmark/1', node: process.version, platform: process.platform, arch: process.arch,
      sourceRevision: execFileSync('git', ['rev-parse', 'HEAD'], {cwd: ROOT, encoding: 'utf8'}).trim(),
      sourceDirty: execFileSync('git', ['status', '--porcelain'], {cwd: ROOT, encoding: 'utf8'}).trim().length > 0,
      provenance: copy.provenance, options, timing: 'Sequential performance.now wall milliseconds; nearest-rank p50/p95; no forced GC.',
      limitations: ['Synthetic repeated two-series workload; not proof of every worst-case shape or hardware performance.',
        'Parse includes duplicate-key scan, validation and recursive freeze; summarize includes core report freeze.',
        'Hash stages include UTF-8 encoding. Fixture generation, procedure hash preparation, adapter equivalence, and outer adapter freeze are excluded.',
        'Node-hosted WebCrypto is not Chromium. Actual Chromium NOT RUN by this harness; no browser is launched.',
        'P2b uses only bench-copy byte/frame caps; production caps and all other guards remain unchanged.'], cases: []};
    output.harnessSha256 = Object.fromEntries(await Promise.all(['bench-stage-core.mjs', 'bench-stages.mjs'].map(async file => [file, sha256(await readFile(join(ROOT, 'scripts', file), 'utf8'))])));
    for (const id of options.cases) {
      const fixture = makeFixture(id), core = await modules(fixture.envelope === 'shipping' ? ROOT : copy.directory, fixture.version);
      const expected = CASES.find(c => c.id === id), adapterReport = core.analyze(fixture.raw);
      assert.equal(adapterReport.inputSha256, expected.inputSha256, `${id} input pin`);
      assert.equal(adapterReport.reportSha256, expected.reportSha256, `${id} report pin`);
      const {raw, ...metadata} = fixture, paths = {};
      for (const [name, hash] of [['nodeCrypto', sha256], ['nodeHostedWebCrypto', webCryptoSHA256]]) {
        if ((options.hash === 'node' && name !== 'nodeCrypto') || (options.hash === 'webcrypto' && name !== 'nodeHostedWebCrypto')) continue;
        let verified = false;
        paths[name] = await measureStages({...core, raw, expected, repeats: options.repeats, warmups: options.warmups, sha256: hash,
          verifyReport: report => {if (!verified) {assert.deepEqual(report, adapterReport); verified = true;}}});
      }
      output.cases.push({...metadata, paths});
    }
    return output;
  } finally {await rm(copy.directory, {recursive: true, force: true});}
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const output = await benchmark(parseOptions(process.argv.slice(2)));
  process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
}
