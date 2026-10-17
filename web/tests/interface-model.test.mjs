import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile, mkdtemp, mkdir, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash, webcrypto} from 'node:crypto';
import vm from 'node:vm';
import {analyzeSimulatedTrace, SIMULATED_MODEL} from '../../src/simulated-interface.mjs';
import {contentSHA256} from '../../src/content-identity.mjs';
import {WEB_FILES, BROWSER_FILES, buildStatic} from '../../scripts/build.mjs';
import {createInterfaceScenario} from '../interface-model-generate.mjs';
import {INTERFACE_SCENARIO} from '../interface-model-fixture.mjs';
import {verifyInterfaceScenario, initializeInterfaceModel} from '../interface-model.mjs';

const read = name => readFile(new URL('../' + name, import.meta.url), 'utf8');
const hash = text => createHash('sha256').update(text, 'utf8').digest('hex');
const fixture = INTERFACE_SCENARIO;

test('checked-in synthetic fixture exactly recomputes from its named generator and current Node model', async () => {
  assert.deepEqual(fixture, await createInterfaceScenario());
  assert.equal(fixture.generator.id, 'interface-browser-scenario-v1');
  assert.equal(fixture.generator.seed, 0x4d475331);
  assert.equal(fixture.generator.sourceSha256, hash(await read('interface-model-generate.mjs')));
  assert.deepEqual(fixture.model, SIMULATED_MODEL);
  assert.deepEqual(fixture.report, analyzeSimulatedTrace(fixture.report.source.rawText));
  assert.equal(fixture.report.source.provenance.generator, fixture.generator.id);
  assert.equal(fixture.report.scope, 'synthetic-model-only');
  for (const flag of ['actionable', 'hardwareAccess', 'hardwareClaimsVerified', 'nativeTiming']) assert.equal(fixture.report[flag], false);
  assert.equal(fixture.states.length, fixture.report.events.length + 1);
  const trace = JSON.parse(fixture.report.source.rawText);
  fixture.states.forEach((state, i) => {
    const prefix = {...trace, commands: trace.commands.slice(0, i)};
    assert.deepEqual(state, analyzeSimulatedTrace(JSON.stringify(prefix)).finalState);
  });
  assert.deepEqual(fixture.report.events.filter(e => e.outcome === 'refused').map(e => e.reasonCode),
    ['COMPLETION_OUT_OF_ORDER', 'JOB_ALREADY_COMPLETED', 'WRITE_OUT_OF_RANGE', 'JOB_UNKNOWN', 'TICK_REGRESSION']);
  assert.equal(fixture.report.measurements.cancelledJobs, 1);
  assert.equal(fixture.report.measurements.completedJobs, 2);
  assert.equal(fixture.report.measurements.copiedBytes, 6);
  // Enqueued source snapshots survive the later source write.
  assert.deepEqual(fixture.states[8].buffers.find(b => b.bufferId === 'destination').bytes,
    trace.commands[2].bytes);
});

test('browser content identities match Node and keep authenticity explicitly separate', async () => {
  assert.equal(await verifyInterfaceScenario(fixture, webcrypto), fixture);
  assert.equal(fixture.report.model.contractSha256, contentSHA256(SIMULATED_MODEL));
  for (const mutate of [
    f => {f.report.source.rawText += ' ';},
    f => {f.report.measurements.copiedBytes++;},
    f => {f.model.id = 'changed';},
    f => {f.states[1].buffers[0].bytes[0] = 99;},
    f => {f.report.reportSha256 = '0'.repeat(64);},
    f => {f.states.pop();},
    f => {f.report.actionable = true;}
  ]) {
    const changed = structuredClone(fixture); mutate(changed);
    await assert.rejects(verifyInterfaceScenario(changed, webcrypto), /fixture|identity|synthetic/i);
  }
  await assert.rejects(verifyInterfaceScenario(fixture, {}), /WebCrypto/);
});

async function harness(value = fixture, crypto = webcrypto) {
  const nodes = new Map();
  class Element {
    constructor(tag = 'div') {this.tagName = tag; this.textContent = ''; this.hidden = false; this.disabled = false; this.value = ''; this.children = []; this.listeners = {}; this.attributes = {};}
    set innerHTML(_) {throw new Error('HTML injection sink');}
    append(...children) {this.children.push(...children);}
    replaceChildren(...children) {this.children = children; this.textContent = '';}
    setAttribute(name, value) {this.attributes[name] = String(value);}
    addEventListener(type, fn) {this.listeners[type] = fn;}
  }
  for (const match of (await read('interface-model.html')).matchAll(/\bid="([^"]+)"/g)) nodes.set(match[1], new Element());
  nodes.get('interface-results').hidden = true;
  const doc = {getElementById: id => {assert(nodes.has(id), id); return nodes.get(id);}, createElement: tag => new Element(tag)};
  const ui = await initializeInterfaceModel(doc, value, crypto);
  return {ui, nodes, get: id => nodes.get('interface-' + id)};
}
function textOf(node) {return [node.textContent, ...node.children.map(textOf)].join(' ');}

test('DOM renders only precomputed state, every event, full-trace logical counters and provenance', async () => {
  const {ui, get} = await harness();
  assert.equal(get('results').hidden, false);
  assert.match(get('status').textContent, /Content identities match/);
  assert.match(get('status').textContent, /not authenticity/i);
  assert.equal(get('events').children.length, fixture.report.events.length);
  assert.match(textOf(get('events')), /COMPLETION_OUT_OF_ORDER/);
  assert.match(textOf(get('counters')), /logical ticks/);
  assert.match(textOf(get('counters')), /Completed copy bytes/);
  assert.match(get('generator').textContent, /interface-browser-scenario-v1/);
  assert.match(get('generator').textContent, new RegExp(fixture.generator.sourceSha256));
  assert.equal(get('report-hash').textContent, fixture.report.reportSha256);
  assert.equal(get('state-hash').textContent, fixture.report.initialStateSha256);
  assert.equal(get('previous').disabled, true);
  ui.select(8);
  assert.equal(get('state-hash').textContent, fixture.report.events[7].afterStateSha256);
  assert.match(get('selected').textContent, /accepted/);
  assert.deepEqual(JSON.parse(get('state').textContent), fixture.states[8]);
  get('next').listeners.click();
  assert.match(get('selected').textContent, /JOB_ALREADY_COMPLETED/);
  get('previous').listeners.click();
  assert.deepEqual(JSON.parse(get('state').textContent), fixture.states[8]);
  get('step').value = '7'; get('step').listeners.input();
  assert.match(get('selected').textContent, /COMPLETION_OUT_OF_ORDER/);
  ui.select(fixture.states.length - 1);
  assert.equal(get('next').disabled, true);
  for (const bad of [-1, fixture.states.length, NaN, Infinity, 1.2, '4']) assert.equal(ui.select(bad), false);
});

test('missing crypto and changed fixture fail closed with results hidden', async () => {
  for (const [value, crypto] of [[fixture, {}], [{...fixture, states: []}, webcrypto]]) {
    const {get, ui} = await harness(value, crypto);
    assert.equal(ui, null);
    assert.equal(get('results').hidden, true);
    assert.match(get('status').textContent, /Could not verify/);
    assert.equal(get('events').children.length, 0);
  }
});

test('data remains literal text in state and event presentation', async () => {
  const changed = structuredClone(fixture);
  changed.report.notice = '<img src=x onerror=alert(1)>';
  const {reportSha256, ...body} = changed.report;
  changed.report.reportSha256 = contentSHA256(body);
  const {get} = await harness(changed);
  assert.equal(get('notice').textContent, '<img src=x onerror=alert(1)>');
  assert.equal(get('notice').children.length, 0);
});

test('standalone page and module are CSP-safe, isolated and minimally linked', async () => {
  const html = await read('interface-model.html');
  assert.match(html, /connect-src 'none'/);
  assert.match(html, /script-src 'self'/);
  assert.match(html, /style-src 'self'/);
  assert.doesNotMatch(html, /unsafe-inline|unsafe-eval|<script(?![^>]*\bsrc=)|\son\w+=|<input[^>]+type="file"|<iframe/i);
  assert.match(html, /precomputed/i); assert.match(html, /invented/i);
  assert.match(html, /not native GPU observations/i); assert.match(html, /non-actionable/i);
  assert.match(html, /No browser-to-native bridge/);
  assert.match(html, /type="range"/); assert.match(html, /<label[^>]*for="interface-step"/);
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(ids.length, new Set(ids).size);
  const module = await read('interface-model.mjs');
  assert.doesNotMatch(module, /\bfetch\s*\(|XMLHttpRequest|WebSocket|navigator\.|node:|simulated-interface\.mjs|scientific|evidence|innerHTML|insertAdjacentHTML|setInterval|setTimeout/);
  assert.deepEqual([...module.matchAll(/from\s+'([^']+)'/g)].map(m => m[1]),
    ['../src/canonical-json.mjs', './interface-model-fixture.mjs']);
  assert.match(await read('index.html'), /href="\.\/interface-model\.html"/);
  for (const name of ['partials/header.html', 'partials/footer.html']) assert((await read('index.html')).includes((await read(name)).trim()));
});

test('static build includes only allowed browser assets and stamps both page source links', async () => {
  const added = ['interface-model.html', 'interface-model.css', 'interface-model.mjs', 'interface-model-fixture.mjs'];
  for (const file of added) assert(WEB_FILES.includes(file));
  assert(!WEB_FILES.includes('interface-model-generate.mjs'));
  assert(!WEB_FILES.includes('interface-model-contract.md'));
  assert(!BROWSER_FILES.includes('simulated-interface.mjs'));
  const root = await mkdtemp(join(tmpdir(), 'interface-build-'));
  try {
    for (const [folder, files] of [['web', WEB_FILES], ['src', BROWSER_FILES]]) for (const file of files) {
      const path = join(root, folder, file); await mkdir(join(path, '..'), {recursive: true});
      await writeFile(path, file.endsWith('.html') ? '<span data-build-source>Source revision unavailable</span>' : 'test');
    }
    await writeFile(join(root, 'LICENSE'), 'test licence');
    const revision = 'a'.repeat(40);
    const result = await buildStatic(root, {revision, dirty: false});
    for (const file of added) assert(result.files.includes('web/' + file));
    for (const file of ['index.html', 'interface-model.html']) assert.match(await readFile(join(root, 'public/web', file), 'utf8'), new RegExp(revision));
    assert(!result.files.some(name => /generate|contract|tests|native|simulated-interface/.test(name)));
  } finally {await rm(root, {recursive: true, force: true});}
});

test('dedicated browser smoke covers fail-closed verification and only two synthetic screenshot names', async () => {
  const smoke = await readFile(new URL('../../scripts/interface-model-browser-smoke.cjs', import.meta.url), 'utf8');
  assert.match(smoke, /375/); assert.match(smoke, /1440/);
  assert.match(smoke, /securitypolicyviolation/);
  assert.match(smoke, /request\.resourceType/);
  assert.match(smoke, /Could not verify/);
  assert.match(smoke, /webcrypto|crypto/);
  assert.match(smoke, /axe\.run/);
  assert.match(smoke, /hardwareApiAccess/);
  assert.deepEqual([...new Set([...smoke.matchAll(/interface-model-\d+\.png/g)].map(m => m[0]))], ['interface-model-375.png', 'interface-model-1440.png']);
});

function assertScenarioBrowserLaunch(smoke) {
  assert.equal((smoke.match(/chromium\s*\.\s*launch\s*\(/g) || []).length, 1, 'one explicit browser launch without a fallback');
  const invocation = smoke.match(/browser = await chromium\.launch\(([^;]+)\);/);
  assert.ok(invocation, 'one explicit launch expression');
  const options = structuredClone(vm.runInNewContext(`(${invocation[1]})`, {}, {timeout:100}));
  assert.deepEqual(options, {channel:'chrome', headless:true, chromiumSandbox:true, timeout:30000});
  assert.doesNotMatch(smoke, /CHROME_PATH|executablePath|ignoreDefaultArgs|--no-sandbox|--disable(?:-setuid)?-sandbox|chromiumSandbox\s*:\s*false/);
  assert.match(smoke, /console\.log\(JSON\.stringify\(\{browser:browser\.version\(\), channel:'chrome', scenario:expected\.source\.traceId, sandboxRequested:true\}\)\)/,
    'record the selected channel, actual browser version, scenario and requested sandbox');
}

test('dedicated browser smoke uses installed Chrome with sandboxing and records its actual version', async () => {
  assertScenarioBrowserLaunch(await readFile(new URL('../../scripts/interface-model-browser-smoke.cjs', import.meta.url), 'utf8'));
});

test('dedicated browser launch guard rejects weakened options and additional launches', async t => {
  const smoke = await readFile(new URL('../../scripts/interface-model-browser-smoke.cjs', import.meta.url), 'utf8');
  const mutations = [
    ['unbounded timeout', source => source.replace('timeout:30000', 'timeout:0')],
    ['overridden headless mode', source => source.replace('headless:true', 'headless:true, headless:false')],
    ['overridden channel', source => source.replace("channel:'chrome'", "channel:'chrome', channel:'chromium'")],
    ['computed sandbox override', source => source.replace('chromiumSandbox:true', 'chromiumSandbox:true, ["chromiumSandbox"]:false')],
    ['second empty launch', source => source + '\nchromium.launch({});\n'],
    ['second spaced launch', source => source + '\nchromium . launch ({});\n'],
    ['custom executable', source => source.replace('timeout:30000', "timeout:30000, executablePath:'/tmp/browser'")],
    ['custom browser flags', source => source.replace('timeout:30000', "timeout:30000, args:['--no-sandbox']")],
    ['removed default flags', source => source.replace('timeout:30000', 'timeout:30000, ignoreDefaultArgs:true')]
  ];
  for (const [name, mutate] of mutations) await t.test(name, () => {
    const changed = mutate(smoke);
    assert.notEqual(changed, smoke, 'mutation must change the source');
    assert.throws(() => assertScenarioBrowserLaunch(changed));
  });
});
