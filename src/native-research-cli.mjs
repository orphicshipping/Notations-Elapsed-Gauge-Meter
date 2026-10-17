/** Explicit optional native workflow. No implicit build, install, download or caller code-loading. */
import {runNativeKernel, readNativeTraceFile, NativeKernelError} from './native-kernel.mjs';
const usage = `Optional synthetic native research (Node.js 22+ and a reviewed local binary):
  node src/native-research-cli.mjs generate --binary /absolute/path --binary-sha256 HEX [--seed UINT32] [--steps 1..128] [--scenario valid|mixed|refusal]
  node src/native-research-cli.mjs analyze trace.json --binary /absolute/path --binary-sha256 HEX
  node src/native-research-cli.mjs fuzz --binary /absolute/path --binary-sha256 HEX [--seed UINT32] [--cases 1..128] [--steps 1..128]
  node src/native-research-cli.mjs minimize trace.json --target SIGNATURE --binary /absolute/path --binary-sha256 HEX [--max-oracle-calls 1..512]
All operations accept --timeout-ms 1..120000 (default 30000). Output is a Node-owned
verification record; generate's result contains the trace JSON text. A caller must
review and pin the binary. This process boundary is not an OS sandbox. No physical
GPU measurements, hardware access or action authorization are provided.\n`;
const reject = message => {throw new NativeKernelError('input-refusal', message);};
function parse(args, allowed) {
  const values = {};
  for (let i = 0; i < args.length; i += 2) {
    const name = args[i], value = args[i + 1];
    if (!allowed.includes(name) || Object.hasOwn(values, name) || value === undefined) reject(`Unsupported, duplicate or incomplete option: ${name}`);
    if (['--seed', '--steps', '--cases', '--max-oracle-calls', '--timeout-ms'].includes(name)) {
      if (!/^(0|[1-9][0-9]*)$/.test(value)) reject(`${name} requires an unsigned decimal integer`);
      values[name] = Number(value);
    } else values[name] = value;
  }
  return values;
}
try {
  const [operation, ...args] = process.argv.slice(2);
  if (operation === '--help' && args.length === 0) process.stdout.write(usage);
  else {
    if (!['generate', 'analyze', 'fuzz', 'minimize'].includes(operation)) reject(usage.trim());
    const file = ['analyze', 'minimize'].includes(operation) ? args.shift() : null;
    const byOperation = {generate: ['--steps', '--scenario'], analyze: [], fuzz: ['--cases', '--steps'], minimize: ['--target', '--max-oracle-calls']};
    const options = parse(args, ['--binary', '--binary-sha256', '--seed', '--timeout-ms', ...byOperation[operation]]);
    if (!options['--binary'] || !options['--binary-sha256']) reject('Explicit --binary and --binary-sha256 are required');
    let input;
    if (operation === 'generate') input = {steps: options['--steps'] ?? 24, scenario: options['--scenario'] ?? 'mixed'};
    if (operation === 'fuzz') input = {cases: options['--cases'] ?? 20, steps: options['--steps'] ?? 24};
    if (operation === 'analyze') input = {rawText: await readNativeTraceFile(file)};
    if (operation === 'minimize') {
      if (!options['--target']) reject('An explicit --target is required');
      input = {rawText: await readNativeTraceFile(file), target: options['--target'], maxOracleCalls: options['--max-oracle-calls'] ?? 128};
    }
    const report = await runNativeKernel(operation, input, {binaryPath: options['--binary'], binarySha256: options['--binary-sha256'], seed: options['--seed'] ?? 1, timeoutMs: options['--timeout-ms'] ?? 30000});
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  }
} catch (error) {
  const classification = error instanceof NativeKernelError ? error.classification : 'unexpected-code-failure';
  const clean = String(error?.message ?? error).slice(0, 1024).replace(/[\u0000-\u001f\u007f]/g, ' ');
  process.stderr.write(`Native research ${classification}: ${clean}\n`);
  process.exitCode = classification === 'input-refusal' ? 1 : 2;
}
