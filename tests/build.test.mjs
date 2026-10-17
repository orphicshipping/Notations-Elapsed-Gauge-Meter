import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, writeFile, readFile, readdir, rm, symlink} from 'node:fs/promises';
import {join, dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {buildStatic, WEB_FILES, BROWSER_FILES} from '../scripts/build.mjs';

async function source() {
  const root = await mkdtemp(join(tmpdir(), 'microgauge-build-test-'));
  for (const p of [...WEB_FILES.map(p => 'web/' + p), ...BROWSER_FILES.map(p => 'src/' + p), 'LICENSE']) {
    await mkdir(dirname(join(root, p)), {recursive: true});
    await writeFile(join(root, p), `fixture ${p}\n`);
  }
  return root;
}
async function list(root, prefix = '') {
  const result = [];
  for (const item of await readdir(join(root, prefix), {withFileTypes: true})) {
    const p = prefix ? `${prefix}/${item.name}` : item.name;
    result.push(...(item.isDirectory() ? await list(root, p) : [p]));
  }
  return result.sort();
}

test('static build exports only allowlisted runtime and license files deterministically', async () => {
  const root = await source();
  try {
    await writeFile(join(root, 'web', 'private-evidence.json'), 'must never publish');
    await writeFile(join(root, '.env'), 'must never publish');
    const first = await buildStatic(root);
    assert.deepEqual(await list(first.directory), [...first.files].sort());
    assert.match(await readFile(join(first.directory, 'index.html'), 'utf8'), /\.\/web\//);
    assert.ok(first.files.includes('src/browser.mjs'));
    assert.equal(first.files.some(p => /cli|scientific\.mjs|content-identity|tests|private|\.env/.test(p)), false);
    await writeFile(join(first.directory, 'stale.txt'), 'generated output left from an old build');
    const second = await buildStatic(root);
    assert.deepEqual(await list(second.directory), [...first.files].sort());
    assert.equal(await readFile(join(second.directory, 'web/index.html'), 'utf8'), 'fixture web/index.html\n');
  } finally {await rm(root, {recursive: true, force: true});}
});

test('failed source validation preserves the last successful generated output', async () => {
  const root = await source();
  try {
    const first = await buildStatic(root);
    const before = await readFile(join(first.directory, 'web/index.html'), 'utf8');
    await rm(join(root, 'src/browser.mjs'));
    await assert.rejects(buildStatic(root));
    assert.equal(await readFile(join(first.directory, 'web/index.html'), 'utf8'), before);
    assert.equal((await readdir(root)).some(p => p.startsWith('.microgauge-build-')), false);
  } finally {await rm(root, {recursive: true, force: true});}
});

test('unrecognized output and symlinked source fail closed', async () => {
  const root = await source();
  try {
    await mkdir(join(root, 'public'));
    await writeFile(join(root, 'public/keep.txt'), 'user-owned content');
    await assert.rejects(buildStatic(root), /unrecognized/);
    assert.equal(await readFile(join(root, 'public/keep.txt'), 'utf8'), 'user-owned content');
    await rm(join(root, 'public'), {recursive: true});
    await rm(join(root, 'src/browser.mjs'));
    await symlink(join(root, 'LICENSE'), join(root, 'src/browser.mjs'));
    await assert.rejects(buildStatic(root), /regular file/);
    await rm(join(root, 'src'), {recursive: true});
    await symlink(join(root, 'web'), join(root, 'src'));
    await assert.rejects(buildStatic(root), /directory must not be a symlink/);
  } finally {await rm(root, {recursive: true, force: true});}
});

test('principal panel modules are included in the static runtime allowlist',()=>{
 assert(WEB_FILES.includes('panel-tabs.mjs'));assert(WEB_FILES.includes('panel-controller.mjs'));
});

test('offline setup runtime and immutable-profile module are included without service code',()=>{
 assert(WEB_FILES.includes('setup-ui.mjs'));assert(WEB_FILES.includes('setup-controller.mjs'));assert(BROWSER_FILES.includes('setup-profile.mjs'));
});

test('CI uses runtime shell paths rather than unavailable job-level runner context', async () => {
  const workflow = await readFile(new URL('../.github/workflows/scientific-backend.yml', import.meta.url), 'utf8');
  assert.doesNotMatch(workflow, /    env:\n/);
  assert.match(workflow, /NODE_PATH="\$RUNNER_TEMP\/microgauge-browser-qa\/node_modules"/);
  assert.match(workflow, /timeout-minutes: 10/);
  assert.match(workflow, /runs-on: ubuntu-24\.04/);
  assert.doesNotMatch(workflow, /self-hosted|secrets\./);
});

test('candidate branch disables Vercel auto-deployment explicitly', async () => {
  const config = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
  assert.deepEqual(config.git.deploymentEnabled, {'work/test-offline-gpu-setup': false, 'work/review-p1-reconciliation': false});
});

test('CI artifacts are restricted to twelve synthetic PNGs with one-day retention', async () => {
  const workflow = await readFile(new URL('../.github/workflows/scientific-backend.yml', import.meta.url), 'utf8');
  assert.match(workflow, /actions\/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02/);
  assert.equal((workflow.match(/actions\/upload-artifact@/g)||[]).length, 2);
  assert.match(workflow, /retention-days: 1\n/);
  assert.match(workflow, /include-hidden-files: false/);
  assert.match(workflow, /GAUGE_ARTIFACT_DIR="\$RUNNER_TEMP\/microgauge-screenshots"/);
  const paths = workflow.split('          name: synthetic-ui-screenshots\n')[1].split('          path: |\n')[1].trim().split('\n').map(line=>line.trim());
  const names = [375,1440].flatMap(width=>['setup','signals','evidence'].map(key=>`microgauge-tabs-${key}-${width}.png`))
    .concat([320,375,768,1440].map(width=>`microgauge-layout-${width}.png`))
    .concat([375,1440].map(width=>`interface-model-${width}.png`));
  assert.deepEqual(paths, names.map(name=>'${{ runner.temp }}/microgauge-screenshots/'+name));
});

test('optional Rust job is independent, pinned and registry-offline without weakening existing gates', async () => {
  const workflow = await readFile(new URL('../.github/workflows/scientific-backend.yml', import.meta.url), 'utf8');
  const native = workflow.split('  optional-native-tests:\n')[1].split('  browser-tests:\n')[0];
  assert.match(native, /runs-on: ubuntu-24\.04/);
  assert.match(native, /timeout-minutes: 5/);
  assert.doesNotMatch(native, /needs:|continue-on-error|secrets\.|contents: write|pull_request_target|self-hosted/);
  assert.match(native, /https:\/\/static\.rust-lang\.org\/dist\/channel-rust-1\.85\.0\.toml/);
  assert.match(native, /009e8b5ff43f12bf644b5e5b9fd89f96453072062a450c623882f64e85405da5/);
  assert.match(native, /sha256sum --check -/);
  assert.match(native, /rustup toolchain install 1\.85\.0 --profile minimal --no-self-update/);
  assert.match(native, /RUSTUP_TOOLCHAIN=1\.85\.0 CARGO_NET_OFFLINE=true cargo test --locked --offline --manifest-path native\/Cargo\.toml/);
  assert.match(native, /RUSTUP_TOOLCHAIN=1\.85\.0 CARGO_NET_OFFLINE=true node scripts\/build-native-kernel\.mjs/);
  assert.match(native, /node tests\/native-kernel-parity\.mjs/);
  assert.match(workflow, /node scripts\/interface-model-browser-smoke\.cjs/);
  assert.match(workflow, /browser-tests:\n    name: Chromium offline demo regression\n    needs: offline-tests/);
});

test('static build writes an exact source revision and honest unknown fallback', async () => {
 const root=await source();
 try {
  const marker='<span data-build-source>Source revision unavailable</span>';
  await writeFile(join(root,'web/index.html'),marker);
  const revision='7d85772a9f7013cea286807145d9cc111f983c2c';
  await buildStatic(root,{revision,dirty:true});
  const html=await readFile(join(root,'public/web/index.html'),'utf8');
  assert(html.includes('/tree/'+revision));assert.match(html,/Base source revision \(local modifications\)/);
  await buildStatic(root,{revision:'<script>',dirty:false});
  assert.equal(await readFile(join(root,'public/web/index.html'),'utf8'),marker);
 } finally {await rm(root,{recursive:true,force:true});}
});

 test('P2 Chromium reuses bounded read-only CI and exports only its synthetic receipt', async () => {
  const workflow = await readFile(new URL('../.github/workflows/scientific-backend.yml', import.meta.url), 'utf8');
  assert.match(workflow, /pull_request:\n    branches: \[main\]/);
  assert.doesNotMatch(workflow, /workflow_dispatch|pull_request_target|contents: write|secrets\./);
  assert.equal((workflow.match(/timeout-minutes: 10/g)||[]).length, 1);
  assert.equal((workflow.match(/playwright@1\.58\.2/g)||[]).length, 1);
  assert.match(workflow, /node scripts\/bench-chromium\.cjs > "\$RUNNER_TEMP\/p2-chromium\.json"/);
  const artifact = workflow.split('      - name: Retain synthetic benchmark receipt\n')[1].split('      - name: Retain only synthetic review screenshots')[0];
  assert.match(artifact, /actions\/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02/);
  assert.match(artifact, /retention-days: 1\n/);
  assert.match(artifact, /include-hidden-files: false\n/);
  assert.match(artifact, /path: \$\{\{ runner.temp \}\}\/p2-chromium\.json\n/);
  assert.doesNotMatch(artifact, /\*|secrets\.|trace|source/);
});
