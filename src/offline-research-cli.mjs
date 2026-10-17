/** Offline synthetic model CLI. Only explicit regular-file reads and stdout/stderr. */
import {open} from 'node:fs/promises';
import {constants} from 'node:fs';
import {analyzeSimulatedTrace, SIMULATED_LIMITS, SyntheticTraceInputError} from './simulated-interface.mjs';
import {generateSyntheticTrace, runOfflineFuzz, minimizeSyntheticTrace, OfflineHarnessInputError} from './offline-fuzz.mjs';

class OfflineCLIInputError extends TypeError {}

const usage = `Synthetic offline research (installed Node.js 22+):
  node src/offline-research-cli.mjs generate [--seed UINT32] [--steps 1..128] [--scenario valid|mixed|refusal]
  node src/offline-research-cli.mjs analyze <trace.json>
  node src/offline-research-cli.mjs fuzz [--seed UINT32] [--cases 1..128] [--steps 1..128]
  node src/offline-research-cli.mjs minimize <trace.json> --target <exact-signature> [--max-oracle-calls 1..512]
Cases × steps must be <=4096. No implicit output files. Expected refusals are not bugs.
Software counts and supplied logical ticks are not physical GPU measurements.\n`;
function options(args, allowed) {
  const parsed = {};
  for (let index = 0; index < args.length; index += 2) {
    const name = args[index];
    if (!Object.hasOwn(allowed, name) || Object.hasOwn(parsed, allowed[name]) || args[index + 1] === undefined) {
      throw new OfflineCLIInputError(`Unsupported, duplicate or incomplete option: ${name}`);
    }
    const key = allowed[name], value = args[index + 1];
    if (['seed', 'steps', 'cases', 'maxOracleCalls'].includes(key)) {
      if (!/^(0|[1-9][0-9]*)$/.test(value)) throw new OfflineCLIInputError(`${name} requires an unsigned decimal integer`);
      parsed[key] = Number(value);
    } else parsed[key] = value;
  }
  return parsed;
}
async function readTrace(path) {
  if (typeof path !== 'string' || path.length === 0) throw new OfflineCLIInputError('An explicit input file is required');
  try {
    const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
    try {
      const stat = await file.stat();
      if (!stat.isFile()) throw new OfflineCLIInputError('Input must be a regular file');
      if (stat.size > SIMULATED_LIMITS.maxInputBytes) throw new OfflineCLIInputError('Input exceeds 65536 bytes');
      const buffer = Buffer.alloc(SIMULATED_LIMITS.maxInputBytes + 1);
      let total = 0;
      while (total < buffer.length) {
        const {bytesRead} = await file.read(buffer, total, buffer.length - total, null);
        if (!bytesRead) break;
        total += bytesRead;
      }
      if (total > SIMULATED_LIMITS.maxInputBytes) throw new OfflineCLIInputError('Input exceeds 65536 bytes');
      // Keep a BOM visible to the strict parser; never silently strip source bytes.
      return new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(buffer.subarray(0, total));
    } finally {await file.close();}
  } catch (error) {
    if (error?.code === 'ERR_ENCODING_INVALID_ENCODED_DATA' || (Number.isInteger(error?.errno) && typeof error?.syscall === 'string')) {
      throw new OfflineCLIInputError(error.message);
    }
    throw error;
  }
}
try {
  const [command, ...args] = process.argv.slice(2);
  let output;
  if (command === '--help' && args.length === 0) output = usage;
  else if (command === 'generate') {
    output = generateSyntheticTrace(options(args, {'--seed': 'seed', '--steps': 'steps', '--scenario': 'scenario'})) + '\n';
  } else if (command === 'analyze' && args.length === 1) {
    output = JSON.stringify(analyzeSimulatedTrace(await readTrace(args[0])), null, 2) + '\n';
  } else if (command === 'fuzz') {
    const report = runOfflineFuzz(options(args, {'--seed': 'seed', '--cases': 'cases', '--steps': 'steps'}));
    output = JSON.stringify(report, null, 2) + '\n';
    if (report.summary.unexpectedFailures) process.exitCode = 2;
  } else if (command === 'minimize' && args.length >= 1) {
    const configuration = options(args.slice(1), {'--target': 'target', '--max-oracle-calls': 'maxOracleCalls'});
    if (!configuration.target) throw new OfflineCLIInputError('Minimization requires an explicit --target signature');
    output = JSON.stringify(minimizeSyntheticTrace(await readTrace(args[0]), configuration), null, 2) + '\n';
  } else throw new OfflineCLIInputError(usage.trim());
  process.stdout.write(output);
} catch (error) {
  const expected = error instanceof OfflineCLIInputError || error instanceof OfflineHarnessInputError ||
    error instanceof SyntheticTraceInputError;
  const clean = (value, limit) => String(value).slice(0, limit).replace(/[\u0000-\u001f\u007f]/g, ' ');
  const detail = clean(error?.message ?? error, 1024);
  const name = clean(error?.name ?? 'NonErrorThrow', 128);
  process.stderr.write(expected ? `Offline research refused: ${detail}\n` : `Unexpected offline research failure: ${name}: ${detail}\n`);
  process.exitCode = expected ? 1 : 2;
}
