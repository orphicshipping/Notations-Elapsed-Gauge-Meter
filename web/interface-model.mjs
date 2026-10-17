/** Read-only presentation of bundled, invented output; never executes the model. */
import {canonicalJSON} from '../src/canonical-json.mjs';
import {INTERFACE_SCENARIO} from './interface-model-fixture.mjs';

async function sha256(text, crypto) {
  if (!crypto?.subtle) throw new Error('WebCrypto requires HTTPS or localhost.');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
function requireFixture(condition) {
  if (!condition) throw new Error('Bundled synthetic fixture identity or structure mismatch.');
}

/** Consistency with bundled hashes only. No signatures, execution or authentication. */
export async function verifyInterfaceScenario(fixture, crypto = globalThis.crypto) {
  if (!crypto?.subtle) throw new Error('WebCrypto requires HTTPS or localhost.');
  const {report, model, states, generator} = fixture;
  requireFixture(fixture.schema === 'microgauge-interface-browser-scenario/1');
  requireFixture(report?.schema === 'microgauge-simulated-report/1' && report.scope === 'synthetic-model-only');
  for (const flag of ['actionable', 'hardwareAccess', 'hardwareClaimsVerified', 'nativeTiming']) requireFixture(report[flag] === false);
  requireFixture(report.measurements?.basis === 'software-model-and-supplied-logical-ticks' && report.measurements.tickUnit === 'logical-tick');
  requireFixture(Array.isArray(report.events) && report.events.length <= 128 && Array.isArray(states) && states.length === report.events.length + 1);
  requireFixture(typeof report.source?.rawText === 'string' && report.source.rawText.length <= 65536);
  const trace = JSON.parse(report.source.rawText);
  requireFixture(trace.schema === 'microgauge-simulated-interface/1' && trace.traceId === report.source.traceId);
  requireFixture(trace.provenance?.kind === 'synthetic' && trace.provenance.assertion === 'invented-command-sequence');
  requireFixture(trace.provenance.generator === generator?.id && canonicalJSON(trace.provenance) === canonicalJSON(report.source.provenance));
  requireFixture(Array.isArray(trace.commands) && trace.commands.length === report.events.length);
  requireFixture(new TextEncoder().encode(report.source.rawText).byteLength === report.source.byteLength);
  requireFixture(await sha256(report.source.rawText, crypto) === report.source.rawTextSha256);
  requireFixture(await sha256(canonicalJSON(trace), crypto) === report.source.contentSha256);
  requireFixture(model?.id === report.model?.id && await sha256(canonicalJSON(model), crypto) === report.model.contractSha256);
  const {reportSha256, ...body} = report;
  requireFixture(await sha256(canonicalJSON(body), crypto) === reportSha256);
  let previous = await sha256(canonicalJSON(states[0]), crypto);
  requireFixture(previous === report.initialStateSha256);
  for (let i = 0; i < report.events.length; i++) {
    const event = report.events[i];
    requireFixture(event.index === i && canonicalJSON(event.command) === canonicalJSON(trace.commands[i]));
    requireFixture(event.outcome === 'accepted' || event.outcome === 'refused');
    requireFixture(event.beforeStateSha256 === previous);
    const next = await sha256(canonicalJSON(states[i + 1]), crypto);
    requireFixture(next === event.afterStateSha256);
    if (event.outcome === 'refused') requireFixture(next === previous);
    previous = next;
  }
  requireFixture(previous === report.finalStateSha256);
  requireFixture(canonicalJSON(states.at(-1)) === canonicalJSON(report.finalState));
  return fixture;
}

/** Text-only DOM writes; selecting a step never changes or executes the scenario. */
export async function initializeInterfaceModel(doc, fixture = INTERFACE_SCENARIO, crypto = globalThis.crypto) {
  const get = name => doc.getElementById('interface-' + name);
  get('results').hidden = true;
  get('status').textContent = 'Checking bundled content identities locally…';
  try {
    await verifyInterfaceScenario(fixture, crypto);
    const {report, generator, model, states} = fixture;
    const fill = (name, value) => {get(name).textContent = String(value);};
    fill('notice', report.notice);
    fill('generator', `${generator.id}; seed ${generator.seed} (0x${generator.seed.toString(16)}); ${generator.algorithm}. Recorded generator source: ${generator.sourcePath}; SHA-256 ${generator.sourceSha256}.`);
    fill('model-id', report.model.id);
    fill('model-hash', report.model.contractSha256);
    fill('trace-id', report.source.traceId);
    fill('raw-hash', report.source.rawTextSha256);
    fill('content-hash', report.source.contentSha256);
    fill('report-hash', report.reportSha256);
    fill('raw', report.source.rawText);
    fill('model', JSON.stringify(model, null, 2));
    fill('report', JSON.stringify(report, null, 2));
    const stats = report.measurements;
    const counters = [
      ['Commands', stats.commands], ['Accepted', stats.accepted], ['Refused', stats.refused],
      ['Allocated bytes (cumulative)', stats.allocatedBytes], ['Explicit write bytes', stats.writtenBytes],
      ['Completed copy bytes', stats.copiedBytes], ['Completed jobs', stats.completedJobs],
      ['Cancelled jobs', stats.cancelledJobs], ['Peak queue depth', stats.peakQueueDepth],
      ['Final queue depth', stats.finalQueueDepth], ['Resets', stats.resets],
      ['Accepted span (logical ticks)', stats.acceptedTickSpan],
      ['Completion latency sum (logical ticks)', stats.completionLatencyTicks.sum]
    ];
    get('counters').replaceChildren();
    for (const [label, value] of counters) {
      const term = doc.createElement('dt'), description = doc.createElement('dd');
      term.textContent = label; description.textContent = String(value);
      get('counters').append(term, description);
    }
    get('events').replaceChildren();
    for (const event of report.events) {
      const row = doc.createElement('tr');
      for (const value of [event.index + 1, event.command.tick, event.command.op,
        event.outcome, event.reasonCode || 'synthetic-transition']) {
        const cell = doc.createElement('td'); cell.textContent = String(value); row.append(cell);
      }
      get('events').append(row);
    }
    let selected = 0;
    function select(index) {
      if (!Number.isInteger(index) || index < 0 || index >= states.length) return false;
      selected = index;
      get('step').value = String(index);
      get('step').setAttribute('aria-valuetext', index ? `After command ${index} of ${report.events.length}` : 'Initial state');
      get('previous').disabled = index === 0;
      get('next').disabled = index === states.length - 1;
      const event = report.events[index - 1];
      fill('selected', event ? `Command ${index} of ${report.events.length}: ${event.command.op} at supplied logical tick ${event.command.tick}; ${event.outcome}${event.reasonCode ? ': ' + event.reasonCode : ''}.` : 'Initial state, before all commands.');
      fill('state', JSON.stringify(states[index], null, 2));
      fill('command', event ? JSON.stringify({command: event.command, effects: event.effects}, null, 2) : 'No command selected.');
      fill('state-hash', event?.afterStateSha256 || report.initialStateSha256);
      return true;
    }
    get('step').max = String(states.length - 1);
    get('step').addEventListener('input', () => select(Number(get('step').value)));
    get('previous').addEventListener('click', () => select(selected - 1));
    get('next').addEventListener('click', () => select(selected + 1));
    select(0);
    get('results').hidden = false;
    fill('status', 'Content identities match the bundled hashes. Consistency only, not authenticity, model validation or hardware verification.');
    return {select};
  } catch (error) {
    get('status').textContent = `Could not verify the precomputed fixture: ${error.message} Results remain hidden.`;
    return null;
  }
}

if (typeof document !== 'undefined') initializeInterfaceModel(document);
