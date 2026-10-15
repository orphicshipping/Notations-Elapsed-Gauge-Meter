import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile, rm} from 'node:fs/promises';
import {prepareCaplift} from '../scripts/bench-stages.mjs';
import {canonicalJSON} from '../src/canonical-json.mjs';
const require = createRequire(import.meta.url);
const {createRoutes, requestAllowed, routeHandler, verifyReference} = require('../scripts/bench-chromium.cjs');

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
