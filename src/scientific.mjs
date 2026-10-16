// SPDX-License-Identifier: AGPL-3.0-only
/** Node adapter; all scientific validation and selection live in the shared core. */
import {createHash} from 'node:crypto';
import {parseSource, summarizeSource, freeze} from './scientific-core.mjs';
import {PROCEDURE} from './procedure.mjs';
import {contentSHA256} from './content-identity.mjs';
export {SCHEMA} from './scientific-core.mjs';
const sha256 = raw => createHash('sha256').update(raw, 'utf8').digest('hex');
const procedureSha256 = contentSHA256(PROCEDURE);
const ingestedSources = new WeakMap();

export function ingest(raw) {
  const source = parseSource(raw);
  const record = freeze({...source, sha256: sha256(raw)});
  ingestedSources.set(record, source);
  return record;
}

export function analyze(raw) {
  return analyzeSource(ingest(raw));
}

/** Analyze only a branded immutable record from this adapter; reuse its input hash. */
export function analyzeSource(record) {
  const source = ingestedSources.get(record);
  if (!source) throw new TypeError('Analysis requires a record ingested by this adapter');
  const report = summarizeSource(source, record.sha256, procedureSha256);
  return freeze({...report, reportSha256: contentSHA256(report)});
}
