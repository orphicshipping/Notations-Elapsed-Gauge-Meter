/** Offline proposal data and asserted observations only. See spec/research-study-1.md. */
import {createHash} from 'node:crypto';
import {parseDocument} from './evidence.mjs';
import {contentSHA256} from './content-identity.mjs';
import {generateSyntheticTrace} from './offline-fuzz.mjs';

const freeze = value => {
  if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
};
export const RESEARCH_STUDY_SCHEMA = 'microgauge-research-study/1';
export const RESEARCH_REPORT_SCHEMA = 'microgauge-research-study-report/1';
const VALIDATION_SCHEMA = 'microgauge-research-study-validation/1';
const GENERATOR = 'microgauge-research-generator/1';
const HYPOTHESIS = 'Changing batch size may change elapsed time or energy for the same declared workload; the direction and physical effect are unknown.';
const NOTICE = 'Proposals are not executable workloads. Supplied observations and provenance are unverified assertions. Synthetic traces and logical ticks do not measure GPUs. Per-record ratios do not establish optimization, affordability, comparability, safety, or authorization.';
export const RESEARCH_LIMITS = freeze({
  maxInputBytes: 65536, maxDepth: 16, maxCandidates: 16, maxObservations: 64,
  maxIdentifierLength: 32, maxTextLength: 256, maxHypothesisLength: 512,
  maxModelLength: 120, maxWorkDefinitionLength: 120, maxSeed: 0xffffffff,
  maxBatchSize: 1024, maxPlannedRepetitions: 100, maxTraceSteps: 128,
  maxWork: Number.MAX_SAFE_INTEGER
});
const fields = freeze({
  study: ['schema', 'studyId', 'generation', 'candidates', 'observations'],
  generation: ['id', 'seed', 'count'],
  candidate: ['candidateId', 'kind', 'resourceId', 'workloadId', 'hypothesis', 'factor', 'plannedRepetitions', 'syntheticTrace'],
  factor: ['name', 'unit', 'baseline', 'candidate'],
  syntheticTrace: ['generator', 'seed', 'steps', 'scenario'],
  observation: ['observationId', 'candidateId', 'arm', 'resource', 'workload', 'configurationId', 'provenance', 'work', 'duration', 'energy', 'acquisitionCost'],
  resource: ['id', 'model', 'condition'], workload: ['id', 'revision'],
  provenance: ['kind', 'originKind', 'sourceId', 'description'],
  work: ['value', 'unit', 'definition', 'scopeId'], duration: ['value', 'unit', 'basis', 'scopeId'],
  energy: ['value', 'unit', 'boundary', 'scopeId'], acquisitionCost: ['amount', 'currency', 'scope', 'basis'],
  rate: ['status', 'value', 'unit', 'reasonCode'],
  report: ['schema', 'scope', 'actionable', 'hardwareAccess', 'provenanceVerified', 'optimizationClaimsVerified', 'source', 'contract', 'summary', 'candidates', 'observations', 'comparison', 'notice', 'reportSha256'],
  validation: ['schema', 'status', 'scope', 'actionable', 'hardwareAccess', 'provenanceVerified', 'studyId', 'candidateCount', 'observationCount', 'byteLength', 'rawTextSha256', 'contentSha256', 'contract']
});
const enums = freeze({
  scenario: ['valid', 'mixed', 'refusal'], arm: ['baseline', 'candidate'],
  condition: ['new', 'used', 'unknown'], provenanceKind: ['observed', 'replay', 'synthetic'],
  replayOrigin: ['observed', 'synthetic', 'unknown'], workUnit: ['item', 'byte', 'operation'],
  timeBasis: ['elapsed', 'device', 'unknown'], energyBoundary: ['gpu-board', 'system-wall', 'unknown'],
  costScope: ['device-acquisition', 'system-acquisition', 'unknown'], costBasis: ['paid', 'quoted', 'unknown']
});
const sizes = Object.freeze([1, 2, 4, 8, 16, 32]);

/** An inert tooling declaration and content identity, not physical evidence or authentication. */
export const RESEARCH_CONTRACT = freeze({
  id: 'microgauge-research-study-contract/1', encoding: 'microgauge-json-v1',
  inputSchema: RESEARCH_STUDY_SCHEMA, reportSchema: RESEARCH_REPORT_SCHEMA, validationSchema: VALIDATION_SCHEMA,
  authority: 'Offline proposal data and caller-asserted observations; no execution, hardware access, provenance verification or optimization qualification.',
  limits: RESEARCH_LIMITS, fields, enums,
  validation: {
    objectKeys: 'All listed keys required; no others. Optional values are explicit null.',
    identifierPattern: '^[A-Za-z][A-Za-z0-9_-]{0,31}$', currencyPattern: '^[A-Z]{3}$',
    text: 'Nonempty after trim; preserve accepted text exactly; no U+0000-U+001F or U+007F. Bounds are UTF-16 code units.',
    numbers: 'Finite nonnegative binary64 numbers; negative zero refused. Counts, work, seeds and batch sizes are bounded safe integers.',
    json: 'At most 65536 UTF-8 bytes and code units; parseDocument refuses decoded duplicate keys and nesting over 16.',
    candidates: '1-16 unique candidateId values; kind proposal; factor batch-size/items-per-batch; distinct baseline and candidate integers 1-1024; plannedRepetitions 1-100.',
    references: '0-64 unique observationId values. Each candidateId must exist. Non-null candidate resourceId and workloadId must match the observation.',
    generation: 'Null or generator ID, uint32 seed and count equal to candidates.length. Metadata is an unverified assertion.',
    provenance: 'Replay requires observed, synthetic or unknown originKind; other kinds require null. Supplied provenance is never upgraded or authenticated.',
    work: 'Null or nonnegative safe-integer value, declared work unit, definition and scopeId.',
    duration: 'Null or nonnegative finite seconds, declared basis and scopeId; no logical-tick conversion.',
    energy: 'Null or nonnegative finite joules, declared boundary and scopeId; no power integration or temporal reconstruction.',
    cost: 'Null or nonnegative finite amount, three-uppercase-letter currency syntax, scope and basis; inert asserted context only.'
  },
  generator: {
    id: GENERATOR, options: ['seed', 'count'], defaults: {seed: 1, count: 4},
    optionData: 'Plain Object.prototype or null-prototype records only; no symbols, hidden, accessor or unsupported fields; absent fields alone use defaults.',
    prng: {state: 'uint32', initialState: 'seed', multiplier: 1664525, increment: 1013904223,
      next: '(Math.imul(1664525, state) + 1013904223) >>> 0'},
    sizes, drawsPerCandidate: 4,
    draws: ['baselineIndex = next() % 6', 'candidateIndex = next() % 6; if equal, use (candidateIndex + 1) % 6 without another draw',
      'traceSeed = next()', 'traceSteps = 6 * (1 + (next() % 8))'],
    studyId: 'studySeed${seed}-n${count}', candidateId: 'candidate${index+1}',
    candidate: {kind: 'proposal', resourceId: null, workloadId: null, hypothesis: HYPOTHESIS,
      factorName: 'batch-size', factorUnit: 'items-per-batch', plannedRepetitions: 3,
      traceGenerator: 'offline-seeded-v1', traceScenario: 'valid'},
    observations: [], serialization: 'JSON.stringify; field insertion order follows fields.study, fields.generation, fields.candidate, fields.factor and fields.syntheticTrace; no trailing newline.',
    trace: 'Delegate exact seed/steps/scenario to unchanged generateSyntheticTrace; never execute the proposed experiment or add observations.'
  },
  analysis: {
    scope: 'offline-research-planning-and-assertion-analysis',
    rateOrder: ['workPerSecond', 'joulesPerWork', 'averagePower'],
    formulas: {workPerSecond: 'work.value / duration.value', joulesPerWork: 'energy.value / work.value', averagePower: 'energy.value / duration.value'},
    units: {workPerSecond: 'work ? work.unit + /s : null', joulesPerWork: 'work ? J/ + work.unit : null', averagePower: 'W'},
    reasonOrder: ['MISSING_INPUT', 'SCOPE_MISMATCH', 'UNKNOWN_TIME_BASIS', 'UNKNOWN_ENERGY_BOUNDARY', 'ZERO_DENOMINATOR', 'ARITHMETIC_RANGE'],
    missing: 'Either required input null yields unavailable/value null; null never becomes zero.',
    scopeRule: 'Compare input scopeId strings only within one observation; equality is an unverified interval assertion.',
    basis: 'A rate using duration refuses unknown timing basis; a rate using energy refuses unknown energy boundary.',
    arithmetic: 'Refuse zero denominator, nonfinite division or positive numerator underflowing to zero. Otherwise computed finite nonnegative binary64 ratio; zero numerator is allowed.',
    comparison: {status: 'refused', reasonCode: 'COMPARISON_NOT_SUPPORTED'},
    excludes: ['ranking', 'cross-record-aggregation', 'causal-inference', 'significance', 'cost-normalized-performance', 'currency-conversion', 'optimization-claims']
  },
  identity: 'SHA-256 of exact UTF-8 raw input, canonical parsed input, this contract and complete report excluding reportSha256. No signatures, origin verification or physical reproducibility claim.',
  notice: NOTICE
});
const contractIdentity = freeze({id: RESEARCH_CONTRACT.id, contentSha256: contentSHA256(RESEARCH_CONTRACT)});

export class ResearchStudyInputError extends TypeError {
  constructor(code, path, message) {
    super(`Invalid research study at ${path}: ${message}`);
    this.name = 'ResearchStudyInputError';
    this.code = code;
    this.path = path;
    this.classification = 'malformed-research-study';
  }
}
function requireInput(condition, code, path, message) {
  if (!condition) throw new ResearchStudyInputError(code, path, message);
}
const study = (condition, path, message) => requireInput(condition, 'INVALID_STUDY', path, message);
function exactObject(value, keys, path) {
  study(value !== null && typeof value === 'object' && !Array.isArray(value), path, 'expected an object');
  study(Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key)), path, 'expected exactly the specified members');
}
function identifier(value, path, code = 'INVALID_STUDY') {
  requireInput(typeof value === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(value), code, path, 'expected a 1-32 character ASCII identifier');
}
function text(value, path, limit = RESEARCH_LIMITS.maxTextLength) {
  study(typeof value === 'string' && value.trim().length > 0 && value.length <= limit && !/[\u0000-\u001f\u007f]/.test(value), path, `expected nonempty text of at most ${limit} code units without control characters`);
}
function integer(value, min, max, path, code = 'INVALID_STUDY') {
  requireInput(Number.isSafeInteger(value) && !Object.is(value, -0) && value >= min && value <= max, code, path, `expected an integer in [${min}, ${max}], excluding negative zero`);
}
function nonnegative(value, path) {
  study(typeof value === 'number' && Number.isFinite(value) && value >= 0 && !Object.is(value, -0), path, 'expected a finite nonnegative number, excluding negative zero');
}
function member(value, values, path) {study(values.includes(value), path, 'unsupported value');}
function nullableId(value, path) {if (value !== null) identifier(value, path);}
function candidate(value, path) {
  exactObject(value, fields.candidate, path);
  identifier(value.candidateId, `${path}.candidateId`);
  study(value.kind === 'proposal', `${path}.kind`, 'expected proposal');
  nullableId(value.resourceId, `${path}.resourceId`);
  nullableId(value.workloadId, `${path}.workloadId`);
  text(value.hypothesis, `${path}.hypothesis`, RESEARCH_LIMITS.maxHypothesisLength);
  exactObject(value.factor, fields.factor, `${path}.factor`);
  study(value.factor.name === 'batch-size', `${path}.factor.name`, 'expected batch-size');
  study(value.factor.unit === 'items-per-batch', `${path}.factor.unit`, 'expected items-per-batch');
  integer(value.factor.baseline, 1, RESEARCH_LIMITS.maxBatchSize, `${path}.factor.baseline`);
  integer(value.factor.candidate, 1, RESEARCH_LIMITS.maxBatchSize, `${path}.factor.candidate`);
  study(value.factor.candidate !== value.factor.baseline, `${path}.factor.candidate`, 'planned factor values must differ');
  integer(value.plannedRepetitions, 1, RESEARCH_LIMITS.maxPlannedRepetitions, `${path}.plannedRepetitions`);
  if (value.syntheticTrace !== null) {
    const trace = value.syntheticTrace, tracePath = `${path}.syntheticTrace`;
    exactObject(trace, fields.syntheticTrace, tracePath);
    study(trace.generator === 'offline-seeded-v1', `${tracePath}.generator`, 'expected offline-seeded-v1');
    integer(trace.seed, 0, RESEARCH_LIMITS.maxSeed, `${tracePath}.seed`);
    integer(trace.steps, 1, RESEARCH_LIMITS.maxTraceSteps, `${tracePath}.steps`);
    member(trace.scenario, enums.scenario, `${tracePath}.scenario`);
  }
}
function observation(value, path, candidates) {
  exactObject(value, fields.observation, path);
  identifier(value.observationId, `${path}.observationId`);
  identifier(value.candidateId, `${path}.candidateId`);
  study(candidates.has(value.candidateId), `${path}.candidateId`, 'candidate reference does not exist');
  const proposal = candidates.get(value.candidateId);
  member(value.arm, enums.arm, `${path}.arm`);
  exactObject(value.resource, fields.resource, `${path}.resource`);
  identifier(value.resource.id, `${path}.resource.id`);
  if (value.resource.model !== null) text(value.resource.model, `${path}.resource.model`, RESEARCH_LIMITS.maxModelLength);
  member(value.resource.condition, enums.condition, `${path}.resource.condition`);
  study(proposal.resourceId === null || proposal.resourceId === value.resource.id, `${path}.resource.id`, 'resource does not match candidate');
  exactObject(value.workload, fields.workload, `${path}.workload`);
  identifier(value.workload.id, `${path}.workload.id`);
  if (value.workload.revision !== null) text(value.workload.revision, `${path}.workload.revision`);
  study(proposal.workloadId === null || proposal.workloadId === value.workload.id, `${path}.workload.id`, 'workload does not match candidate');
  identifier(value.configurationId, `${path}.configurationId`);
  const provenance = value.provenance, provenancePath = `${path}.provenance`;
  exactObject(provenance, fields.provenance, provenancePath);
  member(provenance.kind, enums.provenanceKind, `${provenancePath}.kind`);
  if (provenance.kind === 'replay') member(provenance.originKind, enums.replayOrigin, `${provenancePath}.originKind`);
  else study(provenance.originKind === null, `${provenancePath}.originKind`, 'non-replay originKind must be null');
  identifier(provenance.sourceId, `${provenancePath}.sourceId`);
  text(provenance.description, `${provenancePath}.description`);
  if (value.work !== null) {
    const work = value.work, workPath = `${path}.work`;
    exactObject(work, fields.work, workPath);
    integer(work.value, 0, RESEARCH_LIMITS.maxWork, `${workPath}.value`);
    member(work.unit, enums.workUnit, `${workPath}.unit`);
    text(work.definition, `${workPath}.definition`, RESEARCH_LIMITS.maxWorkDefinitionLength);
    identifier(work.scopeId, `${workPath}.scopeId`);
  }
  if (value.duration !== null) {
    const duration = value.duration, durationPath = `${path}.duration`;
    exactObject(duration, fields.duration, durationPath);
    nonnegative(duration.value, `${durationPath}.value`);
    study(duration.unit === 's', `${durationPath}.unit`, 'expected s');
    member(duration.basis, enums.timeBasis, `${durationPath}.basis`);
    identifier(duration.scopeId, `${durationPath}.scopeId`);
  }
  if (value.energy !== null) {
    const energy = value.energy, energyPath = `${path}.energy`;
    exactObject(energy, fields.energy, energyPath);
    nonnegative(energy.value, `${energyPath}.value`);
    study(energy.unit === 'J', `${energyPath}.unit`, 'expected J');
    member(energy.boundary, enums.energyBoundary, `${energyPath}.boundary`);
    identifier(energy.scopeId, `${energyPath}.scopeId`);
  }
  if (value.acquisitionCost !== null) {
    const cost = value.acquisitionCost, costPath = `${path}.acquisitionCost`;
    exactObject(cost, fields.acquisitionCost, costPath);
    nonnegative(cost.amount, `${costPath}.amount`);
    study(typeof cost.currency === 'string' && /^[A-Z]{3}$/.test(cost.currency), `${costPath}.currency`, 'expected three uppercase ASCII letters');
    member(cost.scope, enums.costScope, `${costPath}.scope`);
    member(cost.basis, enums.costBasis, `${costPath}.basis`);
  }
}

/** Entire study validates before hashing, arithmetic or delegated trace generation. */
export function parseResearchStudy(rawText) {
  requireInput(typeof rawText === 'string', 'INPUT_TYPE', '$', 'input must be JSON text');
  requireInput(rawText.length <= RESEARCH_LIMITS.maxInputBytes && Buffer.byteLength(rawText, 'utf8') <= RESEARCH_LIMITS.maxInputBytes,
    'INPUT_LIMIT', '$', 'input exceeds 65,536 UTF-8 bytes or code units');
  let document;
  try {document = parseDocument(rawText);} catch (error) {
    const knownGuard = error instanceof TypeError && [
      'Invalid scientific evidence: duplicate object member or malformed object',
      'Invalid scientific evidence: nesting limit exceeded'
    ].includes(error.message);
    if (error instanceof SyntaxError || knownGuard) throw new ResearchStudyInputError('INVALID_JSON', '$', 'malformed JSON, duplicate member or excessive nesting');
    throw error;
  }
  exactObject(document, fields.study, '$');
  study(document.schema === RESEARCH_STUDY_SCHEMA, '$.schema', `expected ${RESEARCH_STUDY_SCHEMA}`);
  identifier(document.studyId, '$.studyId');
  study(Array.isArray(document.candidates) && document.candidates.length >= 1 && document.candidates.length <= RESEARCH_LIMITS.maxCandidates,
    '$.candidates', 'expected 1-16 candidates');
  study(Array.isArray(document.observations) && document.observations.length <= RESEARCH_LIMITS.maxObservations,
    '$.observations', 'expected 0-64 observations');
  if (document.generation !== null) {
    exactObject(document.generation, fields.generation, '$.generation');
    study(document.generation.id === GENERATOR, '$.generation.id', `expected ${GENERATOR}`);
    integer(document.generation.seed, 0, RESEARCH_LIMITS.maxSeed, '$.generation.seed');
    integer(document.generation.count, 1, RESEARCH_LIMITS.maxCandidates, '$.generation.count');
    study(document.generation.count === document.candidates.length, '$.generation.count', 'count must match candidates.length');
  }
  const candidates = new Map();
  for (const [index, value] of document.candidates.entries()) {
    const path = `$.candidates[${index}]`;
    candidate(value, path);
    study(!candidates.has(value.candidateId), `${path}.candidateId`, 'duplicate candidate ID');
    candidates.set(value.candidateId, value);
  }
  const observationIds = new Set();
  for (const [index, value] of document.observations.entries()) {
    const path = `$.observations[${index}]`;
    observation(value, path, candidates);
    study(!observationIds.has(value.observationId), `${path}.observationId`, 'duplicate observation ID');
    observationIds.add(value.observationId);
  }
  return freeze(document);
}
const sha256 = text => createHash('sha256').update(text, 'utf8').digest('hex');
const sourceIdentity = (rawText, document) => ({studyId: document.studyId, rawText,
  byteLength: Buffer.byteLength(rawText, 'utf8'), rawTextSha256: sha256(rawText), contentSha256: contentSHA256(document)});

export function validateResearchStudy(rawText) {
  const document = parseResearchStudy(rawText);
  const {byteLength, rawTextSha256, contentSha256} = sourceIdentity(rawText, document);
  return freeze({schema: VALIDATION_SCHEMA, status: 'valid', scope: 'offline-research-schema-only',
    actionable: false, hardwareAccess: false, provenanceVerified: false, studyId: document.studyId,
    candidateCount: document.candidates.length, observationCount: document.observations.length,
    byteLength, rawTextSha256, contentSha256, contract: contractIdentity});
}

function generatorOptions(options) {
  requireInput(options !== null && typeof options === 'object' && !Array.isArray(options) &&
    [Object.prototype, null].includes(Object.getPrototypeOf(options)), 'INVALID_OPTIONS', '$.options', 'expected a plain data object');
  const descriptors = Object.getOwnPropertyDescriptors(options);
  requireInput(Object.getOwnPropertySymbols(options).length === 0 && Object.entries(descriptors).every(([key, value]) =>
    ['seed', 'count'].includes(key) && Object.hasOwn(value, 'value') && value.enumerable),
  'INVALID_OPTIONS', '$.options', 'only enumerable seed and count data fields are supported');
  // Read descriptor values only after checking the entire object; never invoke an accessor.
  const seed = Object.hasOwn(descriptors, 'seed') ? descriptors.seed.value : 1;
  const count = Object.hasOwn(descriptors, 'count') ? descriptors.count.value : 4;
  integer(seed, 0, RESEARCH_LIMITS.maxSeed, '$.options.seed', 'INVALID_OPTIONS');
  integer(count, 1, RESEARCH_LIMITS.maxCandidates, '$.options.count', 'INVALID_OPTIONS');
  return {seed, count};
}
export function generateResearchStudy(options = {}) {
  const {seed, count} = generatorOptions(options);
  let state = seed;
  const next = () => {state = (Math.imul(1664525, state) + 1013904223) >>> 0; return state;};
  const candidates = [];
  for (let index = 0; index < count; index++) {
    const baselineIndex = next() % sizes.length;
    let candidateIndex = next() % sizes.length;
    if (candidateIndex === baselineIndex) candidateIndex = (candidateIndex + 1) % sizes.length;
    const traceSeed = next(), traceSteps = 6 * (1 + (next() % 8));
    candidates.push({candidateId: `candidate${index + 1}`, kind: 'proposal', resourceId: null, workloadId: null,
      hypothesis: HYPOTHESIS, factor: {name: 'batch-size', unit: 'items-per-batch', baseline: sizes[baselineIndex], candidate: sizes[candidateIndex]},
      plannedRepetitions: 3, syntheticTrace: {generator: 'offline-seeded-v1', seed: traceSeed, steps: traceSteps, scenario: 'valid'}});
  }
  return JSON.stringify({schema: RESEARCH_STUDY_SCHEMA, studyId: `studySeed${seed}-n${count}`,
    generation: {id: GENERATOR, seed, count}, candidates, observations: []});
}

function ratio(numerator, denominator, unit, duration = null, energy = null) {
  const refused = reasonCode => ({status: 'refused', value: null, unit, reasonCode});
  if (numerator === null || denominator === null) return {status: 'unavailable', value: null, unit, reasonCode: 'MISSING_INPUT'};
  if (numerator.scopeId !== denominator.scopeId) return refused('SCOPE_MISMATCH');
  if (duration !== null && duration.basis === 'unknown') return refused('UNKNOWN_TIME_BASIS');
  if (energy !== null && energy.boundary === 'unknown') return refused('UNKNOWN_ENERGY_BOUNDARY');
  if (denominator.value === 0) return refused('ZERO_DENOMINATOR');
  const value = numerator.value / denominator.value;
  if (!Number.isFinite(value) || (numerator.value > 0 && value === 0)) return refused('ARITHMETIC_RANGE');
  return {status: 'computed', value, unit, reasonCode: null};
}
export function analyzeResearchStudy(rawText) {
  const document = parseResearchStudy(rawText);
  const observations = document.observations.map(observation => {
    const {work, duration, energy} = observation;
    return {observation, rates: {
      workPerSecond: ratio(work, duration, work === null ? null : `${work.unit}/s`, duration),
      joulesPerWork: ratio(energy, work, work === null ? null : `J/${work.unit}`, null, energy),
      averagePower: ratio(energy, duration, 'W', duration, energy)
    }};
  });
  const report = {schema: RESEARCH_REPORT_SCHEMA, scope: 'offline-research-planning-and-assertion-analysis',
    actionable: false, hardwareAccess: false, provenanceVerified: false, optimizationClaimsVerified: false,
    source: sourceIdentity(rawText, document), contract: contractIdentity,
    summary: {candidateCount: document.candidates.length, observationCount: document.observations.length},
    candidates: document.candidates, observations, comparison: {status: 'refused', reasonCode: 'COMPARISON_NOT_SUPPORTED'}, notice: NOTICE};
  return freeze({...report, reportSha256: contentSHA256(report)});
}
export function generateResearchCandidateTrace(rawText, candidateId) {
  const document = parseResearchStudy(rawText);
  identifier(candidateId, '$.candidateId');
  const candidate = document.candidates.find(candidate => candidate.candidateId === candidateId);
  requireInput(candidate !== undefined, 'CANDIDATE_NOT_FOUND', '$.candidateId', 'candidate does not exist');
  requireInput(candidate.syntheticTrace !== null, 'TRACE_UNAVAILABLE', '$.candidateId', 'candidate has no synthetic trace descriptor');
  const {seed, steps, scenario} = candidate.syntheticTrace;
  return generateSyntheticTrace({seed, steps, scenario});
}
