// SPDX-License-Identifier: AGPL-3.0-only
/** Test-only content consistency check. A matching digest does not authenticate origin. */
import {createHash} from 'node:crypto';

export function verifyVendorBytes(bytes, entry) {
  if (!entry || !Number.isSafeInteger(entry.bytes) || entry.bytes < 0 ||
      typeof entry.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(entry.sha256)) {
    throw new TypeError('Invalid vendor manifest entry');
  }
  if (!(bytes instanceof Uint8Array)) throw new TypeError('Vendor bytes must be a Uint8Array');
  if (bytes.byteLength !== entry.bytes) throw new Error('Vendor length mismatch');
  if (createHash('sha256').update(bytes).digest('hex') !== entry.sha256) {
    throw new Error('Vendor digest mismatch');
  }
  return true;
}
