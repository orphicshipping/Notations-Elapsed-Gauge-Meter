// SPDX-License-Identifier: AGPL-3.0-only
/** Offline only, pure. Schema /2 adds per-reading uncertainty statements beside unchanged /1 evidence.
 * Uncertainty values are source assertions, never independently verified. No covariance yet:
 * each statement is treated alone; correlated components are not modelled (see PRIORITY1.md). */
export {freeze} from './scientific-core.mjs';
import {parseDocument, parseSource, validateSourceDocument, freeze, SCHEMA as SCHEMA_V1} from './scientific-core.mjs';
import {evaluateFrame} from './evidence.mjs';
import {PROCEDURE} from './procedure.mjs';

export const SCHEMA_V2 = 'microgauge-scientific/2';
export const NOT_SUPPLIED = 'not-supplied';
export const SUPPLIED = 'supplied';
export const DECISIONS = Object.freeze(['PASS', 'FAIL', 'INDETERMINATE']);
export const DECISION_RULE = freeze({
  id: 'microgauge.thermal-acceptance.v2',
  interval: 'value ± k·u (expanded uncertainty U = k·u), binary64; k = t_0.975(floor(nu_eff)) by exact table lookup (Welch-Satterthwaite, GUM G.4.1; 1.95996 above nu 120) unless a declared coverageFactor override is recorded (kSource)',
  pass: 'value + U < rejectAtOrAbove AND value − U >= rejectBelow',
  fail: 'value − U >= rejectAtOrAbove OR value + U < rejectBelow',
  indeterminate: 'otherwise (interval straddles a limit), or uncertainty not supplied',
  frame: 'REFUSED if provider, frame, required metric or reading eligibility fails; otherwise FAIL if any eligible reading FAILs, else INDETERMINATE if any is INDETERMINATE, else PASS',
  scope: 'Per-reading statements only. No covariance, no pooling, no guard-band optimisation.'
});
/** S4: declared limit sides (D6 governs; NOT inclusive [lo, hi]).
 * Upper limit L is reject-at-or-above: in range iff x < L.  Lower limit is reject-below: in range iff x >= lo.
 * Three-way per side: PASS needs the whole interval in range; FAIL needs the whole interval out of range. */
export const LIMIT_SIDES = freeze({rejectAtOrAbove: 'reject-at-or-above', rejectBelow: 'reject-below'});
const inRange = {'reject-at-or-above': (x, L) => x < L, 'reject-below': (x, L) => x >= L};
function sideDecision(lo, hi, L, side) {
  const ok = inRange[side];
  if (side === 'reject-at-or-above') return ok(hi, L) ? 'PASS' : !ok(lo, L) ? 'FAIL' : 'INDETERMINATE';
  return ok(lo, L) ? 'PASS' : !ok(hi, L) ? 'FAIL' : 'INDETERMINATE';
}
/** S1 (Instrumentation Engineer ruling, GUM G.4.1): nu_eff is rounded DOWN to an integer, then t_{0.975} is
 * looked up exactly. No interpolation. Table values verified by numerical integration (|CDF-0.975| < 3e-11).
 * Between tabulated entries above 30 the largest tabulated nu <= floor(nu_eff) is used (conservative: larger k).
 * Above the largest entry (120), and for nu = infinity, k = 1.95996. nu_eff < 1 or non-finite is REFUSED (NU_EFF_INVALID). */
export const T975 = freeze([[1, 12.706204736], [2, 4.30265273], [3, 3.182446305], [4, 2.776445105], [5, 2.570581836], [6, 2.446911851], [7, 2.364624252], [8, 2.306004135], [9, 2.262157163], [10, 2.228138852], [11, 2.20098516], [12, 2.17881283], [13, 2.160368656], [14, 2.144786688], [15, 2.131449546], [16, 2.119905299], [17, 2.109815578], [18, 2.10092204], [19, 2.093024054], [20, 2.085963447], [21, 2.079613845], [22, 2.073873068], [23, 2.06865761], [24, 2.063898562], [25, 2.059538553], [26, 2.055529439], [27, 2.051830516], [28, 2.048407142], [29, 2.045229642], [30, 2.042272456], [40, 2.02107539], [50, 2.008559112], [60, 2.000297822], [80, 1.990063421], [100, 1.983971519], [120, 1.979930405]]);
export const T975_MAX_NU = 120;
export const T975_ABOVE_MAX = 1.95996;
export const INFINITE_DOF = 'infinite';
/** Returns {k, nuEffUsed} or null when nu is < 1 or not finite (caller refuses). */
export function studentT975(nu) {
  if (nu === INFINITE_DOF || nu === Infinity) return {k: T975_ABOVE_MAX, nuEffUsed: INFINITE_DOF};
  if (typeof nu !== 'number' || !Number.isFinite(nu) || nu < 1) return null;
  const used = Math.floor(nu);
  if (used > T975_MAX_NU) return {k: T975_ABOVE_MAX, nuEffUsed: used};
  let k = null;
  for (const [n, t] of T975) if (n <= used) k = t;
  return {k, nuEffUsed: used};
}
const dofOk = d => d === INFINITE_DOF || (typeof d === 'number' && Number.isFinite(d) && d >= 1);
const pow4 = x => { const y = x * x; return y * y; };
/** Welch–Satterthwaite: nu_eff = u_c^4 / sum(u_i^4 / nu_i), u_c = sqrt(sum u_i^2), summed in declared order. */
export function welchSatterthwaite(components) {
  let ss = 0, den = 0;
  for (const c of components) { ss += c.standardUncertainty * c.standardUncertainty; if (c.degreesOfFreedom !== INFINITE_DOF) den += pow4(c.standardUncertainty) / c.degreesOfFreedom; }
  const uc = Math.sqrt(ss);
  return {combinedStandardUncertainty: uc, nuEff: den === 0 ? INFINITE_DOF : pow4(uc) / den};
}
/** Resolve k for a supplied statement. A declared coverageFactor is an override and is recorded as such. */
export function resolveCoverage(s) {
  let nuEffRaw = null;
  if (Array.isArray(s.components)) nuEffRaw = welchSatterthwaite(s.components).nuEff;
  else if (Object.hasOwn(s, 'degreesOfFreedom')) nuEffRaw = s.degreesOfFreedom;
  const t = nuEffRaw === null ? null : studentT975(nuEffRaw);
  const nuEffUsed = t ? t.nuEffUsed : null;
  if (typeof s.coverageFactor === 'number') return {k: s.coverageFactor, kSource: 'override', nuEffRaw: Number.isFinite(nuEffRaw) || nuEffRaw === INFINITE_DOF ? nuEffRaw : null, nuEffUsed};
  if (nuEffRaw !== null && !t) return {refused: 'NU_EFF_INVALID'};
  if (t) return {k: t.k, kSource: 't-nu-eff', nuEffRaw, nuEffUsed};
  return null;
}
const validated = new WeakSet();
function check(c, m) {if (!c) throw new TypeError(`Invalid scientific evidence: ${m}`);}

function validateStatement(s, label) {
  check(s !== null && typeof s === 'object' && !Array.isArray(s), `${label} must be an object`);
  if (s.state === NOT_SUPPLIED) {check(Object.keys(s).every(k => k === 'state'), `${label} not-supplied carries no values`); return;}
  check(s.state === SUPPLIED, `${label}.state must be supplied or not-supplied`);
  check(Object.keys(s).every(k => ['state', 'standardUncertainty', 'coverageFactor', 'degreesOfFreedom', 'components', 'source'].includes(k)), `${label} contains unsupported fields`);
  check(typeof s.standardUncertainty === 'number' && Number.isFinite(s.standardUncertainty) && s.standardUncertainty >= 0, `${label}.standardUncertainty must be finite and >= 0`);
  if (Object.hasOwn(s, 'coverageFactor')) check(typeof s.coverageFactor === 'number' && Number.isFinite(s.coverageFactor) && s.coverageFactor >= 1 && s.coverageFactor <= 10, `${label}.coverageFactor must be in [1, 10]`);
  check(!(Object.hasOwn(s, 'degreesOfFreedom') && Object.hasOwn(s, 'components')), `${label} gives degreesOfFreedom or components, not both`);
  if (Object.hasOwn(s, 'degreesOfFreedom')) check(dofOk(s.degreesOfFreedom), `${label}.degreesOfFreedom must be >= 1 or "infinite"`);
  if (Object.hasOwn(s, 'components')) {
    check(Array.isArray(s.components) && s.components.length >= 1 && s.components.length <= 64, `${label}.components must be a nonempty array`);
    s.components.forEach((c, i) => check(c && typeof c === 'object' && Object.keys(c).every(k => ['standardUncertainty', 'degreesOfFreedom'].includes(k)) && typeof c.standardUncertainty === 'number' && Number.isFinite(c.standardUncertainty) && c.standardUncertainty >= 0 && dofOk(c.degreesOfFreedom), `${label}.components[${i}] must be {standardUncertainty >= 0, degreesOfFreedom}`));
    check(welchSatterthwaite(s.components).combinedStandardUncertainty === s.standardUncertainty, `${label}.standardUncertainty must equal the root-sum-square of components`);
  }
  check(Object.hasOwn(s, 'coverageFactor') || Object.hasOwn(s, 'degreesOfFreedom') || Object.hasOwn(s, 'components'), `${label} needs degreesOfFreedom, components or a declared coverageFactor override`);
  check(typeof s.source === 'string' && s.source.trim().length > 0 && s.source.length <= 1024, `${label}.source must be nonempty text`);
}

/** Parse a /2 document. Evidence is validated by the unchanged /1 contract. */
export function parseSourceV2(raw) {
  const doc = freeze(parseDocument(raw));
  check(doc !== null && typeof doc === 'object' && !Array.isArray(doc), 'document must be an object');
  check(Object.keys(doc).every(k => ['schema', 'provenance', 'evidence', 'uncertainty', 'migratedFrom'].includes(k)), 'document contains unsupported fields');
  check(doc.schema === SCHEMA_V2, `schema must be ${SCHEMA_V2}`);
  const v1 = validateSourceDocument({schema: SCHEMA_V1, provenance: doc.provenance, evidence: doc.evidence});
  const u = doc.uncertainty;
  check(Array.isArray(u) && u.length === doc.evidence.frames.length, 'uncertainty must have one entry per frame');
  u.forEach((row, f) => {
    check(Array.isArray(row) && row.length === doc.evidence.frames[f].readings.length, `uncertainty[${f}] must have one statement per reading`);
    row.forEach((s, r) => validateStatement(s, `uncertainty[${f}][${r}]`));
  });
  if (Object.hasOwn(doc, 'migratedFrom')) {
    const m = doc.migratedFrom;
    check(m && m.schema === SCHEMA_V1 && /^[0-9a-f]{64}$/.test(m.sha256) && Object.keys(m).length === 2, 'migratedFrom must be {schema, sha256} of a /1 source');
  }
  const source = freeze({schema: SCHEMA_V2, raw, provenance: v1.provenance, evidence: doc.evidence, uncertainty: u, migratedFrom: doc.migratedFrom ?? null});
  validated.add(source);
  return source;
}

/** Migrate /1 text to a /2 document object. Raw /1 values are copied unchanged; every
 * reading gets an explicit not-supplied statement (never zero). The /1 text is not modified. */
export function migrateV1ToV2(rawV1, sha256OfRawV1) {
  const v1 = parseSource(rawV1);
  check(/^[0-9a-f]{64}$/.test(sha256OfRawV1), 'sha256 of the /1 text is required');
  return freeze({schema: SCHEMA_V2, provenance: structuredClone(v1.provenance), evidence: structuredClone(v1.evidence),
    uncertainty: v1.evidence.frames.map(fr => fr.readings.map(() => ({state: NOT_SUPPLIED}))),
    migratedFrom: {schema: SCHEMA_V1, sha256: sha256OfRawV1}});
}

/** Pure three-way decision for one temperature reading. */
export function decideReading(value, statement, limits = PROCEDURE.temperature) {
  // S5: non-finite or non-number input is refused before any comparison (REFUSED precedes conformance).
  const nanInput = () => freeze({decision: 'REFUSED', reason: 'non-finite or non-numeric input', reasonCode: 'NAN_INPUT', grade: 'invalid', expandedUncertainty: null, interval: null});
  if (typeof value !== 'number' || !Number.isFinite(value)) return nanInput();
  if (!statement || statement.state !== SUPPLIED) return freeze({decision: 'INDETERMINATE', reason: 'uncertainty not supplied', reasonCode: 'UNCERTAINTY_NOT_SUPPLIED', expandedUncertainty: null, interval: null});
  const cov = resolveCoverage(statement);
  if (cov && cov.refused) return freeze({decision: 'REFUSED', reason: 'effective degrees of freedom below 1 or not finite', reasonCode: cov.refused, grade: 'invalid', expandedUncertainty: null, interval: null});
  if (!cov) return freeze({decision: 'REFUSED', reason: 'coverage factor undetermined', reasonCode: 'COVERAGE_UNDETERMINED', grade: 'invalid', expandedUncertainty: null, interval: null});
  const U = cov.k * statement.standardUncertainty;
  if (!Number.isFinite(U) || U < 0) return nanInput();
  const lo = value - U, hi = value + U;
  const {rejectAtOrAbove: max, rejectBelow: min} = limits;
  const sides = [sideDecision(lo, hi, max, LIMIT_SIDES.rejectAtOrAbove), sideDecision(lo, hi, min, LIMIT_SIDES.rejectBelow)];
  const decision = sides.includes('FAIL') ? 'FAIL' : sides.includes('INDETERMINATE') ? 'INDETERMINATE' : 'PASS';
  const reason = decision === 'PASS' ? 'interval inside limits' : decision === 'FAIL' ? 'interval wholly outside limits' : 'interval straddles a limit';
  const reasonCode = decision === 'PASS' ? 'INTERVAL_INSIDE_LIMITS' : decision === 'FAIL' ? 'INTERVAL_OUTSIDE_LIMITS' : 'INTERVAL_STRADDLES_LIMIT';
  return freeze({decision, reason, reasonCode, coverageFactor: cov.k, kSource: cov.kSource, nuEffRaw: cov.nuEffRaw, nuEffUsed: cov.nuEffUsed, expandedUncertainty: U, interval: [lo, hi]});
}

const THERMAL = /temperature is at or above|negative or sentinel value/;
/** Analysis of a validated /2 source. Additive to the /1 report; /1 analysis is untouched. */
export function summarizeSourceV2(record, inputSha256) {
  check(validated.has(record), 'analysis requires a source validated by this module');
  check(/^[0-9a-f]{64}$/.test(inputSha256), 'content identity required');
  const s = record.evidence;
  const frames = s.frames.map((frame, f) => {
    const offline = evaluateFrame(s, f);
    const globalReasons = [];
    if (s.provider.status !== 'qualified') globalReasons.push('PROVIDER_NOT_QUALIFIED');
    if (!s.provider.evidenceIds.length) globalReasons.push('PROVIDER_EVIDENCE_MISSING');
    if (frame.gapReason) globalReasons.push('RECORDED_GAP');
    const eligibilityReasons = [...globalReasons];
    if (s.requiredMetrics.some(metric => !frame.readings.some(rd => rd.metric === metric))) eligibilityReasons.push('REQUIRED_METRIC_MISSING');
    const readings = frame.readings.map((rd, r) => {
      const reasons = [...globalReasons];
      if (rd.status !== 'valid') reasons.push('READING_NOT_VALID');
      if (!rd.qualified) reasons.push('READING_NOT_QUALIFIED');
      if (offline.readings[r].freshness !== 'asserted-fresh') reasons.push('SENSOR_AGE_NOT_ELIGIBLE');
      if (rd.value < 0) reasons.push('NEGATIVE_OR_SENTINEL');
      const eligible = reasons.length === 0;
      eligibilityReasons.push(...reasons);
      return {metric: rd.metric, resourceId: rd.resourceId, unit: rd.unit, value: rd.value,
        uncertainty: record.uncertainty[f][r], eligible, eligibilityReasons: reasons,
        ...(eligible ? decideReading(rd.value, record.uncertainty[f][r]) :
          {decision: null, reason: 'reading ineligible for conformance', reasonCode: 'READING_INELIGIBLE', expandedUncertainty: null, interval: null})};
    });
    const nonThermal = offline.reasons.filter(x => !THERMAL.test(x));
    const decision = (eligibilityReasons.length || readings.some(x => x.decision === 'REFUSED')) ? 'REFUSED' : readings.some(x => x.decision === 'FAIL') ? 'FAIL'
      : readings.some(x => x.decision === 'INDETERMINATE') ? 'INDETERMINATE' : 'PASS';
    return {index: f, frameId: frame.id, decision, eligibilityReasons: [...new Set(eligibilityReasons)], offlineStatus: offline.status, nonThermalReasons: nonThermal, readings};
  });
  const all = frames.flatMap(f => f.readings);
  return freeze({schema: SCHEMA_V2, inputSha256, decisionRule: DECISION_RULE, migratedFrom: record.migratedFrom,
    actionable: false, provenanceVerified: false, uncertaintyVerified: false,
    uncertaintyCompleteness: {supplied: all.filter(x => x.uncertainty.state === SUPPLIED).length, notSupplied: all.filter(x => x.uncertainty.state !== SUPPLIED).length},
    counts: Object.fromEntries([...DECISIONS, 'REFUSED'].map(d => [d, frames.filter(f => f.decision === d).length])),
    frames,
    limitations: ['Uncertainty statements are unverified source assertions.', 'Each statement is evaluated alone; correlated errors (shared gain, offset, reference, clock) are not yet propagated.', 'Not-supplied uncertainty is never treated as zero and yields INDETERMINATE.']});
}
