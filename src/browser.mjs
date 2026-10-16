// SPDX-License-Identifier: AGPL-3.0-only
/** Offline browser adapter. WebCrypto hashes local text; nothing is transmitted. */
import {parseSource, summarizeSource, freeze, MAX_BYTES} from './scientific-core.mjs';
import {PROCEDURE} from './procedure.mjs';
import {canonicalJSON} from './canonical-json.mjs';
export {syntheticEnvelope, syntheticText, SCENARIOS} from './demo-fixtures.mjs';
export {SCHEMA, MAX_BYTES} from './scientific-core.mjs';

const ingestedSources = new WeakMap();

async function sha256(raw) {
  if (!globalThis.crypto?.subtle) throw new Error('Local analysis requires WebCrypto on HTTPS or localhost. No report was produced.');
  const bytes = new TextEncoder().encode(raw);
  const hash = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(hash)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

/** Decode exact file bytes: reject invalid UTF-8 and do not silently strip BOM. */
export function decodeEvidenceBytes(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength > MAX_BYTES) throw new TypeError('Evidence bytes must be a Uint8Array of at most 1 MiB');
  const raw = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(bytes);
  // Parsing later refuses a leading BOM. Preserve it here rather than changing identity.
  return raw;
}

export async function ingestText(raw) {
  const source = parseSource(raw);
  const record = freeze({...source, sha256: await sha256(raw)});
  ingestedSources.set(record, source);
  return record;
}

export async function analyzeText(raw) {
  return analyzeSource(await ingestText(raw));
}

/** Retained record identity is adapter-local; copied or edited objects are refused. */
export async function analyzeSource(record) {
  const source = ingestedSources.get(record);
  if (!source) throw new TypeError('Analysis requires a record ingested by this adapter');
  const procedureHash = await sha256(canonicalJSON(PROCEDURE));
  const report = summarizeSource(source, record.sha256, procedureHash);
  return freeze({...report, reportSha256: await sha256(canonicalJSON(report))});
}
