// SPDX-License-Identifier: AGPL-3.0-only
import {open} from 'node:fs/promises';
import {constants} from 'node:fs';
import {analyze} from './scientific.mjs';

// Bound the actual read, including files that grow after stat. No implicit output file.
try {
  if (process.argv.length !== 3) throw new Error('Usage: node src/cli.mjs <scientific-envelope.json>');
  const file = await open(process.argv[2], constants.O_RDONLY | constants.O_NONBLOCK);
  let bytes;
  try {
    if (!(await file.stat()).isFile()) throw new Error('Input must be a regular file');
    const buffer = Buffer.alloc(1024 * 1024 + 1);
    let total = 0;
    while (total < buffer.length) {
      const {bytesRead} = await file.read(buffer, total, buffer.length - total, null);
      if (!bytesRead) break;
      total += bytesRead;
    }
    if (total > 1024 * 1024) throw new Error('Input exceeds 1 MiB');
    bytes = buffer.subarray(0, total);
  } finally {await file.close();}
  const raw = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(bytes);
  process.stdout.write(JSON.stringify(analyze(raw), null, 2) + '\n');
} catch (error) {
  process.stderr.write(`Scientific backend refused input: ${error.message}\n`);
  process.exitCode = 1;
}
