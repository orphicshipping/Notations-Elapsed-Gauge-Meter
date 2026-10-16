// SPDX-License-Identifier: AGPL-3.0-only
/** Offline only. No clocks, collection, network, hardware or authorization APIs. */
import {validateEvidence, evaluateFrame, parseDocument} from './evidence.mjs';
import {PROCEDURE} from './procedure.mjs';

export const SCHEMA = 'microgauge-scientific/1';
const KINDS = ['synthetic', 'reference', 'replay', 'observed'];
export const MAX_BYTES = 1024 * 1024;
const validatedSources = new WeakSet();
function check(condition, message) {
  if (!condition) throw new TypeError(`Invalid scientific evidence: ${message}`);
}
function object(value, keys, label) {
  check(value !== null && typeof value === 'object' && !Array.isArray(value), `${label} must be an object`);
  check(Object.keys(value).every(key => keys.includes(key)), `${label} contains unsupported fields`);
}
function text(value, label) {
  check(typeof value === 'string' && value.trim().length > 0 && value.length <= 1024, `${label} must be nonempty text, at most 1024 characters`);
}
export function freeze(value) {
  if (value && typeof value === 'object') {Object.values(value).forEach(freeze); Object.freeze(value);}
  return value;
}
export {parseDocument} from './evidence.mjs';
function validateProvenance(p, session) {
  object(p, ['kind', 'originKind', 'sourceId', 'sourceRevision', 'description'], 'provenance');
  check(KINDS.includes(p.kind), 'unknown evidence kind');
  for (const key of ['sourceId', 'sourceRevision', 'description']) text(p[key], `provenance.${key}`);
  if (p.kind === 'replay') check(['synthetic', 'reference', 'observed', 'unknown'].includes(p.originKind), 'replay requires explicit originKind');
  else check(!Object.hasOwn(p, 'originKind'), 'originKind is only valid for replay');
  // A UI demo must never be relabeled as measured or reference evidence.
  if (session.mode === 'demo') check(p.kind === 'synthetic', 'demo evidence must remain synthetic');
  return p;
}
/**
 * Ingest a versioned envelope around the unchanged UI microgauge-evidence/1 format.
 * All provenance and qualification are assertions, never independently verified.
 * Returns immutable raw text and parsed records; adapters bind the SHA-256; no deduplication or sorting.
 */
/** Validate an already decoded envelope without granting source-record identity.
 * Both raw entry points parse/scan their original text before calling this validator. */
export function validateSourceDocument(document) {
  object(document, ['schema', 'provenance', 'evidence'], 'document');
  check(document.schema === SCHEMA, `schema must be ${SCHEMA}`);
  const session = validateEvidence(document.evidence);
  const provenance = validateProvenance(document.provenance, session);
  return {evidence: session, provenance};
}
export function parseSource(raw) {
  const {evidence: session, provenance} = validateSourceDocument(freeze(parseDocument(raw)));
  const source = freeze({schema: SCHEMA, raw, provenance, evidence: session});
  validatedSources.add(source);
  return source;
}

/** One binary64 fold, preserving Math.min/max signed-zero rules and mean order.
 * This pure kernel does not change ingestion limits or confer evidence validity. */
export function foldValues(values) {
  let minimum = Infinity, maximum = -Infinity, mean = 0, count = 0;
  for (const value of values) {
    minimum = Math.min(minimum, value);
    maximum = Math.max(maximum, value);
    mean = mean + (value - mean) / (++count);
  }
  return count ? {minimum, maximum, mean} : {minimum: null, maximum: null, mean: null};
}

/** Revalidate at the analysis boundary; callers cannot inject trusted summaries. */
export function summarizeSource(record, inputSha256, procedureSha256) {
  check(validatedSources.has(record), 'analysis requires a source validated by this module');
  check(/^[0-9a-f]{64}$/.test(inputSha256) && /^[0-9a-f]{64}$/.test(procedureSha256), 'adapter content identities required');
  const {evidence: session, provenance} = record;
  const frames = session.frames.map((frame, index) => ({index, bracket: frame.bracket, ...evaluateFrame(session, index)}));
  const groups = new Map();
  for (const [frameIndex, frame] of session.frames.entries()) {
    for (const [readingIndex, reading] of frame.readings.entries()) {
      const key = JSON.stringify([reading.metric, reading.resourceId, reading.unit]);
      if (!groups.has(key)) groups.set(key, {metric: reading.metric, resourceId: reading.resourceId, unit: reading.unit, samples: []});
      groups.get(key).samples.push({frameIndex, readingIndex, frameId: frame.id, value: reading.value, included: frames[frameIndex].status === 'offline-checks-only'});
    }
  }
  const series = [...groups.values()].map(group => {
    const values = group.samples.filter(s => s.included).map(s => s.value);
    return {...group, count: group.samples.length, includedCount: values.length, ...foldValues(values)};
  });
  const report = {schema: SCHEMA, inputSha256, sessionId: session.sessionId,
    procedure: {definition: PROCEDURE, sha256: procedureSha256},
    provenance, provenanceVerified: false, providerClaimsVerified: false, actionable: false,
    status: frames.every(f => f.status === 'offline-checks-only') ? 'offline-checks-only' : 'refused',
    frameCount: frames.length, refusedFrameCount: frames.filter(f => f.status === 'refused').length,
    frames, series, physicalEnergy: null,
    limitations: [
      'Offline descriptive sample statistics only. No live qualification or hardware authorization.',
      'Evidence kinds and provenance are unverified source assertions; replay never upgrades its origin.',
      'Statistics include only frames passing all offline checks; duplicates and unchanged samples retain their original weight.',
      'No interpolation, time weighting, cross-resource pooling, causal attribution or hardware health verdict.',
      'Polling times and value changes do not establish sensor freshness. Unknown age remains unknown.',
      'No qualified wall-power or current collector is established. No physical energy is calculated.',
      'Procedure and report hashes identify content only, not execution occurrences, origin authenticity or scientific validity.'
    ]};
  return freeze(report);
}
