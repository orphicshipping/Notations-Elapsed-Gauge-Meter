// SPDX-License-Identifier: AGPL-3.0-only
import {createHash} from 'node:crypto';
import {canonicalJSON} from './canonical-json.mjs';
export {canonicalJSON} from './canonical-json.mjs';

export function contentSHA256(value) {
  return createHash('sha256').update(canonicalJSON(value), 'utf8').digest('hex');
}
