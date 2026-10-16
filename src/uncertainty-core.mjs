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
  interval: 'value ± k·u (expanded uncertainty U = k·u), binary64',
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
const validated = new WeakSet();
function check(c, m) {if (!c) throw new TypeError(`Invalid scientific evidence: ${m}`);}

function validateStatement(s, label) {
  check(s !== null && typeof s === 'object' && !Array.isArray(s), `${label} must be an object`);
  if (s.state === NOT_SUPPLIED) {check(Object.keys(s).every(k => k === 'state'), `${label} not-supplied carries no values`); return;}
  check(s.state === SUPPLIED, `${label}.state must be supplied or not-supplied`);
  check(Object.keys(s).every(k => ['state', 'standardUncertainty', 'coverageFactor', 'source'].includes(k)), `${label} contains unsupported fields`);
  check(typeof s.standardUncertainty === 'number' && Number.isFinite(s.standardUncertainty) && s.standardUncertainty >= 0, `${label}.standardUncertainty must be finite and >= 0`);
  check(typeof s.coverageFactor === 'number' && Number.isFinite(s.coverageFactor) && s.coverageFactor >= 1 && s.coverageFactor <= 10, `${label}.coverageFactor must be in [1, 10]`);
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
  const U = statement.coverageFactor * statement.standardUncertainty;
  if (!Number.isFinite(U) || U < 0) return nanInput();
  const lo = value - U, hi = value + U;
  const {rejectAtOrAbove: max, rejectBelow: min} = limits;
  const sides = [sideDecision(lo, hi, max, LIMIT_SIDES.rejectAtOrAbove), sideDecision(lo, hi, min, LIMIT_SIDES.rejectBelow)];
  const decision = sides.includes('FAIL') ? 'FAIL' : sides.includes('INDETERMINATE') ? 'INDETERMINATE' : 'PASS';
  const reason = decision === 'PASS' ? 'interval inside limits' : decision === 'FAIL' ? 'interval wholly outside limits' : 'interval straddles a limit';
  const reasonCode = decision === 'PASS' ? 'INTERVAL_INSIDE_LIMITS' : decision === 'FAIL' ? 'INTERVAL_OUTSIDE_LIMITS' : 'INTERVAL_STRADDLES_LIMIT';
  return freeze({decision, reason, reasonCode, expandedUncertainty: U, interval: [lo, hi]});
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
