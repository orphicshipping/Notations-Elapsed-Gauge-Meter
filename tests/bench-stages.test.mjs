import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile, rm} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {CASES, makeFixture, runStages, measureStages, percentileStats} from '../scripts/bench-stage-core.mjs';
import {liftCaps, prepareCaplift, parseOptions} from '../scripts/bench-stages.mjs';
import {parseSource, summarizeSource} from '../src/scientific-core.mjs';
import {parseSourceV2, summarizeSourceV2} from '../src/uncertainty-core.mjs';
import {canonicalJSON} from '../src/canonical-json.mjs';
import {PROCEDURE} from '../src/procedure.mjs';
import {analyze} from '../src/scientific.mjs';
import {analyzeV2} from '../src/scientific-v2.mjs';
const sha256 = raw => createHash('sha256').update(raw).digest('hex');
const procedureSha256 = sha256(canonicalJSON(PROCEDURE));

test('nearest-rank distributions and bounded options reject misleading inputs', () => {
  assert.deepEqual(percentileStats([3, 1, 2]), {p50Ms: 2, p95Ms: 3, maxMs: 3});
  for (const values of [[], [NaN], [-1]]) assert.throws(() => percentileStats(values));
  assert.equal(parseOptions(['--repeats=3', '--warmups=0', '--case=P2a-v1']).repeats, 3);
  for (const args of [['--repeats=0'], ['--repeats=31'], ['--warmups=6'], ['--case=nope'], ['--hash=chromium'], ['--unknown=1']]) assert.throws(() => parseOptions(args));
  assert.throws(() => makeFixture('arbitrary-large-case'));
});

test('shipping /1 and /2 are exactly 1 MiB and staged reports match Node adapters', async () => {
  for (const version of [1, 2]) {
    const fixture = makeFixture(`P2a-v${version}`);
    assert.equal(new TextEncoder().encode(fixture.raw).length, 1048576);
    const parse = version === 1 ? parseSource : parseSourceV2;
    const summarize = version === 1 ? summarizeSource : summarizeSourceV2;
    const result = await runStages({...fixture, parse, summarize, canonical: canonicalJSON, sha256, procedureSha256});
    assert.deepEqual(result.report, (version === 1 ? analyze : analyzeV2)(fixture.raw));
    assert.throws(() => summarize({...parse(fixture.raw)}, result.report.inputSha256, procedureSha256), /validated by this module/);
    assert.deepEqual(Object.keys(result.timings), ['parse', 'inputHash', 'summarize', 'canonicalReport', 'reportHash']);
    assert.equal(result.report.inputSha256, CASES.find(c => c.id === fixture.id).inputSha256);
    assert.equal(result.report.reportSha256, CASES.find(c => c.id === fixture.id).reportSha256);
  }
});

test('stage boundaries preserve branded identity and exclude verification from clocks', async () => {
  let clock = 0;
  const source = {}, report = {inputSha256: 'input'};
  const stages = {raw: '{}', now: () => clock++, parse: () => source,
    summarize: value => {assert.equal(value, source); return report;}, canonical: () => 'report',
    sha256: text => text === '{}' ? 'input' : 'digest'};
  const measured = await measureStages({...stages, repeats: 3, warmups: 1,
    expected: {inputSha256: 'input', reportSha256: 'digest'}, verifyReport: () => {clock += 100;}});
  assert.ok(Object.values(measured.stages).every(s => s.p50Ms === 1 && s.maxMs === 1));
  await assert.rejects(() => measureStages({...stages, repeats: 0}));
  await assert.rejects(() => measureStages({...stages, expected: {inputSha256: 'wrong', reportSha256: 'digest'}}), /digest/);
});

test('temporary copy lifts only byte/frame limits, records hashes and retains guards', async () => {
  const source = await readFile(new URL('../src/evidence.mjs', import.meta.url), 'utf8');
  assert.throws(() => liftCaps('evidence.mjs', source.replace('<= 2000', '<= 1999')), /exactly once/);
  const copy = await prepareCaplift();
  try {
    const parse = (await import(pathToFileURL(`${copy.directory}/src/scientific-core.mjs`))).parseSource;
    const fixture = makeFixture('P2b-21000-v1');
    assert.throws(() => parseSource(fixture.raw), /1 MiB/);
    assert.equal(parse(fixture.raw).evidence.frames.length, 700);
    const invalid = JSON.parse(fixture.raw); invalid.evidence.frames[0].readings[0].status = 'invented';
    assert.throws(() => parse(JSON.stringify(invalid)), /status is invalid/);
    assert.throws(() => parse(fixture.raw.replace('"schema":', '"schema":"duplicate","schema":')), /duplicate/);
    invalid.evidence.frames[0].readings[0].status = 'valid';
    invalid.evidence.frames[0].readings.push(...invalid.evidence.frames[0].readings.slice(0, 3));
    assert.throws(() => parse(JSON.stringify(invalid)), /at most 32/);
    invalid.evidence.frames = Array.from({length: 7001}, () => ({id: 'empty', bracket: {start: '2026-01-01T00:00:00Z', end: '2026-01-01T00:00:00Z'}, readings: []}));
    assert.throws(() => parse(JSON.stringify(invalid)), /frames must contain/);
    const changed = copy.provenance.files.filter(f => f.sourceSha256 !== f.patchedSha256);
    assert.deepEqual(changed.map(f => f.file).sort(), ['evidence.mjs', 'scientific-core.mjs']);
    for (const file of copy.provenance.files) {
      const original = await readFile(new URL(`../src/${file.file}`, import.meta.url), 'utf8');
      assert.equal(sha256(original), file.sourceSha256);
      assert.equal(await readFile(`${copy.directory}/src/${file.file}`, 'utf8'), liftCaps(file.file, original));
    }
  } finally {await rm(copy.directory, {recursive: true, force: true});}
  assert.equal(await readFile(new URL('../src/evidence.mjs', import.meta.url), 'utf8'), source);
});
