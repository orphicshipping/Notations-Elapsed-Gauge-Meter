import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile, mkdtemp, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {
  RESEARCH_STUDY_SCHEMA, RESEARCH_REPORT_SCHEMA, RESEARCH_LIMITS, RESEARCH_CONTRACT,
  ResearchStudyInputError, parseResearchStudy, validateResearchStudy, generateResearchStudy,
  analyzeResearchStudy, generateResearchCandidateTrace
} from '../src/research-study.mjs';
import {contentSHA256} from '../src/content-identity.mjs';
import {generateSyntheticTrace} from '../src/offline-fuzz.mjs';
import {parseSimulatedTrace, analyzeSimulatedTrace} from '../src/simulated-interface.mjs';

const fixtureRaw = await readFile(new URL('./fixtures/research-study/synthetic-metrics.json', import.meta.url), 'utf8');
const fixture = () => JSON.parse(fixtureRaw);
const raw = value => JSON.stringify(value);
const sha = text => createHash('sha256').update(text, 'utf8').digest('hex');
const parseMutation = mutate => {const value = fixture(); mutate(value); return parseResearchStudy(raw(value));};
const analyzeMutation = mutate => {const value = fixture(); mutate(value.observations[0], value); return analyzeResearchStudy(raw(value));};
const rates = mutate => analyzeMutation(mutate).observations[0].rates;
function inputError(fn, code = 'INVALID_STUDY', path) {
  assert.throws(fn, error => error instanceof ResearchStudyInputError && error instanceof TypeError &&
    error.name === 'ResearchStudyInputError' && error.classification === 'malformed-research-study' &&
    error.code === code && (path === undefined || error.path === path));
}
function frozen(value) {
  if (value !== null && typeof value === 'object') {
    assert.ok(Object.isFrozen(value));
    for (const child of Object.values(value)) frozen(child);
  }
}
function numericData(value) {
  if (typeof value === 'number') assert.ok(Number.isFinite(value) && !Object.is(value, -0));
  if (value !== null && typeof value === 'object') for (const child of Object.values(value)) numericData(child);
}
function expectedRate(status, value, unit, reasonCode) {return {status, value, unit, reasonCode};}
const computed = (value, unit) => expectedRate('computed', value, unit, null);
const refused = (reason, unit) => expectedRate('refused', null, unit, reason);
const unavailable = unit => expectedRate('unavailable', null, unit, 'MISSING_INPUT');

test('R1: frozen contract, exact report shapes and explicitly invented dimensional fixture', () => {
  const document = parseResearchStudy(fixtureRaw), report = analyzeResearchStudy(fixtureRaw);
  const validation = validateResearchStudy(fixtureRaw);
  frozen(RESEARCH_CONTRACT); frozen(RESEARCH_LIMITS); frozen(document); frozen(report); frozen(validation);
  assert.equal(RESEARCH_STUDY_SCHEMA, 'microgauge-research-study/1');
  assert.equal(RESEARCH_REPORT_SCHEMA, 'microgauge-research-study-report/1');
  assert.deepEqual(document, fixture());
  assert.deepEqual(Object.keys(report), RESEARCH_CONTRACT.fields.report);
  assert.deepEqual(Object.keys(validation), RESEARCH_CONTRACT.fields.validation);
  assert.equal(validation.status, 'valid');
  assert.equal(validation.scope, 'offline-research-schema-only');
  assert.equal(report.scope, 'offline-research-planning-and-assertion-analysis');
  for (const record of [report, validation]) {
    assert.equal(record.actionable, false); assert.equal(record.hardwareAccess, false); assert.equal(record.provenanceVerified, false);
  }
  assert.equal(report.optimizationClaimsVerified, false);
  assert.deepEqual(report.summary, {candidateCount: 1, observationCount: 1});
  assert.deepEqual(report.candidates, document.candidates);
  assert.deepEqual(report.observations[0].observation, document.observations[0]);
  assert.deepEqual(report.observations[0].rates, {
    workPerSecond: computed(50, 'item/s'), joulesPerWork: computed(0.1, 'J/item'), averagePower: computed(5, 'W')
  });
  assert.deepEqual(Object.keys(report.observations[0]), ['observation', 'rates']);
  assert.deepEqual(Object.keys(report.observations[0].rates), ['workPerSecond', 'joulesPerWork', 'averagePower']);
  for (const rate of Object.values(report.observations[0].rates)) assert.deepEqual(Object.keys(rate), ['status', 'value', 'unit', 'reasonCode']);
  assert.deepEqual(report.comparison, {status: 'refused', reasonCode: 'COMPARISON_NOT_SUPPORTED'});
  assert.match(report.notice, /unverified assertions/);
  assert.match(report.notice, /do not measure GPUs/);
  assert.match(document.observations[0].provenance.description, /invented test data; no purchase or physical experiment/);
  assert.throws(() => {document.observations[0].work.value = 3;}, TypeError);
  assert.deepEqual(analyzeResearchStudy(fixtureRaw), report);
  numericData(report);
});

test('R2: raw UTF-8 identity, canonical content identity, contract and complete report hash stay distinct', () => {
  const reordered = {observations: fixture().observations, candidates: fixture().candidates, generation: null,
    studyId: fixture().studyId, schema: RESEARCH_STUDY_SCHEMA};
  const compact = raw(reordered), first = analyzeResearchStudy(fixtureRaw), second = analyzeResearchStudy(compact);
  assert.equal(first.source.rawText, fixtureRaw);
  assert.equal(first.source.byteLength, Buffer.byteLength(fixtureRaw, 'utf8'));
  assert.equal(first.source.rawTextSha256, sha(fixtureRaw));
  assert.notEqual(first.source.rawTextSha256, second.source.rawTextSha256);
  assert.equal(first.source.contentSha256, second.source.contentSha256);
  assert.equal(first.source.contentSha256, contentSHA256(fixture()));
  assert.notEqual(first.reportSha256, second.reportSha256);
  const {reportSha256, ...body} = first;
  assert.equal(reportSha256, contentSHA256(body));
  assert.deepEqual(first.contract, {id: RESEARCH_CONTRACT.id, contentSha256: contentSHA256(RESEARCH_CONTRACT)});
  assert.equal(validateResearchStudy(fixtureRaw).contentSha256, first.source.contentSha256);
  const changed = fixture(); changed.observations[0].work.value++;
  assert.notEqual(analyzeResearchStudy(raw(changed)).source.contentSha256, first.source.contentSha256);
  const hypothesis = fixture(); hypothesis.candidates[0].hypothesis = '  Invented é / e\u0301 hypothesis  ';
  assert.equal(parseResearchStudy(raw(hypothesis)).candidates[0].hypothesis, hypothesis.candidates[0].hypothesis);
  const unicode = analyzeResearchStudy(raw(hypothesis));
  assert.equal(unicode.source.byteLength, Buffer.byteLength(raw(hypothesis), 'utf8'));
  assert.ok(unicode.source.byteLength > raw(hypothesis).length);
});

test('R3: typed raw input, decoded duplicate, malformed JSON, BOM, depth and byte/code-unit boundaries', () => {
  for (const value of [null, {}, [], 42, true, Buffer.from('{}')]) inputError(() => parseResearchStudy(value), 'INPUT_TYPE', '$');
  for (const value of ['', '{', '\ufeff' + fixtureRaw, fixtureRaw + ' false', fixtureRaw.replace('"schema":', '"sch\\u0065ma":"duplicate","schema":'),
    fixtureRaw.replace('"baseline": 1', '"base\\u006cine": 0,"baseline": 1'), '['.repeat(17) + '0' + ']'.repeat(17)]) {
    inputError(() => parseResearchStudy(value), 'INVALID_JSON', '$');
  }
  inputError(() => parseResearchStudy('['.repeat(16) + '0' + ']'.repeat(16)), 'INVALID_STUDY', '$');
  const base = generateResearchStudy({count: 1});
  const atCap = base + ' '.repeat(RESEARCH_LIMITS.maxInputBytes - Buffer.byteLength(base));
  assert.equal(Buffer.byteLength(atCap), 65536);
  assert.equal(parseResearchStudy(atCap).candidates.length, 1);
  inputError(() => parseResearchStudy(atCap + ' '), 'INPUT_LIMIT', '$');
  const multiByte = '"' + 'é'.repeat(32768) + '"';
  assert.ok(multiByte.length < 65536);
  inputError(() => parseResearchStudy(multiByte), 'INPUT_LIMIT', '$');
  inputError(() => parseResearchStudy(' '.repeat(65537)), 'INPUT_LIMIT', '$');
});

test('R4: every required envelope/nested key is closed and null is distinct from omission', () => {
  const paths = [[], ['candidates', 0], ['candidates', 0, 'factor'], ['candidates', 0, 'syntheticTrace'],
    ['observations', 0], ...['resource', 'workload', 'provenance', 'work', 'duration', 'energy', 'acquisitionCost'].map(key => ['observations', 0, key])];
  const get = (value, path) => path.reduce((item, key) => item[key], value);
  for (const path of paths) {
    for (const key of Object.keys(get(fixture(), path))) {
      inputError(() => parseMutation(value => {delete get(value, path)[key];}));
    }
    inputError(() => parseMutation(value => {get(value, path).unsupported = null;}));
  }
  for (const key of ['id', 'seed', 'count']) {
    const value = JSON.parse(generateResearchStudy()); delete value.generation[key];
    inputError(() => parseResearchStudy(raw(value)));
  }
  for (const value of [null, true, 0, '', [], {}]) inputError(() => parseResearchStudy(raw(value)));
  for (const value of [null, true, 1, 'object', []]) {
    inputError(() => parseMutation(d => {d.candidates[0].factor = value;}));
    inputError(() => parseMutation(d => {d.observations[0].resource = value;}));
  }
  inputError(() => parseMutation(d => {d.schema = 'microgauge-evidence/1';}), 'INVALID_STUDY', '$.schema');
  inputError(() => parseResearchStudy(fixtureRaw.replace('"generation": null', '"__proto__":{},"generation":null')));
  const document = parseMutation(d => {
    d.candidates[0].resourceId = null; d.candidates[0].workloadId = null; d.candidates[0].syntheticTrace = null;
    const o = d.observations[0]; o.resource.model = null; o.workload.revision = null;
    o.work = null; o.duration = null; o.energy = null; o.acquisitionCost = null;
  });
  assert.equal(document.observations[0].work, null);
  const report = analyzeResearchStudy(raw(document));
  assert.deepEqual(report.observations[0].rates, {workPerSecond: unavailable(null), joulesPerWork: unavailable(null), averagePower: unavailable('W')});
});

test('R5: identifiers, text, references, uniqueness and generation metadata refuse mismatches', () => {
  for (const value of ['', '9start', 'a b', 'a/b', 'a.b', 'é', 'a'.repeat(33), null, 1]) {
    inputError(() => parseMutation(d => {d.studyId = value;}), 'INVALID_STUDY', '$.studyId');
    inputError(() => parseMutation(d => {d.observations[0].work.scopeId = value;}));
    if (value !== null) inputError(() => parseMutation(d => {d.candidates[0].resourceId = value;}));
  }
  assert.equal(parseMutation(d => {d.studyId = 'A' + 'a'.repeat(31);}).studyId.length, 32);
  for (const value of ['', ' \t ', 'a\n', 'a\u0000', 'a\u007f', 2, null, 'a'.repeat(513)]) {
    inputError(() => parseMutation(d => {d.candidates[0].hypothesis = value;}));
  }
  for (const [key, limit] of [['model', 120], ['definition', 120], ['revision', 256], ['description', 256]]) {
    const target = o => key === 'model' ? o.resource : key === 'definition' ? o.work : key === 'revision' ? o.workload : o.provenance;
    assert.ok(parseMutation(d => {target(d.observations[0])[key] = 'x'.repeat(limit);}));
    inputError(() => parseMutation(d => {target(d.observations[0])[key] = 'x'.repeat(limit + 1);}));
  }
  inputError(() => parseMutation(d => {d.candidates.push(structuredClone(d.candidates[0]));}), 'INVALID_STUDY', '$.candidates[1].candidateId');
  inputError(() => parseMutation(d => {d.observations.push(structuredClone(d.observations[0]));}), 'INVALID_STUDY', '$.observations[1].observationId');
  inputError(() => parseMutation(d => {d.observations[0].candidateId = 'missing';}), 'INVALID_STUDY', '$.observations[0].candidateId');
  inputError(() => parseMutation(d => {d.observations[0].resource.id = 'other';}), 'INVALID_STUDY', '$.observations[0].resource.id');
  inputError(() => parseMutation(d => {d.observations[0].workload.id = 'other';}), 'INVALID_STUDY', '$.observations[0].workload.id');
  assert.ok(parseMutation(d => {d.candidates[0].resourceId = null; d.candidates[0].workloadId = null;}));
  for (const generation of [{id: 'other', seed: 1, count: 1}, {id: 'microgauge-research-generator/1', seed: -1, count: 1},
    {id: 'microgauge-research-generator/1', seed: 1, count: 2}, {id: 'microgauge-research-generator/1', seed: 1, count: 1, more: 1}]) {
    inputError(() => parseMutation(d => {d.generation = generation;}));
  }
  // Generation metadata is only an assertion: it neither authenticates candidates nor excludes supplied observations.
  assert.equal(parseMutation(d => {d.generation = {id: 'microgauge-research-generator/1', seed: 1, count: 1};}).observations.length, 1);
});

test('R6: numeric domains, negative zero, finite bounds and exact units are enforced before analysis', () => {
  const integerTargets = [
    [d => d.candidates[0].factor, 'baseline', 1, 1024], [d => d.candidates[0].factor, 'candidate', 1, 1024],
    [d => d.candidates[0], 'plannedRepetitions', 1, 100], [d => d.candidates[0].syntheticTrace, 'seed', 0, 0xffffffff],
    [d => d.candidates[0].syntheticTrace, 'steps', 1, 128], [d => d.observations[0].work, 'value', 0, Number.MAX_SAFE_INTEGER]
  ];
  for (const [target, key, min, max] of integerTargets) {
    for (const value of [min - 1, max + 1, 0.5, null, '1', true]) inputError(() => parseMutation(d => {target(d)[key] = value;}));
    for (const value of [min, max]) assert.ok(parseMutation(d => {
      if (key === 'candidate') d.candidates[0].factor.baseline = 2;
      target(d)[key] = value;
    }));
  }
  inputError(() => parseMutation(d => {d.candidates[0].factor.candidate = d.candidates[0].factor.baseline;}));
  for (const key of ['duration', 'energy', 'acquisitionCost']) {
    const member = key === 'acquisitionCost' ? 'amount' : 'value';
    for (const value of [-1, null, '1', true]) inputError(() => parseMutation(d => {d.observations[0][key][member] = value;}));
    for (const value of [0, Number.MIN_VALUE, 0.5, Number.MAX_VALUE]) assert.ok(parseMutation(d => {d.observations[0][key][member] = value;}));
  }
  // JSON.stringify would erase -0 or map nonfinite numbers to null, so use exact numeric lexemes.
  const source = raw(fixture());
  for (const token of ['-0', '1e999', '-1e999']) {
    for (const needle of ['"baseline":1', '"candidate":2', '"plannedRepetitions":3', '"seed":42', '"steps":12',
      '"value":100', '"value":2', '"value":10', '"amount":40']) {
      const mutated = source.replace(new RegExp(needle + '(?=[,}])'), needle.slice(0, needle.indexOf(':') + 1) + token);
      assert.notEqual(mutated, source); inputError(() => analyzeResearchStudy(mutated));
    }
  }
  for (const mutate of [d => {d.candidates[0].kind = 'execution';}, d => {d.candidates[0].factor.name = 'gpu-clock';},
    d => {d.candidates[0].factor.unit = 'MHz';}, d => {d.candidates[0].syntheticTrace.generator = 'other';},
    d => {d.candidates[0].syntheticTrace.scenario = 'native';}, d => {d.observations[0].arm = 'both';},
    d => {d.observations[0].resource.condition = 'refurbished';}, d => {d.observations[0].work.unit = 'FLOP';},
    d => {d.observations[0].duration.unit = 'logical-tick';}, d => {d.observations[0].duration.basis = 'wall-ish';},
    d => {d.observations[0].energy.unit = 'W';}, d => {d.observations[0].energy.boundary = 'sensor';},
    d => {d.observations[0].acquisitionCost.currency = 'usd';}, d => {d.observations[0].acquisitionCost.scope = 'running-cost';},
    d => {d.observations[0].acquisitionCost.basis = 'converted';}]) inputError(() => parseMutation(mutate));
  assert.equal(parseMutation(d => {d.observations[0].acquisitionCost.currency = 'ZZZ';}).observations[0].acquisitionCost.currency, 'ZZZ');
});

test('R7: all provenance assertions retain exact origin, timing, energy, work and cost context', () => {
  for (const [kind, origins] of [['observed', [null]], ['synthetic', [null]], ['replay', ['observed', 'synthetic', 'unknown']]]) {
    for (const originKind of origins) {
      const report = analyzeMutation(o => {o.provenance.kind = kind; o.provenance.originKind = originKind;});
      const observation = report.observations[0].observation;
      assert.equal(observation.provenance.kind, kind); assert.equal(observation.provenance.originKind, originKind);
      assert.equal(report.provenanceVerified, false); assert.equal(report.optimizationClaimsVerified, false);
      assert.deepEqual(report.observations[0].rates, analyzeResearchStudy(fixtureRaw).observations[0].rates);
      for (const key of ['duration', 'energy', 'work', 'configurationId', 'acquisitionCost']) assert.deepEqual(observation[key], fixture().observations[0][key]);
    }
  }
  for (const [kind, originKind] of [['observed', 'observed'], ['synthetic', 'synthetic'], ['replay', null], ['replay', 'replay'], ['qualified', null]]) {
    inputError(() => parseMutation(d => {d.observations[0].provenance.kind = kind; d.observations[0].provenance.originKind = originKind;}));
  }
  for (const unit of ['item', 'byte', 'operation']) {
    const report = analyzeMutation(o => {o.work.unit = unit; o.duration.basis = 'device'; o.energy.boundary = 'system-wall';});
    assert.deepEqual(report.observations[0].rates, {workPerSecond: computed(50, `${unit}/s`), joulesPerWork: computed(0.1, `J/${unit}`), averagePower: computed(5, 'W')});
    assert.equal(report.observations[0].observation.duration.basis, 'device');
    assert.equal(report.observations[0].observation.energy.boundary, 'system-wall');
  }
});

test('R8: missing inputs remain unavailable with dimensional units; separate available rates survive', () => {
  assert.deepEqual(rates(o => {o.work = null;}), {workPerSecond: unavailable(null), joulesPerWork: unavailable(null), averagePower: computed(5, 'W')});
  assert.deepEqual(rates(o => {o.duration = null;}), {workPerSecond: unavailable('item/s'), joulesPerWork: computed(0.1, 'J/item'), averagePower: unavailable('W')});
  assert.deepEqual(rates(o => {o.energy = null;}), {workPerSecond: computed(50, 'item/s'), joulesPerWork: unavailable('J/item'), averagePower: unavailable('W')});
  assert.deepEqual(rates(o => {o.work = null; o.duration = null; o.energy = null;}),
    {workPerSecond: unavailable(null), joulesPerWork: unavailable(null), averagePower: unavailable('W')});
  assert.deepEqual(rates(o => {o.acquisitionCost = null;}), rates(() => {}));
});

test('R9: scope, timing, energy and denominator refusals have exact deterministic precedence', () => {
  assert.deepEqual(rates(o => {o.work.scopeId = 'other';}), {
    workPerSecond: refused('SCOPE_MISMATCH', 'item/s'), joulesPerWork: refused('SCOPE_MISMATCH', 'J/item'), averagePower: computed(5, 'W')
  });
  assert.deepEqual(rates(o => {o.duration.scopeId = 'other';}), {
    workPerSecond: refused('SCOPE_MISMATCH', 'item/s'), joulesPerWork: computed(0.1, 'J/item'), averagePower: refused('SCOPE_MISMATCH', 'W')
  });
  assert.deepEqual(rates(o => {o.energy.scopeId = 'other';}), {
    workPerSecond: computed(50, 'item/s'), joulesPerWork: refused('SCOPE_MISMATCH', 'J/item'), averagePower: refused('SCOPE_MISMATCH', 'W')
  });
  assert.deepEqual(rates(o => {o.duration.basis = 'unknown';}), {
    workPerSecond: refused('UNKNOWN_TIME_BASIS', 'item/s'), joulesPerWork: computed(0.1, 'J/item'), averagePower: refused('UNKNOWN_TIME_BASIS', 'W')
  });
  assert.deepEqual(rates(o => {o.energy.boundary = 'unknown';}), {
    workPerSecond: computed(50, 'item/s'), joulesPerWork: refused('UNKNOWN_ENERGY_BOUNDARY', 'J/item'), averagePower: refused('UNKNOWN_ENERGY_BOUNDARY', 'W')
  });
  assert.deepEqual(rates(o => {o.duration.value = 0;}), {
    workPerSecond: refused('ZERO_DENOMINATOR', 'item/s'), joulesPerWork: computed(0.1, 'J/item'), averagePower: refused('ZERO_DENOMINATOR', 'W')
  });
  assert.deepEqual(rates(o => {o.work.value = 0;}), {
    workPerSecond: computed(0, 'item/s'), joulesPerWork: refused('ZERO_DENOMINATOR', 'J/item'), averagePower: computed(5, 'W')
  });
  const value = fixture(), o = value.observations[0];
  o.work.value = 0; o.duration.value = 0; o.energy.value = 0;
  o.duration.basis = 'unknown'; o.energy.boundary = 'unknown'; o.work.scopeId = 'different';
  let r = analyzeResearchStudy(raw(value)).observations[0].rates;
  assert.equal(r.workPerSecond.reasonCode, 'SCOPE_MISMATCH'); assert.equal(r.joulesPerWork.reasonCode, 'SCOPE_MISMATCH');
  assert.equal(r.averagePower.reasonCode, 'UNKNOWN_TIME_BASIS');
  o.work.scopeId = o.duration.scopeId; o.duration.basis = 'elapsed';
  r = analyzeResearchStudy(raw(value)).observations[0].rates;
  assert.equal(r.workPerSecond.reasonCode, 'ZERO_DENOMINATOR');
  assert.equal(r.joulesPerWork.reasonCode, 'UNKNOWN_ENERGY_BOUNDARY'); assert.equal(r.averagePower.reasonCode, 'UNKNOWN_ENERGY_BOUNDARY');
  o.energy.boundary = 'gpu-board';
  assert.ok(Object.values(analyzeResearchStudy(raw(value)).observations[0].rates).every(x => x.reasonCode === 'ZERO_DENOMINATOR'));
  o.work = null; o.duration.basis = 'unknown';
  assert.equal(analyzeResearchStudy(raw(value)).observations[0].rates.workPerSecond.reasonCode, 'MISSING_INPUT');
  o.energy.scopeId = 'different';
  assert.equal(analyzeResearchStudy(raw(value)).observations[0].rates.averagePower.reasonCode, 'SCOPE_MISMATCH');
});

test('R10: reachable binary64 overflow and underflow refuse, subnormal values and genuine zero remain explicit', () => {
  assert.equal(rates(o => {o.duration.value = Number.MIN_VALUE;}).workPerSecond.reasonCode, 'ARITHMETIC_RANGE');
  assert.equal(rates(o => {o.duration.value = Number.MIN_VALUE;}).averagePower.reasonCode, 'ARITHMETIC_RANGE');
  assert.equal(rates(o => {o.energy.value = Number.MIN_VALUE;}).joulesPerWork.reasonCode, 'ARITHMETIC_RANGE');
  assert.equal(rates(o => {o.energy.value = Number.MIN_VALUE; o.duration.value = 2;}).averagePower.reasonCode, 'ARITHMETIC_RANGE');
  assert.equal(rates(o => {o.energy.value = Number.MAX_VALUE; o.duration.value = 0.5;}).averagePower.reasonCode, 'ARITHMETIC_RANGE');
  assert.deepEqual(rates(o => {o.energy.value = 0;}), {workPerSecond: computed(50, 'item/s'), joulesPerWork: computed(0, 'J/item'), averagePower: computed(0, 'W')});
  const tiny = rates(o => {o.work.value = 1; o.duration.value = Number.MAX_VALUE; o.energy.value = Number.MIN_VALUE;});
  assert.deepEqual(tiny.workPerSecond, computed(1 / Number.MAX_VALUE, 'item/s'));
  assert.deepEqual(tiny.joulesPerWork, computed(Number.MIN_VALUE, 'J/item'));
  assert.equal(tiny.averagePower.reasonCode, 'ARITHMETIC_RANGE');
  const large = rates(o => {o.work.value = 1; o.duration.value = 1; o.energy.value = Number.MAX_VALUE;});
  assert.deepEqual(large.joulesPerWork, computed(Number.MAX_VALUE, 'J/item'));
  assert.deepEqual(large.averagePower, computed(Number.MAX_VALUE, 'W'));
  // Positive integral work / finite duration cannot underflow to zero; energy / positive integral work cannot overflow.
  assert.ok(1 / Number.MAX_VALUE > 0);
  for (const work of [1, Number.MAX_SAFE_INTEGER]) {
    const report = analyzeMutation(o => {o.work.value = work; o.energy.value = Number.MAX_VALUE; o.duration.value = Number.MAX_VALUE;});
    numericData(report);
    assert.equal(report.observations[0].rates.workPerSecond.status, 'computed');
    assert.equal(report.observations[0].rates.joulesPerWork.status, 'computed');
    assert.deepEqual(JSON.parse(raw(report)), report);
  }
});

// Independent exact-integer recurrence, rather than copying the implementation's Math.imul arithmetic.
function expectedPlan(seed, count) {
  let state = BigInt(seed);
  const draw = () => {state = (1664525n * state + 1013904223n) % 4294967296n; return Number(state);};
  const sizes = [1, 2, 4, 8, 16, 32], candidates = [];
  for (let i = 0; i < count; i++) {
    const baseline = draw() % 6;
    let proposed = draw() % 6;
    if (proposed === baseline) proposed = (proposed + 1) % 6;
    const seed = draw(), steps = 6 * (1 + draw() % 8);
    candidates.push({candidateId: `candidate${i + 1}`, kind: 'proposal', resourceId: null, workloadId: null,
      hypothesis: 'Changing batch size may change elapsed time or energy for the same declared workload; the direction and physical effect are unknown.',
      factor: {name: 'batch-size', unit: 'items-per-batch', baseline: sizes[baseline], candidate: sizes[proposed]}, plannedRepetitions: 3,
      syntheticTrace: {generator: 'offline-seeded-v1', seed, steps, scenario: 'valid'}});
  }
  return {schema: 'microgauge-research-study/1', studyId: `studySeed${seed}-n${count}`,
    generation: {id: 'microgauge-research-generator/1', seed, count}, candidates, observations: []};
}
test('R11: generator independent integer oracle, golden content identity, defaults, extremes and prefix stability', () => {
  const golden = expectedPlan(1, 4);
  assert.deepEqual(golden.candidates.map(c => [c.factor.baseline, c.factor.candidate, c.syntheticTrace.seed, c.syntheticTrace.steps]),
    [[1, 8, 2165703038, 36], [16, 2, 3327581586, 12], [1, 2, 1075679462, 36], [4, 2, 1009643386, 12]]);
  assert.equal(contentSHA256(golden), '7c429f8e4ec7a064619ac682974b17772dca8ce580dca601652ae8fbfef3fdd7');
  assert.equal(generateResearchStudy(), raw(golden));
  assert.equal(generateResearchStudy({}), raw(golden));
  assert.equal(generateResearchStudy(undefined), raw(golden));
  for (const seed of [0, 1, 42, 0xffffffff]) {
    for (const count of [1, 4, 16]) {
      const options = Object.freeze({seed, count}), generated = generateResearchStudy(options);
      assert.equal(generated, raw(expectedPlan(seed, count)));
      assert.equal(generated, generateResearchStudy(options));
      assert.ok(!generated.endsWith('\n'));
      assert.ok(Buffer.byteLength(generated) < RESEARCH_LIMITS.maxInputBytes);
      const parsed = parseResearchStudy(generated);
      assert.deepEqual(parsed.observations, []);
      assert.equal(parsed.candidates.length, count);
      assert.deepEqual(parsed.candidates, parseResearchStudy(generateResearchStudy({seed, count: 16})).candidates.slice(0, count));
      for (const candidate of parsed.candidates) {
        assert.equal(candidate.kind, 'proposal'); assert.equal(candidate.resourceId, null); assert.equal(candidate.workloadId, null);
        assert.deepEqual(Object.keys(candidate), RESEARCH_CONTRACT.fields.candidate);
        assert.ok(candidate.factor.baseline !== candidate.factor.candidate);
      }
      assert.deepEqual(analyzeResearchStudy(generated).summary, {candidateCount: count, observationCount: 0});
    }
  }
});

test('R12: generator rejects unsupported, hidden, symbolic, nonplain or accessor options without getter evaluation', () => {
  for (const value of [null, 1, 'seed', [], new Date(), new Map(), () => {}, Object.create({seed: 1}), {unexpected: 1}, {seed: undefined}, {count: undefined}]) {
    inputError(() => generateResearchStudy(value), 'INVALID_OPTIONS');
  }
  for (const seed of [-0, -1, 0x100000000, NaN, Infinity, 0.5, '1', null]) inputError(() => generateResearchStudy({seed}), 'INVALID_OPTIONS', '$.options.seed');
  for (const count of [-0, 0, 17, NaN, Infinity, 0.5, '1', null]) inputError(() => generateResearchStudy({count}), 'INVALID_OPTIONS', '$.options.count');
  let getterCalls = 0;
  const getter = () => {getterCalls++; throw new Error('getter must not run');};
  for (const key of ['seed', 'count', 'unexpected']) {
    const options = Object.defineProperty({}, key, {get: getter, enumerable: true});
    inputError(() => generateResearchStudy(options), 'INVALID_OPTIONS', '$.options');
  }
  inputError(() => generateResearchStudy(Object.defineProperty({}, 'seed', {value: 1, enumerable: false})), 'INVALID_OPTIONS', '$.options');
  inputError(() => generateResearchStudy({[Symbol('seed')]: 1}), 'INVALID_OPTIONS', '$.options');
  inputError(() => generateResearchStudy({seed: {valueOf: getter}}), 'INVALID_OPTIONS', '$.options.seed');
  assert.equal(getterCalls, 0);
  const options = Object.assign(Object.create(null), {seed: 0, count: 1});
  assert.equal(generateResearchStudy(options), raw(expectedPlan(0, 1)));
  assert.equal(Object.getPrototypeOf(options), null);
});

function expectedValidTrace(seed, steps) {
  let state = BigInt(seed), tick = 0;
  const draw = () => {state = (1664525n * state + 1013904223n) % 4294967296n; return Number(state);};
  const commands = [];
  for (let i = 0; i < steps; i++) {
    tick += draw() % 4;
    const bytes = Array.from({length: 8}, () => draw() % 256), jobId = `job${Math.floor(i / 6)}`;
    switch (i % 6) {
      case 0: commands.push({op: 'allocate', tick, bufferId: 'source', size: 8}); break;
      case 1: commands.push({op: 'allocate', tick, bufferId: 'destination', size: 8}); break;
      case 2: commands.push({op: 'write', tick, bufferId: 'source', offset: 0, bytes}); break;
      case 3: commands.push({op: 'enqueue', tick, jobId, sourceId: 'source', destinationId: 'destination', sourceOffset: 0, destinationOffset: 0, length: 8}); break;
      case 4: commands.push({op: 'complete', tick, jobId}); break;
      case 5: commands.push({op: 'reset', tick}); break;
    }
  }
  return {schema: 'microgauge-simulated-interface/1', traceId: `seed${seed}-valid-n${steps}`,
    provenance: {kind: 'synthetic', generator: 'offline-seeded-v1', assertion: 'invented-command-sequence'}, commands};
}
test('R13: candidate trace exactly reuses synthetic protocol; independent golden trace and model workflow', () => {
  const input = generateResearchStudy(), expected = expectedValidTrace(2165703038, 36);
  assert.equal(contentSHA256(expected), 'e14f9d09e009512dda768a4a39d6927fa3c1a53adeecd36ba3b577f572291737');
  const trace = generateResearchCandidateTrace(input, 'candidate1');
  assert.equal(trace, raw(expected));
  assert.equal(trace, generateSyntheticTrace({seed: 2165703038, steps: 36, scenario: 'valid'}));
  const parsed = parseSimulatedTrace(trace), report = analyzeSimulatedTrace(trace);
  assert.equal(parsed.provenance.kind, 'synthetic'); assert.equal(report.scope, 'synthetic-model-only');
  assert.equal(report.actionable, false); assert.equal(report.hardwareAccess, false); assert.equal(report.nativeTiming, false);
  assert.equal(report.measurements.tickUnit, 'logical-tick'); assert.equal(report.measurements.completedJobs, 6);
  assert.equal(report.measurements.copiedBytes, 48); assert.equal(report.measurements.refused, 0);
  assert.deepEqual(parseResearchStudy(input).observations, []);
  for (const scenario of ['valid', 'mixed', 'refusal']) {
    const value = fixture(); value.candidates[0].syntheticTrace.scenario = scenario;
    assert.equal(generateResearchCandidateTrace(raw(value), 'candidate1'), generateSyntheticTrace({seed: 42, steps: 12, scenario}));
  }
  assert.deepEqual(fixture(), parseResearchStudy(fixtureRaw));
  for (const id of [null, 3, 'bad id', '', 'x'.repeat(33)]) inputError(() => generateResearchCandidateTrace(input, id), 'INVALID_STUDY', '$.candidateId');
  inputError(() => generateResearchCandidateTrace(input, 'missing'), 'CANDIDATE_NOT_FOUND', '$.candidateId');
  const unavailable = fixture(); unavailable.candidates[0].syntheticTrace = null;
  inputError(() => generateResearchCandidateTrace(raw(unavailable), 'candidate1'), 'TRACE_UNAVAILABLE', '$.candidateId');
  inputError(() => generateResearchCandidateTrace('{', 'candidate1'), 'INVALID_JSON', '$');
});

test('R14: bounded maximum record counts preserve ordering without cross-record pooling or rankings', () => {
  const value = expectedPlan(0, 16);
  value.observations = Array.from({length: 64}, (_, index) => ({...fixture().observations[0],
    observationId: `observation${index}`, candidateId: `candidate${index % 16 + 1}`, arm: index % 2 ? 'candidate' : 'baseline'}));
  const input = raw(value);
  assert.ok(Buffer.byteLength(input) < RESEARCH_LIMITS.maxInputBytes);
  const report = analyzeResearchStudy(input);
  assert.deepEqual(report.summary, {candidateCount: 16, observationCount: 64});
  assert.deepEqual(report.observations.map(x => x.observation), value.observations);
  assert.ok(report.observations.every(x => Object.keys(x.rates).length === 3));
  assert.ok(Buffer.byteLength(raw(report)) < 200000, 'input and record caps bound this maximum-size fixture report');
  assert.equal(report.comparison.reasonCode, 'COMPARISON_NOT_SUPPORTED');
  const reordered = structuredClone(value); reordered.observations.reverse();
  assert.notEqual(analyzeResearchStudy(raw(reordered)).source.contentSha256, report.source.contentSha256);
  for (const count of [0, 17]) {
    const invalid = fixture(); invalid.generation = null;
    invalid.candidates = Array.from({length: count}, (_, i) => ({...fixture().candidates[0], candidateId: `candidate${i + 1}`}));
    inputError(() => parseResearchStudy(raw(invalid)), 'INVALID_STUDY', '$.candidates');
  }
  value.observations.push({...value.observations[0], observationId: 'overflowObservation'});
  inputError(() => analyzeResearchStudy(raw(value)), 'INVALID_STUDY', '$.observations');
});

test('R15: unexpected parser and trace implementation exceptions propagate unchanged (test-only loader)', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'microgauge-study-loader-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const studyURL = new URL('../src/research-study.mjs', import.meta.url).href;
  for (const [moduleName, replacementName, invocation] of [
    ['evidence.mjs', 'parseDocument', 'parseResearchStudy("{}")'],
    ['offline-fuzz.mjs', 'generateSyntheticTrace', 'generateResearchCandidateTrace(generateResearchStudy(), "candidate1")']
  ]) {
    const moduleURL = new URL(`../src/${moduleName}`, import.meta.url).href;
    const loader = join(dir, moduleName);
    const replacement = `export * from ${JSON.stringify(moduleURL + '?unmodified')};export function ${replacementName}(){throw new TypeError('test-only unexpected fault');}`;
    await writeFile(loader, `export async function load(url,context,nextLoad){if(url===${JSON.stringify(moduleURL)})return {format:'module',shortCircuit:true,source:${JSON.stringify(replacement)}};return nextLoad(url,context);}`);
    const code = `import {parseResearchStudy,generateResearchStudy,generateResearchCandidateTrace,ResearchStudyInputError} from ${JSON.stringify(studyURL)};try{${invocation};process.exitCode=1}catch(e){if(e instanceof ResearchStudyInputError||!(e instanceof TypeError)||e.message!=='test-only unexpected fault')process.exitCode=2;else console.log('unexpected propagated')}`;
    const result = spawnSync(process.execPath, ['--no-warnings', '--experimental-loader', pathToFileURL(loader).href, '--input-type=module', '-e', code], {encoding: 'utf8', timeout: 10000});
    assert.equal(result.status, 0, result.stderr); assert.equal(result.stdout, 'unexpected propagated\n');
  }
});
