import test from 'node:test';
import assert from 'node:assert/strict';
import {copyFile, mkdir, mkdtemp, readFile, rm, stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname, join, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildStatic, WEB_FILES, BROWSER_FILES, renderSourceLink} from '../../scripts/build.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const brand = 'Notations-Elapsed-Gauge-Meter';
const read = path => readFile(join(root, path), 'utf8');

test('project-facing names use the exact research brand while compatibility names remain', async () => {
  const [readme, plan, index, model] = await Promise.all([
    read('README.md'), read('docs/research-plan.md'), read('web/index.html'), read('web/interface-model.html')
  ]);
  assert(readme.startsWith(`# ${brand}\n`));
  assert(plan.startsWith(`# ${brand} research plan\n`));
  assert(index.includes(`<title>${brand} / Offline research workbench</title>`));
  assert(index.includes(`<h1>${brand}</h1>`));
  assert(index.includes(`role="tablist" aria-label="${brand} data panels"`));
  assert(model.includes(`<title>${brand} / Synthetic Interface Model</title>`));
  assert(model.includes(`<a href="./">← ${brand} workbench</a>`));
  for (const html of [index, model]) assert.doesNotMatch(html, /MicroGauge|MICROGAUGE|GaugeLink|GAUGELINK/);
  assert(index.includes('microgauge-scientific/1 JSON'));
  assert(readme.includes('`microgauge-scientific/1`'));
  assert(readme.includes('`microgauge-*`'));
  assert(plan.includes('`microgauge-*`'));
  assert.match(index, /SYNTHETIC DEMO \+ LOCAL REPLAY · NO LIVE CLEARANCE/);
  assert.match(model, /SYNTHETIC · PRECOMPUTED · NON-ACTIONABLE/);
  for (const html of [index, model]) {
    assert.match(html, /connect-src 'none'/);
    assert.match(html, /The project name describes a research direction, not physical processing-time measurement/);
  }
  assert.match(model, /Logical ticks are supplied labels with no wall-clock conversion/);
  for (const partial of ['header.html', 'footer.html']) assert(index.includes((await read(`web/partials/${partial}`)).trim()));
});

test('the research scope separates proposals, synthetic cases and unverified observations', async () => {
  const readme = await read('README.md'), plan = await read('docs/research-plan.md');
  for (const text of [readme, plan]) {
    assert.match(text, /affordable optimization research/);
    assert.match(text, /separately acquired/);
    assert.match(text, /inexpensive or used GPUs/);
    assert.match(text, /hypotheses/);
    assert.match(text, /supplied logical ticks|supplied\nlogical ticks/);
    assert.match(text, /unverified/);
  }
  assert.match(plan, /not an executable GPU\nworkload/);
  assert.match(plan, /does not establish compatibility or imply\nthat the earlier laptop GPU is removable/);
  assert.match(plan, /statistical significance/);
});

test('branded static pages retain packaged links, source repository and licence paths', async () => {
  const scratch = await mkdtemp(join(tmpdir(), 'elapsed-meter-brand-'));
  try {
    const files = [...WEB_FILES.map(file => `web/${file}`), ...BROWSER_FILES.map(file => `src/${file}`), 'LICENSE'];
    for (const file of files) {
      const target = join(scratch, file);
      await mkdir(dirname(target), {recursive: true});
      await copyFile(join(root, file), target);
    }
    const revision = 'a'.repeat(40);
    await buildStatic(scratch, {revision, dirty: false});
    const built = join(scratch, 'public');
    const landing = await readFile(join(built, 'index.html'), 'utf8');
    assert(landing.includes(`<title>${brand} offline research demo</title>`));
    assert(landing.includes(`href="./web/">Open the ${brand} offline research demo</a>`));
    const sourceLink = renderSourceLink({revision});
    assert(sourceLink.includes(`https://github.com/notationsystems/Notations-MicroGauge-Demo/tree/${revision}`));
    for (const file of ['index.html', 'web/index.html', 'web/interface-model.html']) {
      const html = await readFile(join(built, file), 'utf8');
      if (file.startsWith('web/')) {
        assert(html.includes(sourceLink));
        assert(html.includes('href="../LICENSE.txt"'));
      }
      for (const [, link] of html.matchAll(/\b(?:href|src)="([^"]+)"/g)) {
        if (/^(?:[a-z]+:|#)/i.test(link)) continue;
        const path = resolve(dirname(join(built, file)), link.split(/[?#]/, 1)[0]);
        assert(path === built || path.startsWith(built + sep), `link must remain in static output: ${link}`);
        const info = await stat(path);
        assert(info.isFile() || (info.isDirectory() && (await stat(join(path, 'index.html'))).isFile()), `missing packaged link: ${file} -> ${link}`);
      }
    }
    assert.equal(await readFile(join(built, 'LICENSE.txt'), 'utf8'), await read('LICENSE'));
  } finally {
    await rm(scratch, {recursive: true, force: true});
  }
});
