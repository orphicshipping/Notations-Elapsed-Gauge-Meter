// SPDX-License-Identifier: AGPL-3.0-only
/** Node adapter for schema /2. /1 adapters (scientific.mjs, browser.mjs) are unchanged. */
import {createHash} from 'node:crypto';
import {parseSourceV2, summarizeSourceV2, migrateV1ToV2, freeze} from './uncertainty-core.mjs';
import {contentSHA256} from './content-identity.mjs';
export {SCHEMA_V2, decideReading, DECISION_RULE} from './uncertainty-core.mjs';
const sha256 = raw => createHash('sha256').update(raw, 'utf8').digest('hex');
export function ingestV2(raw) {const s = parseSourceV2(raw); return freeze({...s, sha256: sha256(raw)});}
export function analyzeV2(raw) {const r = summarizeSourceV2(parseSourceV2(raw), sha256(raw)); return freeze({...r, reportSha256: contentSHA256(r)});}
export function migrate(rawV1) {return migrateV1ToV2(rawV1, sha256(rawV1));}
