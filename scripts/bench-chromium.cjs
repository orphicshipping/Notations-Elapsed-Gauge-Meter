// Synthetic Chromium stage timings only. Run in approved CI; no DOM/frame-time claim.
const assert = require('node:assert/strict');
const {readFile, rm} = require('node:fs/promises');
const {join, resolve} = require('node:path');
const {pathToFileURL} = require('node:url');
const {createHash} = require('node:crypto');
const {execFileSync} = require('node:child_process');
const http = require('node:http');
const ROOT = resolve(__dirname, '..'), MODULES = ['canonical-json.mjs', 'evidence.mjs', 'procedure.mjs', 'scientific-core.mjs', 'uncertainty-core.mjs'];
const sha256 = text => createHash('sha256').update(text, 'utf8').digest('hex');
async function createRoutes(copyDirectory) {
  const routes = new Map([['/', {body: '<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><title>Synthetic stage benchmark</title>', type: 'text/html'}]]);
  routes.set('/scripts/bench-stage-core.mjs', {body: await readFile(join(ROOT, 'scripts/bench-stage-core.mjs'), 'utf8'), type: 'text/javascript'});
  for (const [prefix, directory] of [['shipping', ROOT], ['caplift', copyDirectory]]) for (const file of MODULES) routes.set(`/${prefix}/src/${file}`, {body: await readFile(join(directory, 'src', file), 'utf8'), type: 'text/javascript'});
  return routes;
}
function requestAllowed(url, method, origin, routes) {
  try {const target = new URL(url); return method === 'GET' && target.origin === origin && !target.username && !target.password && !target.search && !target.hash && routes.has(target.pathname);} catch {return false;}
}
function routeHandler(routes) {
  return (req, res) => {
    const resource = req.method === 'GET' && routes.get(req.url);
    if (!resource) {res.writeHead(404).end(); return;}
    res.writeHead(200, {'Content-Type': resource.type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; script-src 'self'; img-src data:; connect-src 'none'; base-uri 'none'; frame-ancestors 'none'"}); res.end(resource.body);
  };
}
function verifyReference(canonicalReport, adapterReport, expected, canonical) {
  assert.equal(adapterReport.inputSha256, expected.inputSha256, 'Node adapter input pin');
  assert.equal(adapterReport.reportSha256, expected.reportSha256, 'Node adapter report pin');
  assert.equal(canonicalReport, canonical(adapterReport), 'Complete canonical report bytes differ');
  assert.deepEqual(JSON.parse(canonicalReport), adapterReport, 'Complete Node/Chromium report differs');
}
class BrowserLaunchError extends Error {
  constructor(cause, cases) {
    super('Chromium could not launch; no benchmark cases ran.', {cause});
    this.receipt = {schema: 'microgauge-chromium-stage-benchmark/1', status: 'NOT_RUN', phase: 'browser-launch', runtime: null,
      sourceRevision: null, sourceDirty: null, options: {repeats: 20, warmups: 3, cases, hash: 'chromiumWebCrypto'}, cases: [],
      error: {name: 'BrowserLaunchError', message: this.message}};
  }
}
async function launchChromium(launch, cases) {
  try {return await launch({channel: 'chrome', headless: true, chromiumSandbox: true, timeout: 30000});}
  catch (cause) {throw new BrowserLaunchError(cause, cases);}
}
function runtimeMetadata(browser, userAgent, playwrightVersion, env = process.env) {
  return {runtime: {name: 'Google Chrome', channel: 'chrome', sandboxRequested: true, version: browser.version(), userAgent},
    runner: {imageOS: env.ImageOS ?? null, imageVersion: env.ImageVersion ?? null, playwrightVersion}};
}
async function browserCase({id}) {
  const {CASES, makeFixture, measureStages, webCryptoSHA256} = await import('/scripts/bench-stage-core.mjs');
  const {raw, ...fixture} = makeFixture(id), base = `/${fixture.envelope === 'shipping' ? 'shipping' : 'caplift'}/src/`;
  const core = await import(base + (fixture.version === 1 ? 'scientific-core.mjs' : 'uncertainty-core.mjs'));
  const {canonicalJSON: canonical} = await import(base + 'canonical-json.mjs'), {PROCEDURE} = await import(base + 'procedure.mjs');
  let canonicalReport;
  const measurement = await measureStages({raw, repeats: 20, warmups: 3, expected: CASES.find(c => c.id === id),
    parse: fixture.version === 1 ? core.parseSource : core.parseSourceV2, summarize: fixture.version === 1 ? core.summarizeSource : core.summarizeSourceV2,
    canonical, sha256: webCryptoSHA256, now: () => performance.now(), procedureSha256: await webCryptoSHA256(canonical(PROCEDURE)),
    verifyReport: report => {canonicalReport ??= canonical(report);}});
  return {...fixture, paths: {chromiumWebCrypto: measurement}, canonicalReport};
}
async function benchmark() {
  assert.equal(Number(process.versions.node.split('.')[0]), 24, 'This P2 receipt requires Node 24');
  const deadline = Date.now() + 360000, {CASES, makeFixture} = await import('./bench-stage-core.mjs');
  const {prepareCaplift} = await import('./bench-stages.mjs'), {canonicalJSON} = await import('../src/canonical-json.mjs');
  const copy = await prepareCaplift(); let server, browser;
  try {
    const routes = await createRoutes(copy.directory), blocked = [], errors = [];
    server = http.createServer(routeHandler(routes)); server.requestTimeout = 15000; server.headersTimeout = 15000;
    await new Promise((resolve, reject) => {server.once('error', reject); server.listen(0, '127.0.0.1', resolve);});
    const origin = `http://127.0.0.1:${server.address().port}`;
    browser = await launchChromium(options => require('playwright').chromium.launch(options), CASES.map(c => c.id));
    const context = await browser.newContext({serviceWorkers: 'block'});
    await context.route('**/*', route => {const request = route.request(); if (requestAllowed(request.url(), request.method(), origin, routes)) return route.continue(); blocked.push(request.url()); return route.abort('blockedbyclient');});
    const page = await context.newPage(); page.setDefaultTimeout(15000); page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin + '/', {timeout: 15000});
    const userAgent = await page.evaluate(() => {if (!isSecureContext || !crypto.subtle) throw new Error('Secure-context WebCrypto required'); return navigator.userAgent;});
    const output = {schema: 'microgauge-chromium-stage-benchmark/1', ...runtimeMetadata(browser, userAgent, require('playwright/package.json').version), node: process.version, platform: process.platform, arch: process.arch,
      sourceRevision: execFileSync('git', ['rev-parse', 'HEAD'], {cwd: ROOT, encoding: 'utf8'}).trim(), sourceDirty: execFileSync('git', ['status', '--porcelain'], {cwd: ROOT, encoding: 'utf8'}).trim().length > 0,
      provenance: copy.provenance, options: {repeats: 20, warmups: 3, cases: CASES.map(c => c.id), hash: 'chromiumWebCrypto'},
      timing: 'Sequential browser performance.now wall milliseconds; nearest-rank p50/p95; no forced GC.',
      limitations: ['Synthetic repeated two-series workload; no DOM, frame-time, hardware or universal worst-case proof.', 'Parse includes duplicate-key scan, validation and recursive freeze; summarize includes core report freeze.', 'Hash timings include UTF-8 encoding; fixture generation, procedure hashing, exact Node adapter verification and outer adapter freeze are excluded.', 'P2b changes only temporary-copy byte/frame caps; shipping modules and other guards are unchanged.'], cases: []};
    output.harnessSha256 = Object.fromEntries(await Promise.all(['bench-stage-core.mjs', 'bench-stages.mjs', 'bench-chromium.cjs'].map(async file => [file, sha256(await readFile(join(ROOT, 'scripts', file), 'utf8'))])));
    for (const expected of CASES) {
      const fixture = makeFixture(expected.id), directory = fixture.envelope === 'shipping' ? ROOT : copy.directory;
      const adapter = await import(pathToFileURL(join(directory, 'src', fixture.version === 1 ? 'scientific.mjs' : 'scientific-v2.mjs')).href);
      const adapterReport = (fixture.version === 1 ? adapter.analyze : adapter.analyzeV2)(fixture.raw);
      assert.equal(adapterReport.inputSha256, expected.inputSha256); assert.equal(adapterReport.reportSha256, expected.reportSha256);
      assert.ok(Date.now() < deadline, 'Chromium benchmark six-minute deadline exceeded');
      let timer, result;
      try {result = await Promise.race([page.evaluate(browserCase, {id: expected.id}), new Promise((_, reject) => {timer = setTimeout(() => reject(new Error('Chromium benchmark six-minute deadline exceeded')), deadline - Date.now());})]);} finally {clearTimeout(timer);}
      verifyReference(result.canonicalReport, adapterReport, expected, canonicalJSON);
      assert.deepEqual(blocked, [], 'Non-allowlisted browser request'); assert.deepEqual(errors, [], 'Browser page error');
      delete result.canonicalReport; output.cases.push(result);
      process.stderr.write(JSON.stringify({case: expected.id, ...result.paths.chromiumWebCrypto}) + '\n');
    }
    return output;
  } finally {
    try {await browser?.close();} finally {try {if (server) {server.closeAllConnections(); await new Promise(resolve => server.close(resolve));}} finally {await rm(copy.directory, {recursive: true, force: true});}}
  }
}
async function runCLI(run = benchmark) {
  try {process.stdout.write(JSON.stringify(await run(), null, 2) + '\n');}
  catch (error) {
    if (error instanceof BrowserLaunchError) process.stdout.write(JSON.stringify(error.receipt, null, 2) + '\n');
    console.error(error instanceof BrowserLaunchError ? error.cause : error); process.exitCode = 1;
  }
}
module.exports = {createRoutes, requestAllowed, routeHandler, verifyReference, browserCase, benchmark, launchChromium, runtimeMetadata, runCLI};
if (require.main === module) runCLI();
