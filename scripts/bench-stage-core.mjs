/** Browser-neutral synthetic benchmark. No Node imports, collection or hardware access. */
export const BYTE_LIMIT = 1024 * 1024, BENCH_BYTE_LIMIT = 96 * BYTE_LIMIT;
// Initial synthetic fixture pins from the Node adapters; change only with reviewed fixture/procedure changes.
export const CASES = Object.freeze([
  {id: 'P2a-v1', version: 1, inputSha256: 'f1d59014d39d7e4885d0f4c37757337436ab0b47e7270b296a5685e837ef93a1', reportSha256: '409c5c1f81cbd1513529bae0c5ffe828b2c80b3ac6f721ac49c5ed0b90e0828c'},
  {id: 'P2a-v2', version: 2, inputSha256: '13c80afc2e6593f4f47ef868d8902e0ebb67aa08c32b7c511bc8b174674b23bd', reportSha256: '91ac45767b050fe724d9d2369d203c4b658d54c35d9038ef841e1b8c992719a2'},
  {id: 'P2b-21000-v1', version: 1, readings: 21000, inputSha256: '11f0b2fb3fd5089f55ff27149f46773b7b53628f2ff476ee04d3402245b3e771', reportSha256: 'd0250ccae627b480db85416a8ddf8112446eda49387443b23d1bf2fc31742a90'},
  {id: 'P2b-21000-v2', version: 2, readings: 21000, inputSha256: '5e7e861fe2b1a1af3f34b40bf481ac4ead7cc4328895f0601bbf8783cbb87861', reportSha256: '4516a97e64779e3b9bcadd7123e14db7462c56b8b50d45954a3abf427befaa45'},
  {id: 'P2b-210000-v1', version: 1, readings: 210000, inputSha256: 'b07d3a77808adb70e9fbadacc66cc6f7577a88fd4028e3cfc5ef0974cf3e27fb', reportSha256: '90434f4993c192c1b266d6c07719843385b61bbfb8ec141c896e3b5ff2ccafc2'},
  {id: 'P2b-210000-v2', version: 2, readings: 210000, inputSha256: '4149c3b01c55f81904cb702551f54e9c0e9c8dc31ae28f0675f1f74ee4f3587f', reportSha256: 'aaf639b8b14c09c75af0084e38162ae19f10f7e000801cc5f8452587ee8913e7'}
].map(Object.freeze));
export function boundedInteger(value, min, max, label) {
  if (!Number.isInteger(value) || value < min || value > max) throw new RangeError(`${label} must be an integer in [${min}, ${max}]`);
  return value;
}
const byteLength = raw => new TextEncoder().encode(raw).byteLength;
export function makeFixture(id) {
  const spec = CASES.find(c => c.id === id);
  if (!spec) throw new TypeError('Unknown fixed benchmark case');
  const perFrame = spec.readings ? 30 : 2, stamp = '2026-01-01T12:00:00.000Z';
  function generate(count) {
    const reading = j => ({metric: j % 2 ? 'cpu.temperature' : 'gpu.temperature', resourceId: j % 2 ? 'synthetic-cpu' : 'synthetic-gpu',
      value: j % 2 ? 54 : 62, unit: '°C', status: 'valid', qualified: true, sensorTimestamp: stamp, sensorEvidenceId: 'synthetic-freshness'});
    const document = {schema: `microgauge-scientific/${spec.version}`,
      provenance: {kind: 'synthetic', sourceId: 'microgauge-p2-benchmark', sourceRevision: '1', description: 'Invented repeated readings; no observations or authorization.'},
      evidence: {schema: 'microgauge-evidence/1', sessionId: 'synthetic-p2', mode: 'demo', provider: {id: 'synthetic', status: 'qualified', evidenceIds: ['synthetic-assertion']},
        requiredMetrics: ['gpu.temperature', 'cpu.temperature'], frames: Array.from({length: count}, (_, i) => ({id: `f${i}`, bracket: {start: stamp, end: stamp}, readings: Array.from({length: perFrame}, (_, j) => reading(j))}))}};
    if (spec.version === 2) document.uncertainty = document.evidence.frames.map(f => f.readings.map(() => ({state: 'supplied', standardUncertainty: 0.5, coverageFactor: 2, source: 'invented budget'})));
    return JSON.stringify(document);
  }
  let frames = spec.readings / perFrame;
  if (!spec.readings) {
    let low = 1, high = 2000;
    while (low < high) {const mid = Math.ceil((low + high) / 2); if (byteLength(generate(mid)) <= BYTE_LIMIT) low = mid; else high = mid - 1;}
    frames = low;
  }
  let raw = generate(frames);
  if (!spec.readings) raw += ' '.repeat(BYTE_LIMIT - byteLength(raw));
  const inputBytes = byteLength(raw);
  if (inputBytes > BENCH_BYTE_LIMIT) throw new RangeError('Generated fixture exceeds benchmark byte bound');
  return {id, version: spec.version, envelope: spec.readings ? 'bench-only caps lifted' : 'shipping', frames, readings: frames * perFrame, inputBytes, raw};
}
export function percentileStats(values) {
  if (!values.length || values.some(v => !Number.isFinite(v) || v < 0)) throw new TypeError('Nonnegative finite timing samples required');
  const sorted = [...values].sort((a, b) => a - b);
  return {p50Ms: sorted[Math.ceil(sorted.length * 0.5) - 1], p95Ms: sorted[Math.ceil(sorted.length * 0.95) - 1], maxMs: sorted.at(-1)};
}
/** Hash timings include UTF-8 encoding; parse includes scan, validation and recursive freeze.
 * Procedure identity, fixtures, adapter equivalence checks and outer adapter freeze are excluded. */
export async function runStages({raw, parse, summarize, canonical, sha256, procedureSha256, now = () => performance.now()}) {
  if (typeof raw !== 'string' || raw.length > BENCH_BYTE_LIMIT || byteLength(raw) > BENCH_BYTE_LIMIT) throw new RangeError('Benchmark input exceeds byte bound');
  const timings = {};
  let start = now(); const source = parse(raw); timings.parse = now() - start;
  start = now(); const inputSha256 = await sha256(raw); timings.inputHash = now() - start;
  start = now(); const report = summarize(source, inputSha256, procedureSha256); timings.summarize = now() - start;
  start = now(); const text = canonical(report); timings.canonicalReport = now() - start;
  start = now(); const reportSha256 = await sha256(text); timings.reportHash = now() - start;
  return {report: {...report, reportSha256}, timings, reportBytes: byteLength(text)};
}
export async function measureStages(options) {
  const repeats = boundedInteger(options.repeats ?? 5, 1, 30, 'repeats'), warmups = boundedInteger(options.warmups ?? 1, 0, 5, 'warmups');
  const samples = {}, expected = options.expected;
  if (!expected?.inputSha256 || !expected?.reportSha256) throw new TypeError('Expected input/report digest pins required');
  let reportBytes;
  for (let i = -warmups; i < repeats; i++) {
    const result = await runStages(options);
    if (result.report.inputSha256 !== expected.inputSha256 || result.report.reportSha256 !== expected.reportSha256) throw new Error('Benchmark digest mismatch');
    if (options.verifyReport) await options.verifyReport(result.report);
    reportBytes = result.reportBytes;
    if (i >= 0) for (const [stage, ms] of Object.entries(result.timings)) (samples[stage] ??= []).push(ms);
  }
  return {repeats, warmups, reportBytes, inputSha256: expected.inputSha256, reportSha256: expected.reportSha256,
    stages: Object.fromEntries(Object.entries(samples).map(([stage, values]) => [stage, percentileStats(values)]))};
}
export async function webCryptoSHA256(raw) {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
  return [...new Uint8Array(digest)].map(v => v.toString(16).padStart(2, '0')).join('');
}
