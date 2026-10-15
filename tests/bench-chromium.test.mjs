import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';
import {readFile, rm} from 'node:fs/promises';
import {prepareCaplift} from '../scripts/bench-stages.mjs';
import {canonicalJSON} from '../src/canonical-json.mjs';
const require = createRequire(import.meta.url);
const {createRoutes, requestAllowed, routeHandler, verifyReference, launchChromium, runtimeMetadata} = require('../scripts/bench-chromium.cjs');
const intendedCases = ['P2a-v1', 'P2a-v2', 'P2b-21000-v1', 'P2b-21000-v2', 'P2b-210000-v1', 'P2b-210000-v2'];
const runCLI = body => spawnSync(process.execPath, ['-e', `const {runCLI, launchChromium} = require(${JSON.stringify(require.resolve('../scripts/bench-chromium.cjs'))}); ${body}`], {encoding: 'utf8'});

test('launch wrapper requires installed Chrome channel, sandbox, headless mode and bounded timeout', async () => {
  let received;
  const marker = {};
  assert.equal(await launchChromium(async options => {received = options; return marker;}, intendedCases), marker);
  assert.deepEqual(received, {channel: 'chrome', headless: true, chromiumSandbox: true, timeout: 30000});
});

test('successful runtime metadata records actual versions and nullable runner image identity', () => {
  const browser = {version: () => 'actual-browser-version'};
  assert.deepEqual(runtimeMetadata(browser, 'actual-user-agent', 'actual-playwright-version', {ImageOS: 'ubuntu24', ImageVersion: 'actual-image-version'}), {
    runtime: {name: 'Google Chrome', channel: 'chrome', sandboxRequested: true, version: 'actual-browser-version', userAgent: 'actual-user-agent'},
    runner: {imageOS: 'ubuntu24', imageVersion: 'actual-image-version', playwrightVersion: 'actual-playwright-version'}});
  assert.deepEqual(runtimeMetadata(browser, 'actual-user-agent', 'actual-playwright-version', {}).runner,
    {imageOS: null, imageVersion: null, playwrightVersion: 'actual-playwright-version'});
});

test('CLI emits exact safe NOT_RUN JSON and exits nonzero when injected browser launch fails', () => {
  const child = runCLI(`runCLI(() => launchChromium(async () => {throw new Error('synthetic launch diagnostic\\nprivate args ' + 'x'.repeat(2000));}, ${JSON.stringify(intendedCases)}));`);
  const expected = {schema: 'microgauge-chromium-stage-benchmark/1', status: 'NOT_RUN', phase: 'browser-launch', runtime: null,
    sourceRevision: null, sourceDirty: null, options: {repeats: 20, warmups: 3, cases: intendedCases, hash: 'chromiumWebCrypto'}, cases: [],
    error: {name: 'BrowserLaunchError', message: 'Chromium could not launch; no benchmark cases ran.'}};
  assert.equal(child.error, undefined); assert.equal(child.status, 1);
  assert.equal(child.stdout, JSON.stringify(expected, null, 2) + '\n');
  assert.match(child.stderr, /synthetic launch diagnostic/);
  assert.doesNotMatch(child.stdout, /private args|stages|p50Ms|userAgent|timing/);
});

test('CLI preserves successful output and never labels an unrelated failure NOT_RUN', () => {
  const output = {schema: 'existing-success-receipt', cases: [{id: 'measured', paths: {chromiumWebCrypto: {stages: {}}}}]};
  const success = runCLI(`runCLI(async () => (${JSON.stringify(output)}));`);
  assert.equal(success.status, 0); assert.equal(success.stderr, '');
  assert.equal(success.stdout, JSON.stringify(output, null, 2) + '\n');
  const failed = runCLI(`runCLI(async () => {throw Object.assign(new Error('after measurements'), {receipt: {status: 'NOT_RUN'}});});`);
  assert.equal(failed.status, 1); assert.equal(failed.stdout, ''); assert.match(failed.stderr, /after measurements/);
});

test('browser routes expose only explicit neutral modules and benchmark-only cap copies', async () => {
  const copy = await prepareCaplift();
  try {
    const routes = await createRoutes(copy.directory);
    const modules = ['canonical-json.mjs', 'evidence.mjs', 'procedure.mjs', 'scientific-core.mjs', 'uncertainty-core.mjs'];
    assert.deepEqual([...routes.keys()].sort(), ['/', '/scripts/bench-stage-core.mjs', ...['shipping', 'caplift'].flatMap(kind => modules.map(file => `/${kind}/src/${file}`))].sort());
    for (const file of modules) {
      assert.equal(routes.get(`/shipping/src/${file}`).body, await readFile(new URL(`../src/${file}`, import.meta.url), 'utf8'));
      assert.equal(routes.get(`/caplift/src/${file}`).body, await readFile(`${copy.directory}/src/${file}`, 'utf8'));
      assert.doesNotMatch(routes.get(`/shipping/src/${file}`).body, /from ['"]node:/);
    }
    assert.notEqual(routes.get('/shipping/src/evidence.mjs').body, routes.get('/caplift/src/evidence.mjs').body);
    assert.match(routes.get('/').body, /<link rel="icon" href="data:,">/);
  } finally {await rm(copy.directory, {recursive: true, force: true});}
});

test('server and browser request policies deny every route outside the fixed GET allowlist', () => {
  const routes = new Map([['/', {body: '<title>synthetic</title>', type: 'text/html'}], ['/scripts/bench-stage-core.mjs', {body: 'export {};', type: 'text/javascript'}]]);
  const origin = 'http://127.0.0.1:43210';
  assert.equal(requestAllowed(`${origin}/`, 'GET', origin, routes), true);
  for (const url of [`${origin}/private.json`, `${origin}/src/scientific.mjs`, `${origin}/?secret=1`, `${origin}/#x`, 'https://example.com/', 'http://localhost:43210/', 'file:///etc/passwd', 'data:text/html,test']) assert.equal(requestAllowed(url, 'GET', origin, routes), false, url);
  assert.equal(requestAllowed(`${origin}/`, 'POST', origin, routes), false);
  const handle = routeHandler(routes);
  function request(url, method = 'GET') {
    const response = {writeHead(status, headers) {this.status = status; this.headers = headers; return this;}, end(body) {this.body = body;}};
    handle({url, method}, response); return response;
  }
  assert.equal(request('/').body, '<title>synthetic</title>');
  assert.equal(request('/scripts/bench-stage-core.mjs').headers['Content-Type'], 'text/javascript');
  assert.match(request('/').headers['Content-Security-Policy'], /connect-src 'none'/);
  for (const path of ['/src/scientific.mjs', '/../src/scientific.mjs', '/%2e%2e/src/scientific.mjs', '/?fixture=private', '/scripts/bench-stage-core.mjs?x=1', '/private.json']) assert.equal(request(path).status, 404, path);
  assert.equal(request('/', 'POST').status, 404);
});

test('reference verification requires both pins and exact full canonical report equality', () => {
  const expected = {inputSha256: 'input', reportSha256: 'report'};
  const adapterReport = {...expected, frames: [{value: 1.25, status: 'qualified'}]};
  const canonical = canonicalJSON(adapterReport);
  assert.doesNotThrow(() => verifyReference(canonical, adapterReport, expected, canonicalJSON));
  for (const report of [{...adapterReport, inputSha256: 'wrong'}, {...adapterReport, reportSha256: 'wrong'}, {...adapterReport, extra: true}, {...adapterReport, frames: [{value: 1.25000000000001, status: 'qualified'}]}]) assert.throws(() => verifyReference(canonicalJSON(report), adapterReport, expected, canonicalJSON));
  assert.throws(() => verifyReference(canonical, {...adapterReport, inputSha256: 'wrong'}, expected, canonicalJSON));
  assert.throws(() => verifyReference(JSON.stringify(adapterReport, null, 2), adapterReport, expected, canonicalJSON));
});
