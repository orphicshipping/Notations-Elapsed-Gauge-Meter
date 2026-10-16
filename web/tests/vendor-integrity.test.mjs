// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {verifyVendorBytes} from './vendor-integrity.mjs';

const root = new URL('../vendor/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('PROVENANCE.json', root), 'utf8'));
const expectedFiles = ['three.module.js', 'three.core.js', 'THREE-LICENSE.txt'];

test('Three.js manifest identifies exactly the shipped vendor files', () => {
  assert.equal(manifest.package, 'three');
  assert.equal(manifest.version, '0.186.1');
  assert.equal(manifest.registry, 'https://registry.npmjs.org');
  assert.deepEqual(manifest.files.map(entry => entry.file), expectedFiles);
});

for (const name of expectedFiles) {
  test(`${name}: original bytes pass; one-byte mutation and truncation fail`, async () => {
    const entry = manifest.files.find(item => item.file === name);
    const original = await readFile(new URL(name, root));
    assert.equal(verifyVendorBytes(original, entry), true);
    const changed = Buffer.from(original);
    changed[0] ^= 1;
    assert.throws(() => verifyVendorBytes(changed, entry), /digest mismatch/);
    assert.throws(() => verifyVendorBytes(original.subarray(1), entry), /length mismatch/);
    assert.equal(verifyVendorBytes(original, entry), true);
  });
}

test('malformed manifest sizes and hashes fail closed', () => {
  const bytes = Buffer.from('synthetic');
  for (const entry of [null, {}, {bytes:-1}, {bytes:1.5}, {bytes:9,sha256:'bad'}, {bytes:9,sha256:'A'.repeat(64)}]) {
    assert.throws(() => verifyVendorBytes(bytes, entry), /manifest/);
  }
});
