// SPDX-License-Identifier: AGPL-3.0-only
/** Offline assertions only. This module cannot qualify hardware or authorize action. */
import {PROCEDURE, getQuantityLimit} from './procedure.mjs';
const TEMPERATURE_LIMIT = getQuantityLimit(PROCEDURE.id, 'temperature', '°C');
const SCHEMA = 'microgauge-evidence/1';
const REQUIRED = PROCEDURE.requiredMetrics;
const MAX_BYTES = 1024 * 1024;
const NOTICE = 'Imported provider and freshness claims are unverified assertions. Offline checks do not qualify hardware or authorize action.';

// Only validated, recursively frozen data records may skip repeated validation.
const validatedImmutableSessions = new WeakSet();
function immutableData(value) {
  if (value === null || typeof value !== 'object') return true;
  if (!Object.isFrozen(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== null && prototype !== (Array.isArray(value) ? Array.prototype : Object.prototype)) return false;
  return Object.values(Object.getOwnPropertyDescriptors(value)).every(d =>
    Object.hasOwn(d, 'value') && immutableData(d.value));
}

function check(condition, message) {
  if (!condition) throw new Error(`Invalid evidence: ${message}`);
}
function object(value, keys, label) {
  check(value !== null && typeof value === 'object' && !Array.isArray(value), `${label} must be an object`);
  check(Object.keys(value).every(key => keys.includes(key)), `${label} contains unsupported fields`);
}
function string(value, label, limit = 256) {
  check(typeof value === 'string' && value.trim().length > 0 && value.length <= limit, `${label} must be a nonempty string of at most ${limit} characters`);
}
function timestamp(value, label) {
  check(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value), `${label} must be an ISO UTC timestamp`);
  const ms = Date.parse(value);
  const canonical = value.includes('.') ? value.replace(/\.(\d+)Z$/, (_, fraction) => `.${fraction.padEnd(3, '0')}Z`) : value.replace('Z', '.000Z');
  check(Number.isFinite(ms) && new Date(ms).toISOString() === canonical, `${label} is not a valid date`);
  return ms;
}
export function validateEvidence(session) {
  object(session, ['schema', 'sessionId', 'mode', 'provider', 'requiredMetrics', 'frames'], 'session');
  check(session.schema === SCHEMA, `schema must be ${SCHEMA}`);
  string(session.sessionId, 'sessionId');
  check(['demo', 'replay'].includes(session.mode), 'mode must be demo or replay');
  object(session.provider, ['id', 'status', 'evidenceIds'], 'provider');
  string(session.provider.id, 'provider.id');
  check(['qualified', 'unknown', 'failed'].includes(session.provider.status), 'invalid provider status');
  check(Array.isArray(session.provider.evidenceIds) && session.provider.evidenceIds.length <= 32, 'provider evidenceIds must contain at most 32 IDs');
  session.provider.evidenceIds.forEach(id => string(id, 'provider evidence ID'));
  check(Array.isArray(session.requiredMetrics) && session.requiredMetrics.length === 2 && REQUIRED.every(metric => session.requiredMetrics.includes(metric)), 'requiredMetrics must contain gpu.temperature and cpu.temperature exactly once');
  check(Array.isArray(session.frames) && session.frames.length > 0 && session.frames.length <= 2000, 'frames must contain 1–2000 frames');
  session.frames.forEach((frame, index) => {
    const label = `frames[${index}]`;
    object(frame, ['id', 'bracket', 'readings', 'gapReason'], label);
    string(frame.id, `${label}.id`);
    object(frame.bracket, ['start', 'end'], `${label}.bracket`);
    const start = timestamp(frame.bracket.start, `${label}.bracket.start`);
    const end = timestamp(frame.bracket.end, `${label}.bracket.end`);
    check(start <= end, `${label} has a reversed bracket`);
    if (Object.hasOwn(frame, 'gapReason')) string(frame.gapReason, `${label}.gapReason`, 1024);
    check(Array.isArray(frame.readings) && frame.readings.length <= 32, `${label}.readings must contain at most 32 readings`);
    frame.readings.forEach((reading, r) => {
      const name = `${label}.readings[${r}]`;
      object(reading, ['metric', 'resourceId', 'value', 'unit', 'status', 'qualified', 'sensorTimestamp', 'sensorEvidenceId'], name);
      string(reading.metric, `${name}.metric`);
      string(reading.resourceId, `${name}.resourceId`);
      check(typeof reading.value === 'number' && Number.isFinite(reading.value), `${name}.value must be finite`);
      check(reading.unit === '°C', `${name}.unit must be °C`);
      check(['valid', 'invalid', 'sentinel', 'failed', 'unknown'].includes(reading.status), `${name}.status is invalid`);
      check(typeof reading.qualified === 'boolean', `${name}.qualified must be boolean`);
      if (reading.sensorTimestamp !== null) timestamp(reading.sensorTimestamp, `${name}.sensorTimestamp`);
      if (reading.sensorEvidenceId !== null) string(reading.sensorEvidenceId, `${name}.sensorEvidenceId`);
    });
  });
  if (immutableData(session)) validatedImmutableSessions.add(session);
  return session;
}

function documentCheck(condition, message) {
  if (!condition) throw new TypeError(`Invalid scientific evidence: ${message}`);
}
/** Detect duplicate decoded keys and bound nesting before JSON.parse loses evidence. */
export function parseDocument(raw) {
  documentCheck(typeof raw === 'string' && raw.length <= MAX_BYTES && new TextEncoder().encode(raw).byteLength <= MAX_BYTES, 'JSON text must be at most 1 MiB');
  const scopes = [];
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (c === '{' || c === '[') {scopes.push(c === '{' ? new Set() : null); documentCheck(scopes.length <= 16, 'nesting limit exceeded');}
    else if (c === '}' || c === ']') scopes.pop();
    else if (c === '"') {
      const start = i;
      for (i++; i < raw.length; i++) {if (raw[i] === '\\') i++; else if (raw[i] === '"') break;}
      let next = i + 1;
      while (next < raw.length && /\s/.test(raw[next])) next++;
      if (raw[next] === ':') {
        const key = JSON.parse(raw.slice(start, i + 1));
        const names = scopes.at(-1);
        documentCheck(names instanceof Set && !names.has(key), 'duplicate object member or malformed object');
        names.add(key);
      }
    }
  }
  return JSON.parse(raw);
}
/** Parse bounded JSON through the same duplicate/depth guard as scientific envelopes. */
export function parseEvidence(text) {
  check(typeof text === 'string', 'input must be JSON text');
  check(text.length <= MAX_BYTES && new TextEncoder().encode(text).byteLength <= MAX_BYTES, 'input exceeds 1 MiB');
  let session;
  try { session = parseDocument(text); } catch (error) {
    if (error instanceof SyntaxError) throw new Error('Invalid evidence: malformed JSON');
    throw error;
  }
  return validateEvidence(session);
}

/** Check a single historical bracket; never infer freshness from polling or change. */
export function evaluateFrame(session, index) {
  if (!validatedImmutableSessions.has(session)) validateEvidence(session);
  check(Number.isInteger(index) && index >= 0 && index < session.frames.length, 'frame index out of range');
  const frame = session.frames[index];
  const reasons = [];
  if (session.provider.status !== 'qualified') reasons.push(`Provider status is ${session.provider.status}.`);
  if (!session.provider.evidenceIds.length) reasons.push('Provider qualification evidence is absent.');
  if (frame.gapReason) reasons.push(`Recorded gap: ${frame.gapReason}`);
  const end = Date.parse(frame.bracket.end);
  const readings = frame.readings.map(reading => {
    const ageMs = reading.sensorTimestamp === null ? null : end - Date.parse(reading.sensorTimestamp);
    const freshness = ageMs === null || reading.sensorEvidenceId === null ? 'unknown' : ageMs < 0 ? 'future' : ageMs > PROCEDURE.suppliedSensorAge.maximumMs ? 'stale' : 'asserted-fresh';
    return {...reading, ageMs, freshness};
  });
  // Every reported Celsius channel is subject to the temperature safety gate,
  // even if it is additional to the minimum GPU and CPU requirements.
  for (const reading of readings) {
    const label = `${reading.metric} (${reading.resourceId})`;
    if (reading.value < TEMPERATURE_LIMIT.rejectBelow) reasons.push(`${label}: negative or sentinel value.`);
    if (reading.value >= TEMPERATURE_LIMIT.rejectAtOrAbove) reasons.push(`${label}: temperature is at or above ${TEMPERATURE_LIMIT.rejectAtOrAbove} °C.`);
    if (reading.status !== 'valid') reasons.push(`${label}: status is ${reading.status}.`);
    if (!reading.qualified) reasons.push(`${label}: reading is unqualified.`);
    if (reading.freshness === 'unknown') reasons.push(`${label}: sensor age or freshness evidence is unknown.`);
    if (reading.freshness === 'future') reasons.push(`${label}: sensor timestamp is after the bracket end.`);
    if (reading.freshness === 'stale') reasons.push(`${label}: sensor age exceeds ${PROCEDURE.suppliedSensorAge.maximumMs} ms.`);
  }
  for (const metric of REQUIRED) {
    const matches = readings.filter(reading => reading.metric === metric);
    if (!matches.length) reasons.push(`${metric}: required reading is missing.`);
  }
  return {status: reasons.length ? 'refused' : 'offline-checks-only', actionable: false, frameId: frame.id, reasons, readings, providerClaimsVerified: false, notice: NOTICE};
}

/** Synthetic, deliberately non-actionable examples. No collection is performed. */
export function demoEvidence() {
  const time = seconds => `2026-01-01T12:00:${String(seconds).padStart(2, '0')}.000Z`;
  const reading = (metric, seconds, value) => ({metric, resourceId: metric.startsWith('gpu') ? 'demo-gpu-0' : 'demo-cpu-0', value, unit: '°C', status: 'valid', qualified: true, sensorTimestamp: time(seconds), sensorEvidenceId: `synthetic-freshness-${seconds}-${metric}`});
  const frame = (seconds, values = [62, 54]) => ({id: `demo-frame-${seconds}`, bracket: {start: time(seconds), end: time(seconds + 1)}, readings: [reading('gpu.temperature', seconds, values[0]), reading('cpu.temperature', seconds, values[1])]});
  const frames = [frame(0), frame(2), {...frame(4), readings: [], gapReason: 'Synthetic missing collection bracket'}, frame(6, [80, 54]), frame(8)];
  frames[4].readings[0].sensorTimestamp = null;
  frames[4].readings[0].sensorEvidenceId = null;
  return validateEvidence({schema: SCHEMA, sessionId: 'synthetic-offline-demo', mode: 'demo', provider: {id: 'synthetic-provider', status: 'qualified', evidenceIds: ['synthetic-provider-assertion']}, requiredMetrics: [...REQUIRED], frames});
}
