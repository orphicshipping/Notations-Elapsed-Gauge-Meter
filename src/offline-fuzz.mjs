/** Deterministic synthetic research only. No I/O, clocks, native device APIs or dynamic loading. */
import {createHash} from 'node:crypto';
import {contentSHA256} from './content-identity.mjs';
import {
  parseSimulatedTrace, analyzeSimulatedTrace, SyntheticTraceInputError,
  SIMULATED_TRACE_SCHEMA, SIMULATED_LIMITS, SIMULATED_MODEL
} from './simulated-interface.mjs';

export class OfflineHarnessInputError extends TypeError {}

export const FUZZ_VERSION = 'microgauge-offline-fuzz/1';
export const FUZZ_LIMITS = Object.freeze({maxCases: 128, maxSteps: 128,
  maxCaseSteps: 4096, maxInputBytes: 65536, maxOracleCalls: 512, maxOracleCommandWork: 65536});
const model = Object.freeze({id: SIMULATED_MODEL.id, contractSha256: contentSHA256(SIMULATED_MODEL)});
const sha256 = raw => createHash('sha256').update(raw, 'utf8').digest('hex');
const size = raw => Buffer.byteLength(raw, 'utf8');
const freeze = value => {
  if (value && typeof value === 'object') {Object.values(value).forEach(freeze); Object.freeze(value);}
  return value;
};
function optionsOnly(options, keys) {
  if (!options || typeof options !== 'object' || Array.isArray(options) || Object.keys(options).some(k => !keys.includes(k))) {
    throw new OfflineHarnessInputError('Configuration contains unsupported options');
  }
}
function integer(value, label, min, max) {
  if (!Number.isSafeInteger(value) || Object.is(value, -0) || value < min || value > max) {
    throw new OfflineHarnessInputError(`${label} must be an integer in ${min}..${max}`);
  }
  return value;
}
function generatorConfiguration(options = {}) {
  optionsOnly(options, ['seed', 'steps', 'scenario']);
  const {seed = 1, steps = 24, scenario = 'mixed'} = options;
  integer(seed, 'seed', 0, 0xffffffff);
  integer(steps, 'steps', 1, FUZZ_LIMITS.maxSteps);
  if (!['valid', 'mixed', 'refusal'].includes(scenario)) throw new OfflineHarnessInputError('Unsupported synthetic scenario');
  return {version: FUZZ_VERSION, seed, steps, scenario};
}
// Fully specified uint32 LCG; no Math.random or runtime-dependent source of entropy.
function random(seed) {
  let state = seed;
  return () => {state = (Math.imul(1664525, state) + 1013904223) >>> 0; return state;};
}
function admissibleRaw(raw) {
  if (typeof raw !== 'string' || raw.length > FUZZ_LIMITS.maxInputBytes || size(raw) > FUZZ_LIMITS.maxInputBytes) {
    throw new OfflineHarnessInputError('Harness input must be text of at most 65536 UTF-8 bytes');
  }
}

export function generateSyntheticTrace(options = {}) {
  const configuration = generatorConfiguration(options);
  const {seed, steps, scenario} = configuration;
  const next = random(seed);
  let tick = 0;
  const commands = [];
  for (let i = 0; i < steps; i++) {
    tick += next() % 4;
    const cycle = Math.floor(i / 6);
    const bytes = Array.from({length: 8}, () => next() % 256);
    const valid = [
      {op: 'allocate', tick, bufferId: 'source', size: 8},
      {op: 'allocate', tick, bufferId: 'destination', size: 8},
      {op: 'write', tick, bufferId: 'source', offset: 0, bytes},
      {op: 'enqueue', tick, jobId: `job${cycle}`, sourceId: 'source', destinationId: 'destination', sourceOffset: 0, destinationOffset: 0, length: 8},
      {op: 'complete', tick, jobId: `job${cycle}`},
      {op: 'reset', tick}
    ];
    let command = valid[i % 6];
    if (scenario === 'mixed') {
      const pick = next() % 10;
      if (pick === 0) command = {op: 'complete', tick, jobId: 'missing'};
      else if (pick === 1) command = {op: 'write', tick, bufferId: 'source', offset: 64, bytes: [next() % 256]};
      else if (pick === 2) command = {...command, tick: Math.max(0, tick - 7)};
      else if (pick === 3) command = {op: 'allocate', tick, bufferId: 'source', size: 64};
    }
    if (scenario === 'refusal' && i === steps - 1) command = {op: 'complete', tick, jobId: 'missing'};
    commands.push(command);
  }
  return JSON.stringify({schema: SIMULATED_TRACE_SCHEMA, traceId: `seed${seed}-${scenario}-n${steps}`,
    provenance: {kind: 'synthetic', generator: 'offline-seeded-v1', assertion: 'invented-command-sequence'}, commands});
}

const INVARIANTS = Object.freeze(['NON_ACTIONABLE', 'SOURCE_IDENTITY', 'MODEL_IDENTITY', 'EVENT_COUNT',
  'HASH_CHAIN', 'ATOMIC_REFUSAL', 'EVENT_CONTRACT', 'COUNTS', 'FINAL_STATE_HASH', 'STATE_CAPS', 'MEASUREMENT_BASIS', 'FINITE_MEASUREMENTS', 'REPORT_HASH']);
function checkInvariants(raw, document, report) {
  const failed = [];
  const check = (code, condition) => {if (!condition) failed.push(code);};
  check('NON_ACTIONABLE', report.actionable === false && report.hardwareAccess === false && report.hardwareClaimsVerified === false && report.nativeTiming === false && report.scope === 'synthetic-model-only');
  check('SOURCE_IDENTITY', report.source.rawText === raw && report.source.rawTextSha256 === sha256(raw) && report.source.byteLength === size(raw) && report.source.contentSha256 === contentSHA256(document));
  check('MODEL_IDENTITY', report.model.id === model.id && report.model.contractSha256 === model.contractSha256);
  check('EVENT_COUNT', report.events.length === document.commands.length);
  let previous = report.initialStateSha256;
  let accepted = 0, refused = 0;
  for (const [index, event] of report.events.entries()) {
    check('HASH_CHAIN', event.beforeStateSha256 === previous);
    previous = event.afterStateSha256;
    if (event.outcome === 'refused') {
      refused++;
      check('ATOMIC_REFUSAL', event.beforeStateSha256 === event.afterStateSha256 && event.effects === null);
      check('EVENT_CONTRACT', event.classification === 'semantic-model-refusal' && typeof event.reasonCode === 'string');
    } else {
      accepted++;
      check('EVENT_CONTRACT', event.outcome === 'accepted' && event.classification === 'synthetic-transition' && event.reasonCode === null);
    }
    check('EVENT_CONTRACT', event.index === index && contentSHA256(event.command) === contentSHA256(document.commands[index]));
  }
  check('HASH_CHAIN', previous === report.finalStateSha256);
  check('COUNTS', report.measurements.commands === document.commands.length && report.measurements.accepted === accepted && report.measurements.refused === refused && accepted + refused === document.commands.length);
  check('FINAL_STATE_HASH', contentSHA256(report.finalState) === report.finalStateSha256);
  const buffers = report.finalState.buffers;
  check('STATE_CAPS', buffers.length <= SIMULATED_LIMITS.maxBuffers && buffers.every(b => b.bytes.length <= SIMULATED_LIMITS.maxBufferBytes) && buffers.reduce((n, b) => n + b.bytes.length, 0) <= SIMULATED_LIMITS.maxTotalBufferBytes && report.finalState.queue.length <= SIMULATED_LIMITS.maxQueuedJobs);
  const stats = report.measurements, latency = stats.completionLatencyTicks;
  check('MEASUREMENT_BASIS', stats.basis === 'software-model-and-supplied-logical-ticks' && stats.tickUnit === 'logical-tick');
  const finite = value => Number.isSafeInteger(value) && value >= 0 && !Object.is(value, -0);
  const countFields = ['commands', 'accepted', 'refused', 'allocatedBytes', 'peakAllocatedBytes', 'finalAllocatedBytes', 'writtenBytes', 'copiedBytes', 'enqueuedJobs', 'completedJobs', 'cancelledJobs', 'peakQueueDepth', 'finalQueueDepth', 'resets', 'acceptedTickSpan'];
  check('FINITE_MEASUREMENTS', countFields.every(key => finite(stats[key])) && finite(latency.count) && finite(latency.sum) &&
    (latency.count === 0 ? latency.min === null && latency.max === null : finite(latency.min) && finite(latency.max)));
  const {reportSha256, ...body} = report;
  check('REPORT_HASH', contentSHA256(body) === reportSha256);
  return {passed: failed.length === 0, checked: INVARIANTS, failed: [...new Set(failed)]};
}
function unexpected(stage, error) {
  const name = error instanceof Error ? error.name : 'NonErrorThrow';
  const message = error instanceof Error ? error.message : String(error);
  return {classification: 'unexpected-code-failure', signatures: [`unexpected:${stage}:${name}:${message}`], error: {stage, name, message}, invariants: null};
}
/** Optional function injection is for in-process tests. The CLI never loads supplied code. */
export function inspectSyntheticTrace(raw, {parse = parseSimulatedTrace, analyze = analyzeSimulatedTrace} = {}) {
  admissibleRaw(raw);
  let document;
  try {document = parse(raw);} catch (error) {
    if (error instanceof SyntheticTraceInputError) return freeze({classification: 'expected-parser-rejection',
      signatures: [`parser:${error.code}:${error.path}`], error: {code: error.code, path: error.path, message: error.message}, invariants: null});
    return freeze(unexpected('parse', error));
  }
  let report;
  try {report = analyze(raw);} catch (error) {return freeze(unexpected('analyze', error));}
  let invariants;
  try {invariants = checkInvariants(raw, document, report);} catch (error) {return freeze(unexpected('invariant-check', error));}
  if (!invariants.passed) return freeze({classification: 'invariant-failure', signatures: invariants.failed.map(code => `invariant:${code}`), invariants});
  const refusals = report.events.filter(event => event.outcome === 'refused').map(event => ({index: event.index, reasonCode: event.reasonCode}));
  return freeze({classification: refusals.length ? 'expected-model-refusal' : 'accepted',
    signatures: [...new Set(refusals.map(event => `refusal:${event.reasonCode}`))], refusals, invariants,
    measurements: report.measurements, reportSha256: report.reportSha256});
}

const RECIPES = Object.freeze(['valid', 'mixed', 'refusal', 'truncated-json', 'duplicate-decoded-key',
  'unknown-field', 'nonfinite-number', 'non-synthetic-provenance', 'invalid-integer', 'excess-depth']);
function mutate(raw, recipe) {
  switch (recipe) {
    case 'truncated-json': return raw.slice(0, -1);
    case 'duplicate-decoded-key': return raw.replace('"schema":', '"sch\\u0065ma":"duplicate","schema":');
    case 'unknown-field': return raw.replace('{', '{"unsupported":true,');
    case 'nonfinite-number': return raw.replace(/"tick":\d+/, '"tick":1e999');
    case 'non-synthetic-provenance': return raw.replace('"kind":"synthetic"', '"kind":"observed"');
    case 'invalid-integer': return raw.replace(/"tick":\d+/, '"tick":-0');
    case 'excess-depth': return '['.repeat(18) + raw + ']'.repeat(18);
    default: return raw;
  }
}
export function runOfflineFuzz(options = {}, functions = {}) {
  optionsOnly(options, ['seed', 'cases', 'steps']);
  const {seed = 1, cases = 20, steps = 24} = options;
  integer(seed, 'seed', 0, 0xffffffff);
  integer(cases, 'cases', 1, FUZZ_LIMITS.maxCases);
  integer(steps, 'steps', 1, FUZZ_LIMITS.maxSteps);
  if (cases * steps > FUZZ_LIMITS.maxCaseSteps) throw new OfflineHarnessInputError('Total cases × steps product exceeds 4096');
  const next = random(seed);
  const results = [];
  const summary = {accepted: 0, expectedParserRejections: 0, expectedModelRefusals: 0, unexpectedFailures: 0};
  for (let index = 0; index < cases; index++) {
    const caseSeed = next();
    const recipe = RECIPES[index % RECIPES.length];
    const generation = generatorConfiguration({seed: caseSeed, steps, scenario: ['valid', 'mixed', 'refusal'].includes(recipe) ? recipe : 'valid'});
    const rawText = mutate(generateSyntheticTrace({seed: caseSeed, steps, scenario: generation.scenario}), recipe);
    admissibleRaw(rawText);
    const result = inspectSyntheticTrace(rawText, functions);
    if (result.classification === 'accepted') summary.accepted++;
    else if (result.classification === 'expected-parser-rejection') summary.expectedParserRejections++;
    else if (result.classification === 'expected-model-refusal') summary.expectedModelRefusals++;
    else summary.unexpectedFailures++;
    results.push({index, caseSeed, generation, recipe, rawText, byteLength: size(rawText), rawTextSha256: sha256(rawText), result});
  }
  return freeze({schema: FUZZ_VERSION, scope: 'synthetic-model-only', actionable: false, hardwareAccess: false,
    configuration: {version: FUZZ_VERSION, seed, cases, steps, prng: 'uint32-lcg-1664525-1013904223', recipes: RECIPES, limits: FUZZ_LIMITS},
    model, summary, cases: results,
    notice: 'Expected parser rejections and semantic model refusals are not bugs. Software counts and supplied logical ticks are not GPU measurements. Zero unexpected failures does not prove correctness or coverage.'});
}

/** Deterministic chunk deletion, retaining the exact initial input and explicit target. */
export function minimizeSyntheticTrace(raw, options, functions = {}) {
  admissibleRaw(raw);
  optionsOnly(options, ['target', 'maxOracleCalls']);
  const {target, maxOracleCalls = 128} = options;
  if (typeof target !== 'string' || target.length > 2048 || !/^(refusal:|parser:|unexpected:|invariant:)/.test(target)) throw new OfflineHarnessInputError('An explicit refusal, parser, unexpected or invariant target signature is required');
  integer(maxOracleCalls, 'maxOracleCalls', 1, FUZZ_LIMITS.maxOracleCalls);
  const initial = inspectSyntheticTrace(raw, functions);
  if (!initial.signatures.includes(target)) throw new OfflineHarnessInputError('Requested target signature is not present in the original input');
  // A parser-accepted input is a strict envelope; retain every non-command field.
  let document = null;
  // Mode selection is not an oracle: a parser failure keeps its recorded result and
  // uses text deletion, including genuinely unexpected parser exceptions.
  try {document = parseSimulatedTrace(raw);} catch {document = null;}
  const mode = document ? 'command-deletion' : 'text-deletion';
  let units = document ? [...document.commands] : Array.from(raw);
  const originalUnits = units.length;
  if (maxOracleCalls * Math.max(1, document?.commands.length ?? 1) > FUZZ_LIMITS.maxOracleCommandWork) throw new OfflineHarnessInputError('Total minimizer oracle command work exceeds bound');
  let bestRaw = raw, bestResult = initial, calls = 1, granularity = 2, fixedPoint = units.length === 0;
  const attempts = [];
  while (units.length && calls < maxOracleCalls) {
    const chunk = Math.ceil(units.length / granularity);
    let reduced = false;
    for (let start = 0; start < units.length && calls < maxOracleCalls; start += chunk) {
      const candidateUnits = [...units.slice(0, start), ...units.slice(start + chunk)];
      const candidate = document ? JSON.stringify({...document, commands: candidateUnits}) : candidateUnits.join('');
      const result = inspectSyntheticTrace(candidate, functions);
      const matchedTarget = result.signatures.includes(target);
      calls++;
      attempts.push({oracleCall: calls, rawTextSha256: sha256(candidate), units: candidateUnits.length, matchedTarget, classification: result.classification, signatures: result.signatures});
      if (matchedTarget) {
        units = candidateUnits; bestRaw = candidate; bestResult = result;
        granularity = Math.max(2, granularity - 1); reduced = true; break;
      }
    }
    if (!units.length) fixedPoint = true;
    if (!reduced) {
      if (granularity >= units.length && calls < maxOracleCalls) {fixedPoint = true; break;}
      granularity = Math.min(units.length, granularity * 2);
    }
  }
  return freeze({schema: 'microgauge-offline-minimization/1', scope: 'synthetic-model-only', actionable: false, hardwareAccess: false,
    model, configuration: {version: FUZZ_VERSION, target, maxOracleCalls, algorithm: 'deterministic-chunk-deletion-v1', mode, limits: FUZZ_LIMITS},
    classification: bestResult.classification, target, original: {rawText: raw, rawTextSha256: sha256(raw), byteLength: size(raw), units: originalUnits, result: initial},
    minimized: {rawText: bestRaw, rawTextSha256: sha256(bestRaw), byteLength: size(bestRaw), units: units.length, result: bestResult},
    oracleCalls: calls, attempts, stoppingReason: fixedPoint ? 'deletion-fixed-point' : 'oracle-budget-exhausted', globallyMinimal: false,
    notice: 'Reduction preserves only the explicitly selected signature. Original provenance is retained as an assertion; the minimized trace is a derived input. Expected model refusal is not a discovered implementation bug.'});
}
