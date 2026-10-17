/** Dependency-free, allowlisted static build. Never packages imported evidence. */
import {mkdir, copyFile, rm, lstat, readFile, writeFile, mkdtemp, rename} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {join, dirname, resolve} from 'node:path';

export const WEB_FILES = Object.freeze([
  'interface-model.html', 'interface-model.css', 'interface-model.mjs', 'interface-model-fixture.mjs',
  'index.html', 'tokens.css', 'style.css', 'chrome.mjs', 'storefront-origin.mjs', 'app.js', 'model.js', 'boot.mjs', 'renderer.mjs',
  'geometry.mjs', 'fallback.mjs', 'evidence-ui.mjs', 'evidence-controller.mjs', 'panel-tabs.mjs', 'panel-controller.mjs', 'setup-ui.mjs', 'setup-controller.mjs', 'favicon.svg',
  'fonts/title.otf', 'fonts/controls.otf', 'fonts/LICENSE.txt', 'fonts/pixel-7x5_thin.ttf',
  'fonts/pixel-11x5_thin.ttf', 'fonts/pixel-13x7_semibold.ttf', 'fonts/PIXELFONTS-LICENSE.txt',
  'fonts/PIXELFONTS-PROVENANCE.json', 'vendor/three.module.js', 'vendor/three.core.js',
  'vendor/THREE-LICENSE.txt', 'vendor/PROVENANCE.json'
]);
export const BROWSER_FILES = Object.freeze(['browser.mjs', 'scientific-core.mjs', 'evidence.mjs', 'procedure.mjs', 'canonical-json.mjs', 'demo-fixtures.mjs', 'setup-profile.mjs']);
const MARKER = 'microgauge-generated-static-output/1\n';
const ROOT_PAGE = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; base-uri \'none\'; form-action \'none\'"><meta http-equiv="refresh" content="0; url=./web/"><title>Notations-Elapsed-Gauge-Meter offline research demo</title></head><body><p><a href="./web/">Open the Notations-Elapsed-Gauge-Meter offline research demo</a></p><p>Synthetic examples. Local file analysis. No hardware access.</p></body></html>\n';

export function renderSourceLink({revision = null, dirty = false} = {}) {
  if (typeof revision !== 'string' || !/^[a-f0-9]{40}$/.test(revision))
    return '<span data-build-source>Source revision unavailable</span>';
  const label = dirty ? 'Base source revision (local modifications)' : 'Source revision';
  return `<a data-build-source href="https://github.com/notationsystems/Notations-MicroGauge-Demo/tree/${revision}">${label}: ${revision}</a>`;
}
export function sourceIdentity(root, run = execFileSync) {
  try {
    const revision = run('git', ['rev-parse', 'HEAD'], {cwd:root,encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();
    const dirty = Boolean(run('git', ['status','--porcelain','--untracked-files=normal'], {cwd:root,encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim());
    return {revision,dirty};
  } catch {
    // Without a readable Git revision AND status, do not imply exact source identity.
    return {revision:null,dirty:false};
  }
}

async function regularFile(path) {
  const info = await lstat(path);
  if (!info.isFile() || info.isSymbolicLink()) throw new Error(`Build source must be a regular file: ${path}`);
}
export async function buildStatic(root, identity = {}) {
  root = resolve(root);
  const out = join(root, 'public');
  let existing = false;
  try {
    const info = await lstat(out);
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('Build output must be a regular directory');
    if (await readFile(join(out, '.microgauge-build'), 'utf8') !== MARKER) throw new Error('Refusing to replace an unrecognized public directory');
    existing = true;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    // An existing output without the marker must never be removed.
    try {await lstat(out); throw new Error('Refusing to replace an unrecognized public directory');} catch (check) {if (check.code !== 'ENOENT') throw check;}
  }
  const staging = await mkdtemp(join(root, '.microgauge-build-'));
  const mappings = [...WEB_FILES.map(p => [`web/${p}`, `web/${p}`]), ...BROWSER_FILES.map(p => [`src/${p}`, `src/${p}`]), ['LICENSE', 'LICENSE.txt']];
  try {
    for (const [source, target] of mappings) {
      const path = join(root, source);
      // Reject symlinked parent directories too; the allowlist must not escape the project.
      for (const prefix of source.split('/').slice(0, -1).reduce((a, p) => [...a, a.length ? a.at(-1) + '/' + p : p], [])) {
        const info = await lstat(join(root, prefix));
        if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('Build source directory must not be a symlink');
      }
      await regularFile(path);
      await mkdir(dirname(join(staging, target)), {recursive: true});
      await copyFile(path, join(staging, target));
    }
    for (const name of ['index.html', 'interface-model.html']) {
      const pagePath = join(staging, 'web', name);
      const page = await readFile(pagePath, 'utf8');
      await writeFile(pagePath, page.replace('<span data-build-source>Source revision unavailable</span>', renderSourceLink(identity)));
    }
    await writeFile(join(staging, 'index.html'), ROOT_PAGE);
    await writeFile(join(staging, '.microgauge-build'), MARKER);
    if (existing) await rm(out, {recursive: true});
    await rename(staging, out);
  } catch (error) {await rm(staging, {recursive: true, force: true}); throw error;}
  return {directory: out, files: mappings.map(([, target]) => target).concat('index.html', '.microgauge-build')};
}

async function assertStorefrontPartials(root) {
  const html = await readFile(join(root, 'web/index.html'), 'utf8');
  for (const name of ['partials/header.html', 'partials/footer.html']) {
    const partial = (await readFile(join(root, 'web', name), 'utf8')).trim();
    if (!html.includes(partial)) throw new Error(`index.html is missing inlined ${name}`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = dirname(dirname(fileURLToPath(import.meta.url)));
  try {
    await assertStorefrontPartials(root);
    const result = await buildStatic(root, sourceIdentity(root)); console.log(`Built ${result.files.length} allowlisted static files in public/; no install or network.`);}
  catch (error) {console.error(`Static build refused: ${error.message}`); process.exitCode = 1;}
}
