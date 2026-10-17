// Real Chromium checks for the precomputed invented scenario, in approved CI.
// Loopback only. No device, native bridge, external resource or private input.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');

(async () => {
  const root = path.resolve(process.env.GAUGE_ROOT || process.cwd());
  const {INTERFACE_SCENARIO: fixture} = await import(pathToFileURL(path.join(root, 'web/interface-model-fixture.mjs')));
  const expected = fixture.report;
  let server, browser;
  const errors = [], external = [], activeRequests = [], responses = [];
  try {
    const publicRoot = path.join(root, 'public');
    const types = {'.html':'text/html', '.mjs':'text/javascript', '.css':'text/css', '.svg':'image/svg+xml'};
    const policy = JSON.parse(await fs.readFile(path.join(root, 'vercel.json'), 'utf8'));
    const documentHeaders = Object.fromEntries((policy.headers?.[0]?.headers || []).map(item => [item.key, item.value]));
    server = http.createServer(async (req, res) => {
      try {
        const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
        const filename = path.resolve(publicRoot, '.' + pathname);
        if (!filename.startsWith(publicRoot + path.sep)) {res.writeHead(403).end(); return;}
        res.writeHead(200, {'Content-Type':types[path.extname(filename)] || 'text/plain', ...documentHeaders});
        res.end(await fs.readFile(filename));
      } catch {res.writeHead(404).end('Not found');}
    });
    await new Promise((resolve, reject) => {server.once('error', reject); server.listen(0, '127.0.0.1', resolve);});
    const target = `http://127.0.0.1:${server.address().port}/web/interface-model.html`;
    const origin = new URL(target).origin;
    browser = await chromium.launch({channel:'chrome', headless:true, chromiumSandbox:true, timeout:30000});
    console.log(JSON.stringify({browser:browser.version(), channel:'chrome', scenario:expected.source.traceId, sandboxRequested:true}));
    const context = await browser.newContext();
    await context.addInitScript({path:path.join(root, 'scripts/vendor/axe.min.js')});
    await context.addInitScript(() => {
      window.__cspViolations = [];
      window.__hardwareApiAccess = [];
      document.addEventListener('securitypolicyviolation', event => window.__cspViolations.push(`${event.effectiveDirective} ${event.blockedURI}`));
      for (const name of ['gpu', 'usb', 'serial', 'hid', 'bluetooth']) Object.defineProperty(navigator, name, {
        configurable:true, get() {window.__hardwareApiAccess.push(name); return undefined;}
      });
    });
    await context.route('**/*', route => {
      const request = route.request(), url = new URL(request.url());
      if (['http:', 'https:'].includes(url.protocol) && url.origin !== origin) {external.push(url.href); return route.abort('blockedbyclient');}
      if (['fetch', 'xhr', 'websocket', 'eventsource'].includes(request.resourceType())) activeRequests.push(`${request.resourceType()} ${url.href}`);
      return route.continue();
    });
    context.on('page', page => {
      page.on('pageerror', error => errors.push(error.message));
      page.on('response', response => {if (response.status() >= 400) responses.push(`${response.status()} ${response.url()}`);});
    });
    async function checkIsolation(page) {
      assert.deepEqual(await page.evaluate(() => window.__cspViolations), [], 'CSP violations');
      assert.deepEqual(await page.evaluate(() => window.__hardwareApiAccess), [], 'hardwareApiAccess must remain empty');
    }
    const screenshots = new Map([[375, 'interface-model-375.png'], [1440, 'interface-model-1440.png']]);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    await page.goto(target);
    await page.waitForFunction(() => document.getElementById('interface-status').textContent.startsWith('Content identities match'));
    assert(await page.locator('#interface-results').isVisible());
    assert.equal(await page.locator('#interface-report-hash').textContent(), expected.reportSha256);
    assert.equal(await page.locator('#interface-raw-hash').textContent(), expected.source.rawTextSha256);
    assert.equal(await page.locator('#interface-model-hash').textContent(), expected.model.contractSha256);
    assert.equal(await page.locator('#interface-events tr').count(), expected.events.length);
    assert.match(await page.locator('#interface-events').textContent(), /COMPLETION_OUT_OF_ORDER/);
    const counters = await page.locator('#interface-counters').evaluate(el => Object.fromEntries([...el.querySelectorAll('dt')].map(dt => [dt.textContent, dt.nextElementSibling.textContent])));
    assert.equal(counters.Accepted, String(expected.measurements.accepted));
    assert.equal(counters.Refused, String(expected.measurements.refused));
    assert.equal(counters['Completed copy bytes'], '6');
    assert.equal(counters['Cancelled jobs'], '1');
    assert.equal(counters['Accepted span (logical ticks)'], String(expected.measurements.acceptedTickSpan));
    await page.locator('#interface-step').focus();
    await page.keyboard.press('ArrowRight');
    assert.deepEqual(JSON.parse(await page.locator('#interface-state').textContent()), fixture.states[1]);
    await page.locator('#interface-step').evaluate(el => {el.value = '7'; el.dispatchEvent(new Event('input', {bubbles:true}));});
    assert.match(await page.locator('#interface-selected').textContent(), /COMPLETION_OUT_OF_ORDER/);
    assert.equal(await page.locator('#interface-state-hash').textContent(), expected.events[6].beforeStateSha256);
    await page.locator('#interface-next').click();
    assert.deepEqual(JSON.parse(await page.locator('#interface-state').textContent()), fixture.states[8]);
    await page.locator('#interface-previous').click();
    assert.deepEqual(JSON.parse(await page.locator('#interface-state').textContent()), fixture.states[7]);
    await page.locator('#interface-step').focus();
    await page.keyboard.press('End');
    assert(await page.locator('#interface-next').isDisabled());
    assert.deepEqual(JSON.parse(await page.locator('#interface-state').textContent()), expected.finalState);
    await page.keyboard.press('Home');
    assert(await page.locator('#interface-previous').isDisabled());
    for (const [width, filename] of screenshots) {
      await page.setViewportSize({width, height:1000});
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `page overflow at ${width}`);
      const violations = await page.evaluate(async () => (await axe.run(document, {resultTypes:['violations']})).violations.map(item => ({id:item.id, impact:item.impact, nodes:item.nodes.map(node => node.target)})));
      assert.deepEqual(violations, [], `axe violations at ${width}: ${JSON.stringify(violations)}`);
      if (process.env.GAUGE_ARTIFACT_DIR) {
        await fs.mkdir(process.env.GAUGE_ARTIFACT_DIR, {recursive:true});
        await page.screenshot({path:path.join(process.env.GAUGE_ARTIFACT_DIR, filename), fullPage:true});
      }
    }
    await checkIsolation(page);
    const unavailable = await context.newPage();
    await unavailable.addInitScript(() => Object.defineProperty(window, 'crypto', {configurable:true, value:undefined}));
    await unavailable.goto(target);
    await unavailable.waitForFunction(() => document.getElementById('interface-status').textContent.startsWith('Could not verify'));
    assert.match(await unavailable.locator('#interface-status').textContent(), /WebCrypto/);
    assert(await unavailable.locator('#interface-results').isHidden());
    assert.equal(await unavailable.locator('#interface-events tr').count(), 0);
    await checkIsolation(unavailable);
    const corrupt = await context.newPage();
    const changed = structuredClone(fixture); changed.states[1].buffers[0].bytes[0] = 255;
    await corrupt.route('**/interface-model-fixture.mjs', route => route.fulfill({status:200, contentType:'text/javascript', body:'export const INTERFACE_SCENARIO = ' + JSON.stringify(changed) + ';\n'}));
    await corrupt.goto(target);
    await corrupt.waitForFunction(() => document.getElementById('interface-status').textContent.startsWith('Could not verify'));
    assert(await corrupt.locator('#interface-results').isHidden());
    assert.equal(await corrupt.locator('#interface-events tr').count(), 0);
    await checkIsolation(corrupt);
    assert.deepEqual(external, [], 'external requests');
    assert.deepEqual(activeRequests, [], 'no fetch/XHR/stream/native endpoint requests');
    assert.deepEqual(errors, [], 'page errors');
    assert.deepEqual(responses, [], 'HTTP failures');
    console.log('Interface Model Chromium checks passed: identities, event/state selection, counters, missing crypto, altered fixture, widths, axe, CSP and no external/device/API access.');
  } finally {
    if (browser) await browser.close();
    if (server) await new Promise(resolve => server.close(resolve));
  }
})().catch(error => {console.error(error); process.exitCode = 1;});
