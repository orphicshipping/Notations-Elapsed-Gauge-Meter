// Real Chromium integration checks. Execute only in the approved CI environment.
// Based on the frontend's browser-check.cjs, extended independently for backtesting.
// Uses synthetic evidence only; no deployment, external requests or secrets.
// Approved CI may retain ten allowlisted synthetic PNG screenshots for one day.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');
const {assertPanelTabs}=require('../web/tests/tabs-browser.cjs');
const {assertLayout}=require('../web/tests/layout-browser.cjs');
const {assertSetupFlow}=require('../web/tests/setup-browser.cjs');

(async () => {
  const root = path.resolve(process.env.GAUGE_ROOT || process.cwd());
  const {analyze} = await import(pathToFileURL(path.join(root, 'src/scientific.mjs')));
  const {syntheticText, SCENARIOS} = await import(pathToFileURL(path.join(root, 'src/demo-fixtures.mjs')));
  let server, browser;
  const errors = [], external = [], responses = [];
  try {
    let target = process.env.GAUGE_URL;
    if (!target) {
      const publicRoot = path.join(root, 'public');
      const types = {'.html':'text/html', '.mjs':'text/javascript', '.js':'text/javascript', '.css':'text/css', '.json':'application/json', '.svg':'image/svg+xml', '.ttf':'font/ttf', '.otf':'font/otf'};
      const policy = JSON.parse(await fs.readFile(path.join(root, 'vercel.json'), 'utf8'));
      const documentHeaders = Object.fromEntries((policy.headers?.[0]?.headers || []).map(item => [item.key, item.value]));
      server = http.createServer(async (req, res) => {
        try {
          const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
          let filename = path.resolve(publicRoot, '.' + pathname);
          if (filename !== publicRoot && !filename.startsWith(publicRoot + path.sep)) {res.writeHead(403).end(); return;}
          if ((await fs.stat(filename)).isDirectory()) filename = path.join(filename, 'index.html');
          res.writeHead(200, {'Content-Type':types[path.extname(filename)] || 'application/octet-stream', ...documentHeaders});
          res.end(await fs.readFile(filename));
        } catch {res.writeHead(404).end('Not found');}
      });
      await new Promise((resolve, reject) => {server.once('error', reject); server.listen(0, '127.0.0.1', resolve);});
      target = `http://127.0.0.1:${server.address().port}${process.env.GAUGE_PAGE || '/web/'}`;
    }
    const origin = new URL(target).origin;
    assert(['127.0.0.1', 'localhost', '[::1]'].includes(new URL(target).hostname), 'Only a loopback test server is permitted');
    browser = await chromium.launch({channel:'chrome', headless:true, chromiumSandbox:true, timeout:30000});
    console.log(JSON.stringify({browser:browser.version(), channel:'chrome', sandboxRequested:true}));
    const context = await browser.newContext({viewport:{width:1440,height:1100}, acceptDownloads:true});
    await context.addInitScript({path: path.join(root, 'scripts/vendor/axe.min.js')});
    await context.addInitScript(() => {
      window.__cspViolations = [];
      document.addEventListener('securitypolicyviolation', event => {
        window.__cspViolations.push(`${event.effectiveDirective} ${event.blockedURI}`);
      });
    });
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (['http:', 'https:'].includes(url.protocol) && url.origin !== origin) {external.push(url.href); return route.abort('blockedbyclient');}
      return route.continue();
    });
    context.on('page', page => {
      page.on('pageerror', error => errors.push(error.message));
      page.on('console', message => {const text = message.text(); if (/Content Security Policy|Refused to/i.test(text)) errors.push(text);});
      page.on('response', response => {if(response.status() >= 400) responses.push(`${response.status()} ${response.url()}`);});
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const text = id => page.locator('#evidence-' + id).textContent();
    const waitHash = hash => page.waitForFunction(expected => {
      const el = document.getElementById('evidence-input-hash');
      return el?.textContent === expected && !document.getElementById('evidence-download').disabled;
    }, hash);
    async function download(id) {
      // Space repeated user export actions; do not burst browser downloads.
      await new Promise(resolve => setTimeout(resolve, 1100));
      console.log(`Checking export ${id}`);
      const ready = page.waitForEvent('download');
      await page.locator('#evidence-' + id).click();
      const result = await ready;
      assert.equal(await result.failure(), null);
      return fs.readFile(await result.path());
    }
    async function compare(raw) {
      const expected = analyze(raw);
      await waitHash(expected.inputSha256);
      assert.equal(await text('method-hash'), expected.procedure.sha256);
      assert.equal(await text('report-hash'), expected.reportSha256);
      assert.equal(await text('total'), String(expected.frameCount));
      assert.equal(await text('refused'), String(expected.refusedFrameCount));
      assert.deepEqual(JSON.parse((await download('report-download')).toString('utf8')), expected);
      assert.deepEqual(await download('download'), Buffer.from(raw, 'utf8'));
      return expected;
    }
    async function importRaw(raw, name = 'synthetic-import.json') {
      await page.locator('#evidence-file').setInputFiles({name,mimeType:'application/json',buffer:Buffer.from(raw)});
      await waitHash(analyze(raw).inputSha256);
      assert.match(await text('mode'), /IMPORTED/);
    }
    await page.goto(target);
    await assertPanelTabs(page,{outputDir:process.env.GAUGE_ARTIFACT_DIR});
    await compare(syntheticText('mixed'));
    await page.locator('#tab-signals').click();
    await page.locator('#thermal-chart').scrollIntoViewIfNeeded();
    await page.waitForFunction(() => document.querySelector('#thermal-chart svg')?.textContent.trim().length > 0 && document.querySelector('#history-chart svg')?.textContent.trim().length > 0);
    await page.locator('#tab-evidence').click();
    await page.locator('#evidence-demo').scrollIntoViewIfNeeded();
    for (const scenario of SCENARIOS) {
      console.log(`Checking synthetic scenario ${scenario}`);
      await page.locator('#evidence-scenario').selectOption(scenario);
      await page.locator('#evidence-demo').click();
      const report = await compare(syntheticText(scenario));
      assert.match(await text('mode'), /SYNTHETIC/);
      assert.match(await text('verdict'), report.frames[0].status === 'refused' ? /REFUSED/ : /ASSERTIONS PASS/);
      if (scenario === 'unknown-age') assert.match(await page.locator('#evidence-readings').textContent(), /UNKNOWN.*unknown/s);
    }
    // Original whitespace and non-ASCII bytes, duplicate identity/reading and gaps.
    const specimen = JSON.parse(syntheticText('mixed'));
    specimen.provenance.description = 'Invented café °C 🎛 fixture';
    specimen.evidence.sessionId = '<img src=x onerror=alert(1)>';
    specimen.evidence.frames.push(structuredClone(specimen.evidence.frames[0]));
    specimen.evidence.frames[0].readings.push(structuredClone(specimen.evidence.frames[0].readings[0]));
    const imported = '\n ' + JSON.stringify(specimen, null, 2) + '\n';
    await importRaw(imported);
    await compare(imported);
    assert.equal(await text('session'), specimen.evidence.sessionId);
    assert.equal(await page.locator('#evidence-session img').count(), 0);
    assert.equal(await page.locator('#evidence-readings tr').count(), 3);
    await page.locator('#evidence-next').click(); await page.locator('#evidence-next').click();
    assert.match(await text('gap'), /RECORDED GAP/);
    // Explicit frame positions retain duplicate frame IDs without conflating records.
    await page.locator('#evidence-scrub').focus(); await page.keyboard.press('End');
    assert.equal(await text('position'), '6 / 6');
    assert.equal(await text('identity'), specimen.evidence.frames[0].id);
    const goodHash = await text('input-hash');
    const invalids = [Buffer.from('{'), Buffer.from(imported.replace(/"value": 62/, '"value":80,"val\\u0075e":62')), Buffer.concat([Buffer.from([239,187,191]),Buffer.from(imported)]), Buffer.from([255]), Buffer.alloc(1048577,32)];
    for (let i = 0; i < invalids.length; i++) {
      await page.locator('#evidence-file').setInputFiles({name:`invalid-${i}.json`,mimeType:'application/json',buffer:invalids[i]});
      await page.waitForFunction(() => document.getElementById('evidence-import-status').textContent.startsWith('Could not load') && !document.getElementById('evidence-download').disabled);
      assert.equal(await text('input-hash'), goodHash);
      assert(await page.locator('#evidence-loaded').isVisible());
    }
    const boundary = JSON.parse(syntheticText('passing'));
    for (const value of [79.9999,80,-0.00001]) {
      boundary.evidence.frames[0].readings[0].value=value;
      const raw=JSON.stringify(boundary); await importRaw(raw); await compare(raw);
      assert.equal(await page.locator('#evidence-readings tr').first().locator('td').nth(1).textContent(), `${value} °C`);
      assert.match(await text('verdict'), value===79.9999?/ASSERTIONS PASS/:/REFUSED/);
    }
    await page.locator('#evidence-scenario').selectOption('passing'); await page.locator('#evidence-demo').click(); await waitHash(analyze(syntheticText('passing')).inputSha256);
    await page.locator('#evidence-scrub').focus(); await page.keyboard.press('ArrowRight'); assert.equal(await text('position'),'2 / 2');
    await page.locator('#evidence-prev').focus(); await page.keyboard.press('Enter'); assert.equal(await text('position'),'1 / 2');
    await page.locator('#evidence-play').click();
    await page.waitForFunction(() => document.getElementById('evidence-position').textContent==='2 / 2' && document.getElementById('evidence-play').getAttribute('aria-pressed')==='false');
    // Native keyboard reachability and automatic width checks, not a visual-design certification.
    await page.locator('.skip-link').focus(); assert(await page.locator('.skip-link').evaluate(el=>el===document.activeElement));
    for (const width of [320,375,768,1024,1440]) {
      await page.setViewportSize({width,height:1000}); await page.waitForTimeout(100);
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`page overflow at ${width}px`);
      assert(await page.locator('#evidence-demo').isVisible());
    }
    await assertLayout(page,{outputDir:process.env.GAUGE_ARTIFACT_DIR});
    await page.locator('#evidence-clear').click();
    assert(await page.locator('#evidence-empty').isVisible()); assert(await page.locator('#evidence-loaded').isHidden());
    assert(await page.locator('#evidence-download').isDisabled());
    const setupPage=await context.newPage();await setupPage.goto(target);await assertSetupFlow(setupPage);
    const csp=[];
    csp.push(...await setupPage.evaluate(()=>window.__cspViolations||[]));
    await setupPage.close();
    // Simulate unavailable WebCrypto before initialization; fail closed with useful empty state.
    const unavailable = await context.newPage();
    await unavailable.addInitScript(() => Object.defineProperty(window,'crypto',{configurable:true,value:undefined}));
    await unavailable.goto(target);
    await unavailable.locator('#tab-evidence').click();
    await unavailable.waitForFunction(()=>document.getElementById('evidence-import-status').textContent.startsWith('Could not load'));
    assert(await unavailable.locator('#evidence-empty').isVisible());
    assert.equal(await unavailable.locator('#evidence-report-hash').textContent(),'');
    assert.match(await unavailable.locator('#evidence-import-status').textContent(),/WebCrypto/);
    csp.push(...await unavailable.evaluate(()=>window.__cspViolations||[]));
    await unavailable.close();
    const audit=await context.newPage();
    await audit.goto(target);
    await audit.waitForFunction(()=>document.getElementById('evidence-mode')?.textContent.includes('SYNTHETIC'));
    const {STOREFRONT_ORIGIN,validateStorefrontOrigin}=await import(path.join(root,'web/storefront-origin.mjs'));
    assert.equal(validateStorefrontOrigin(STOREFRONT_ORIGIN),'https://notation.systems');
    for (const key of ['setup','signals','evidence']) {
      await audit.locator('#tab-'+key).click();
      if (key==='signals') await audit.waitForFunction(()=>document.querySelector('#thermal-chart svg'));
      const violations=await audit.evaluate(async()=>(await axe.run(document,{resultTypes:['violations']})).violations.map(item=>({id:item.id,impact:item.impact,count:item.nodes.length,sample:item.nodes.slice(0,4).map(node=>node.target.join(' '))})));
      console.log(`axe ${key}: ${violations.length} rule${violations.length===1?'':'s'}`);
      assert.deepEqual(violations,[],`axe violations on ${key}: ${JSON.stringify(violations)}`);
    }
    const destinations=await audit.locator('[data-path]').evaluateAll(els=>els.map(el=>({href:el.getAttribute('href'),disabled:el.getAttribute('aria-disabled')})));
    assert(destinations.length>=12&&destinations.every(item=>item.href===null&&item.disabled==='true'),'unverified storefront destinations must remain unavailable');
    assert(await audit.locator('.storefront-status').isVisible());
    await audit.setViewportSize({width:375,height:800});
    await audit.locator('#menu-toggle').click();
    assert.equal(await audit.locator('#menu-toggle').getAttribute('aria-expanded'),'true');
    assert.equal(await audit.locator('#mobile-nav').getAttribute('hidden'),null);
    await audit.keyboard.press('Escape');
    assert.equal(await audit.locator('#mobile-nav').getAttribute('hidden'),'');
    assert(await audit.locator('#menu-toggle').evaluate(el=>el===document.activeElement),'Escape must return focus to Menu');
    csp.push(...await page.evaluate(()=>window.__cspViolations||[]));
    csp.push(...await audit.evaluate(()=>window.__cspViolations||[]));
    await audit.close();
    assert.deepEqual(csp,[],'CSP violations');
    assert.deepEqual(external,[], 'Unexpected external request attempts');
    assert.deepEqual(errors,[], 'Uncaught browser errors');
    assert.deepEqual(responses,[], 'Failed local resource requests');
    console.log('PASS real Chromium: five fixtures match complete Node reports and source bytes; malformed/duplicate/BOM/UTF-8/oversize refusal; precision, gaps, duplicates, replay, keyboard, five widths, empty/error states; axe clean on three tabs; no CSP violations; zero external requests. No deployment or hardware exercised.');
  } finally {
    await browser?.close();
    if (server) await new Promise(resolve => server.close(resolve));
  }
})().catch(error => {console.error(error); process.exitCode = 1;});
