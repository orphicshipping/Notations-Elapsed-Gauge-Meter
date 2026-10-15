/** Offline only. No clocks, collection, network, hardware or authorization APIs. */
import {parseEvidence, evaluateFrame} from './evidence.mjs';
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
/** Detect duplicate decoded keys and bound nesting before JSON.parse loses evidence. */
export function parseDocument(raw) {
  check(typeof raw === 'string' && raw.length <= MAX_BYTES && new TextEncoder().encode(raw).byteLength <= MAX_BYTES, 'JSON text must be at most 1 MiB');
  const scopes = [];
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (c === '{' || c === '[') {scopes.push(c === '{' ? new Set() : null); check(scopes.length <= 16, 'nesting limit exceeded');}
    else if (c === '}' || c === ']') scopes.pop();
    else if (c === '"') {
      const start = i;
      for (i++; i < raw.length; i++) {if (raw[i] === '\\') i++; else if (raw[i] === '"') break;}
      let next = i + 1;
      while (next < raw.length && /\s/.test(raw[next])) next++;
      if (raw[next] === ':') {
        const key = JSON.parse(raw.slice(start, i + 1));
        const names = scopes.at(-1);
        check(names instanceof Set && !names.has(key), 'duplicate object member or malformed object');
        names.add(key);
      }
    }
  }
  return JSON.parse(raw);
}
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
export function parseSource(raw) {
  const document = parseDocument(raw);
  object(document, ['schema', 'provenance', 'evidence'], 'document');
  check(document.schema === SCHEMA, `schema must be ${SCHEMA}`);
  // Validate via the shared contract, but retain the original parsed numbers (including -0).
  const session = document.evidence;
  parseEvidence(JSON.stringify(session));
  const provenance = validateProvenance(document.provenance, session);
  const source = freeze({schema: SCHEMA, raw, provenance, evidence: session});
  validatedSources.add(source);
  return source;
}

/** Revalidate at the analysis boundary; callers cannot inject trusted summaries. */
export function summarizeSource(record, inputSha256, procedureSha256) {
  check(validatedSources.has(record), 'analysis requires a source validated by this module');
  check(/^[0-9a-f]{64}$/.test(inputSha256) && /^[0-9a-f]{64}$/.test(procedureSha256), 'adapter content identities required');
  const {evidence: session, provenance} = record;
  const frames = session.frames.map((frame, index) => ({index, bracket: frame.bracket, ...evaluateFrame({...session, frames: [frame]}, 0)}));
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
    return {...group, count: group.samples.length, includedCount: values.length,
      minimum: values.length ? Math.min(...values) : null,
      maximum: values.length ? Math.max(...values) : null,
      // Incremental mean avoids overflow from summing many finite values.
      mean: values.length ? values.reduce((mean, value, i) => mean + (value - mean) / (i + 1), 0) : null};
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
