import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, resolve} from 'node:path';
import {analyze, ingest} from '../src/scientific.mjs';
import {analyzeText, ingestText, decodeEvidenceBytes, syntheticEnvelope, syntheticText, SCENARIOS, MAX_BYTES} from '../src/browser.mjs';
import {parseSource, summarizeSource} from '../src/scientific-core.mjs';

async function agree(raw) {
  assert.deepEqual(await ingestText(raw), ingest(raw));
  assert.deepEqual(await analyzeText(raw), analyze(raw));
}

test('all invented scenario reports and exact-input hashes match Node through WebCrypto', async () => {
  for (const scenario of SCENARIOS) {
    const raw = syntheticText(scenario);
    await agree(raw);
    const result = await analyzeText(raw);
    assert.equal(result.provenance.kind, 'synthetic');
    assert.equal(result.actionable, false);
    assert.equal(result.physicalEnergy, null);
    assert.equal(result.status, scenario === 'passing' ? 'offline-checks-only' : 'refused');
    assert.ok(Object.isFrozen(result.frames[0].readings));
  }
  assert.throws(() => syntheticEnvelope('hardware'), /Unknown/);
  assert.throws(() => {syntheticEnvelope().evidence.frames[0].id = 'changed';}, TypeError);
});

test('deterministic boundary backtesting compares both adapters without changing baseline semantics', async () => {
  let cases = 0;
  for (const value of [-1, -0, 0, 79.999, 80, 80.001]) {
    for (const sensorTimestamp of [null, '2026-01-01T11:59:58.999Z', '2026-01-01T11:59:59.000Z', '2026-01-01T12:00:01.001Z']) {
      for (const status of ['valid', 'sentinel']) {
        const envelope = structuredClone(syntheticEnvelope('passing'));
        const reading = envelope.evidence.frames[0].readings[0];
        Object.assign(reading, {value, sensorTimestamp, status});
        await agree(JSON.stringify(envelope));
        cases++;
      }
    }
  }
  assert.equal(cases, 48);
});

test('unchanged readings, duplicate IDs, gaps and explicit unknown age survive browser analysis', async () => {
  const e = structuredClone(syntheticEnvelope());
  e.evidence.frames.push(structuredClone(e.evidence.frames[0]));
  e.evidence.frames[0].readings.push({...e.evidence.frames[0].readings[0]});
  const raw = JSON.stringify(e), record = await ingestText(raw), report = await analyzeText(raw);
  assert.deepEqual(record.evidence, e.evidence);
  assert.equal(report.frames.length, 6);
  assert.equal(report.frames[0].readings.length, 3);
  assert.equal(report.frames[2].status, 'refused');
  assert.equal(report.frames[4].readings[0].ageMs, null);
  await agree(raw);
});

test('UTF-8, signed zero and JSON numeric rendering give identical identities', async () => {
  const e = structuredClone(syntheticEnvelope('passing'));
  e.provenance.description = 'Synthetic °C café e\u0301 🎛';
  const raw = ' \n' + JSON.stringify(e).replace('"value":62', '"value":-0');
  const decoded = decodeEvidenceBytes(new TextEncoder().encode(raw));
  assert.equal(decoded, raw);
  const record = await ingestText(decoded);
  assert.equal(Object.is(record.evidence.frames[0].readings[0].value, -0), true);
  await agree(decoded);
});

test('malformed, duplicate, nonfinite and oversized inputs refuse in both adapters', async () => {
  const raw = JSON.stringify(syntheticEnvelope());
  for (const invalid of ['{', 'null', '\ufeff' + raw, raw.replace('"value":62', '"value":80,"val\\u0075e":62'), raw.replace('"value":62', '"value":1e999'), raw.replace('"unit":"°C"', '"unit":"W"'), ' '.repeat(MAX_BYTES + 1), 'é'.repeat(MAX_BYTES)]) {
    assert.throws(() => ingest(invalid));
    assert.throws(() => analyze(invalid));
    await assert.rejects(ingestText(invalid));
    await assert.rejects(analyzeText(invalid));
  }
  assert.throws(() => decodeEvidenceBytes(new Uint8Array([255])), TypeError);
  assert.throws(() => decodeEvidenceBytes(new Uint8Array(MAX_BYTES + 1)), /1 MiB/);
  assert.throws(() => decodeEvidenceBytes('text'), /Uint8Array/);
  const bom = decodeEvidenceBytes(new Uint8Array([239, 187, 191, ...new TextEncoder().encode(raw)]));
  assert.equal(bom.charCodeAt(0), 0xfeff);
  await assert.rejects(ingestText(bom));
});

test('exact 1 MiB text bound is accepted identically', async () => {
  const raw = syntheticText('passing');
  const bytes = new TextEncoder().encode(raw).byteLength;
  await agree(raw + ' '.repeat(MAX_BYTES - bytes));
});

test('missing browser WebCrypto fails closed rather than producing invented digests', async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  try {
    Object.defineProperty(globalThis, 'crypto', {configurable: true, value: undefined});
    await assert.rejects(analyzeText(syntheticText()), /requires WebCrypto/);
    await assert.rejects(ingestText(syntheticText()), /requires WebCrypto/);
  } finally {Object.defineProperty(globalThis, 'crypto', previous);}
});

test('analysis core rejects unvalidated or substituted records', () => {
  const source = parseSource(syntheticText());
  assert.throws(() => summarizeSource({...source}, 'a'.repeat(64), 'b'.repeat(64)), /validated/);
  assert.throws(() => summarizeSource(source, 'wrong', 'b'.repeat(64)), /identities/);
});

test('browser import closure is local, browser-safe and contains no network or Node APIs', () => {
  const seen = new Set();
  function visit(path) {
    if (seen.has(path)) return; seen.add(path);
    const source = readFileSync(path, 'utf8');
    assert.doesNotMatch(source, /\b(?:Buffer|process|require)\b|['"]node:|\bfetch\s*\(|\bXMLHttpRequest\b|\bWebSocket\b/);
    for (const match of source.matchAll(/(?:from\s*|import\s*)['"]([^'"]+)['"]/g)) {
      assert.ok(match[1].startsWith('./'), `Nonlocal import ${match[1]}`);
      visit(resolve(dirname(path), match[1]));
    }
  }
  visit(fileURLToPath(new URL('../src/browser.mjs', import.meta.url)));
  assert.equal(seen.size, 6);
});

test('all scenario report identities match the retained pre-refactor baseline', async () => {
  const baseline = JSON.parse(readFileSync(new URL('./baseline-report-digests.json', import.meta.url), 'utf8'));
  assert.equal(baseline.sourceCommit, 'fda49af0bb38c4b9bea5627dd6e5af2c6ca33c0d');
  for (const name of SCENARIOS) {
    const report = await analyzeText(syntheticText(name));
    assert.deepEqual({inputSha256: report.inputSha256, procedureSha256: report.procedure.sha256, reportSha256: report.reportSha256}, baseline.records[name]);
  }
});
