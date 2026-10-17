/** Node adapter for schema /2. /1 adapters (scientific.mjs, browser.mjs) are unchanged. */
import {createHash} from 'node:crypto';
import {parseSourceV2, summarizeSourceV2, migrateV1ToV2, freeze, ScientificArithmeticRefusal} from './uncertainty-core.mjs';
import {contentSHA256} from './content-identity.mjs';
export {SCHEMA_V2, decideReading, DECISION_RULE, ScientificArithmeticRefusal} from './uncertainty-core.mjs';
const sha256 = raw => createHash('sha256').update(raw, 'utf8').digest('hex');
export function ingestV2(raw) {const s = parseSourceV2(raw); return freeze({...s, sha256: sha256(raw)});}
export function analyzeV2(raw) {const r = summarizeSourceV2(parseSourceV2(raw), sha256(raw)); return freeze({...r, reportSha256: contentSHA256(r)});}
export function migrate(rawV1) {return migrateV1ToV2(rawV1, sha256(rawV1));}

/** Versioned tooling result, separate from scientific report schemas. Only
 * arithmetic refusals are caught; source-validation and unexpected errors throw. */
export function analyzeV2Result(raw) {
  try {
    return freeze({schema: 'microgauge-analysis-result/1', status: 'SUCCESS', actionable: false, report: analyzeV2(raw)});
  } catch (error) {
    if (!(error instanceof ScientificArithmeticRefusal)) throw error;
    return freeze({schema: 'microgauge-analysis-result/1', status: 'REFUSED', actionable: false,
      refusal: {code: error.code, message: error.message}});
  }
}
