/** Node-only fixed-seed fixture generator. Never shipped to the browser. */
import {readFile, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {analyzeSimulatedTrace, SIMULATED_MODEL} from '../src/simulated-interface.mjs';

const SEED = 0x4d475331;
const GENERATOR = 'interface-browser-scenario-v1';
export async function createInterfaceScenario() {
  let word = SEED;
  const bytes = Array.from({length: 4}, () => {
    word ^= word << 13; word ^= word >>> 17; word ^= word << 5;
    return word >>> 24;
  });
  const enqueue = (jobId, tick, length = 4, destinationOffset = 0) => ({
    op: 'enqueue', tick, jobId, sourceId: 'source', destinationId: 'destination',
    sourceOffset: 0, destinationOffset, length
  });
  const trace = {
    schema: 'microgauge-simulated-interface/1', traceId: 'interface-browser-fixed-v1',
    provenance: {kind: 'synthetic', generator: GENERATOR, assertion: 'invented-command-sequence'},
    commands: [
      {op: 'allocate', tick: 0, bufferId: 'source', size: 4},
      {op: 'allocate', tick: 1, bufferId: 'destination', size: 4},
      {op: 'write', tick: 2, bufferId: 'source', offset: 0, bytes},
      enqueue('copyA', 3),
      {op: 'write', tick: 4, bufferId: 'source', offset: 0, bytes: bytes.map(byte => byte ^ 255)},
      enqueue('copyB', 5, 2, 2),
      {op: 'complete', tick: 6, jobId: 'copyB'},
      {op: 'complete', tick: 7, jobId: 'copyA'},
      {op: 'complete', tick: 8, jobId: 'copyA'},
      {op: 'complete', tick: 9, jobId: 'copyB'},
      {op: 'write', tick: 10, bufferId: 'source', offset: 3, bytes: [1, 2]},
      enqueue('cancelled', 11),
      {op: 'reset', tick: 12},
      {op: 'complete', tick: 13, jobId: 'cancelled'},
      {op: 'allocate', tick: 14, bufferId: 'afterReset', size: 2},
      {op: 'write', tick: 13, bufferId: 'afterReset', offset: 0, bytes: [99]}
    ]
  };
  const rawText = JSON.stringify(trace, null, 2) + '\n';
  const source = await readFile(fileURLToPath(import.meta.url), 'utf8');
  return {
    schema: 'microgauge-interface-browser-scenario/1',
    generator: {id: GENERATOR, seed: SEED, algorithm: 'xorshift32; shifts 13,17,5; high byte; 4 bytes',
      sourcePath: 'web/interface-model-generate.mjs', sourceSha256: createHash('sha256').update(source, 'utf8').digest('hex')},
    model: SIMULATED_MODEL,
    report: analyzeSimulatedTrace(rawText),
    states: Array.from({length: trace.commands.length + 1}, (_, index) =>
      analyzeSimulatedTrace(JSON.stringify({...trace, commands: trace.commands.slice(0, index)})).finalState)
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const fixture = await createInterfaceScenario();
  const moduleText = '/** Pre-generated invented data only. Regenerate: node web/interface-model-generate.mjs */\n' +
    'export const INTERFACE_SCENARIO = ' + JSON.stringify(fixture, null, 2) + ';\n';
  await writeFile(new URL('./interface-model-fixture.mjs', import.meta.url), moduleText);
  console.log(`Generated ${fixture.report.events.length} synthetic events; report SHA-256 ${fixture.report.reportSha256}`);
}
