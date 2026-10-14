/** Node adapter; all scientific validation and selection live in the shared core. */
import {createHash} from 'node:crypto';
import {parseSource, summarizeSource, freeze} from './scientific-core.mjs';
import {PROCEDURE} from './procedure.mjs';
import {contentSHA256} from './content-identity.mjs';
export {SCHEMA} from './scientific-core.mjs';
const sha256 = raw => createHash('sha256').update(raw, 'utf8').digest('hex');
const procedureSha256 = contentSHA256(PROCEDURE);

export function ingest(raw) {
  const source = parseSource(raw);
  return freeze({...source, sha256: sha256(raw)});
}

export function analyze(raw) {
  const source = parseSource(raw);
  const report = summarizeSource(source, sha256(raw), procedureSha256);
  return freeze({...report, reportSha256: contentSHA256(report)});
}
