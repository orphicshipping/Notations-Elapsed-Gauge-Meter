// SPDX-License-Identifier: AGPL-3.0-only
/** Descriptive offline setup only. No calibration, evidence mutation or hardware access. */
import {canonicalJSON} from './canonical-json.mjs';

const appliedProfiles = new WeakSet();
const check = (ok, message) => {if (!ok) throw new TypeError(`Invalid offline setup: ${message}`);};
function object(value, keys, label) {
  check(value !== null && typeof value === 'object' && !Array.isArray(value), `${label} must be an object`);
  check(Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key)), `${label} requires exactly ${keys.join(', ')}`);
}
function text(value, label) {
  check(typeof value === 'string' && value.trim().length > 0 && value.length <= 120, `${label} must be nonempty text of at most 120 characters`);
  check(!/[\u0000-\u001f\u007f]/u.test(value), `${label} must not contain control characters`);
}
function date(value, label) {
  if (value === null) return;
  check(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value), `${label} must be null or YYYY-MM-DD`);
  const [year, month, day] = value.split('-').map(Number);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  check(year >= 1 && month >= 1 && month <= 12 && day >= 1 && day <= days[month - 1], `${label} must be a real calendar date`);
}
function freeze(value) {
  if (value && typeof value === 'object') {Object.values(value).forEach(freeze); Object.freeze(value);}
  return value;
}

/** Validate and clone before the first await, so later draft edits remain inert. */
export async function applyProfile(draft) {
  const encoded = canonicalJSON(draft);
  check(encoded.length <= 16384, 'configuration exceeds 16384 encoded characters');
  const copy = JSON.parse(encoded);
  object(copy, ['stationLabel', 'mode', 'profile'], 'draft');
  text(copy.stationLabel, 'stationLabel');
  check(copy.mode === 'synthetic', 'only synthetic mode is available; evidence inspection is separate');
  const p = copy.profile;
  object(p, ['id', 'revision', 'label', 'chipVendor', 'boardManufacturer', 'model', 'dimensionsMm', 'manufactureDate', 'installationDate'], 'profile');
  check(['fictional-gpu', 'custom-descriptive'].includes(p.id), 'unsupported profile id');
  check(p.revision === 1, 'profile revision must be 1');
  text(p.label, 'profile.label');
  for (const key of ['chipVendor', 'boardManufacturer', 'model']) if (p[key] !== null) text(p[key], `profile.${key}`);
  if (p.dimensionsMm !== null) {
    object(p.dimensionsMm, ['length', 'width', 'height'], 'dimensionsMm');
    for (const value of Object.values(p.dimensionsMm)) check(typeof value === 'number' && Number.isFinite(value) && value > 0, 'dimensions must be finite positive millimetres');
  }
  date(p.manufactureDate, 'manufactureDate'); date(p.installationDate, 'installationDate');
  const configuration = freeze({schema:'microgauge-setup/1', ...copy, model:{id:'synthetic-demo-v1', revision:1, predictive:false}, actionable:false});
  check(globalThis.crypto?.subtle, 'WebCrypto is required on HTTPS or localhost');
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonicalJSON(configuration)));
  const configurationSha256 = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
  const applied = freeze({configuration, configurationSha256});
  appliedProfiles.add(applied);
  return applied;
}

/** Session occurrence identity, not a measurement timestamp or proof of execution. */
export function createRun(applied, revision) {
  check(appliedProfiles.has(applied), 'use an applied profile returned by applyProfile');
  check(Number.isSafeInteger(revision) && revision > 0, 'run revision must be a positive safe integer');
  check(typeof globalThis.crypto?.randomUUID === 'function', 'secure UUID generation is required');
  return freeze({runId:globalThis.crypto.randomUUID(), revision, appliedAt:new Date().toISOString(), ...applied, actionable:false});
}
