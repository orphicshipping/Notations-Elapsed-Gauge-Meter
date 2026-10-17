import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {cp, mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {contentSHA256} from '../src/content-identity.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const overrideNames = ['RUSTC', 'RUSTC_WRAPPER', 'RUSTC_WORKSPACE_WRAPPER', 'RUSTUP_TOOLCHAIN', 'RUSTFLAGS', 'CARGO_ENCODED_RUSTFLAGS'];
const buildArgs = ['build', '--locked', '--offline', '--release', '--manifest-path', 'native/Cargo.toml', '--target-dir', 'native/target'];
const tools = {rustc: 'rustc PATH-probe fixture\nhost: fixture-only', cargo: 'cargo PATH-probe fixture'};

// Intercept process launches only inside a fresh Node child: no platform-specific
// executables, real compiler, or override-wrapper paths are invoked.
async function fixtureBuild(t, environment) {
  const base = await mkdtemp(join(tmpdir(), 'microgauge-build-identity-'));
  t.after(() => rm(base, {recursive: true, force: true}));
  for (const path of ['scripts', 'spec', 'native']) await mkdir(join(base, path));
  await cp(join(root, 'src'), join(base, 'src'), {recursive: true});
  await cp(join(root, 'scripts/build-native-kernel.mjs'), join(base, 'scripts/build-native-kernel.mjs'));
  await writeFile(join(base, 'native/Cargo.toml'), '# Test fixture; no compiler is invoked.\n');
  for (const path of ['spec/native-kernel-1.md', 'spec/simulated-interface-1.md']) await cp(join(root, path), join(base, path));
  const bootstrap = join(base, 'fixture-bootstrap.mjs');
  await writeFile(bootstrap, `
    import assert from 'node:assert/strict';
    import childProcess from 'node:child_process';
    import {syncBuiltinESMExports} from 'node:module';
    import {mkdirSync, writeFileSync} from 'node:fs';
    import {join} from 'node:path';
    import {pathToFileURL} from 'node:url';
    const base = ${JSON.stringify(base)};
    const expectedEnvironment = {...process.env, CARGO_NET_OFFLINE: 'true', CARGO_TARGET_DIR: join(base, 'native/target')};
    const expectedCalls = [
      ['rustc', ['--version', '--verbose']],
      ['cargo', ['--version']],
      ['cargo', ${JSON.stringify(buildArgs)}]
    ];
    let calls = 0;
    childProcess.spawnSync = (binary, args, options) => {
      assert.deepEqual([binary, args], expectedCalls[calls]);
      assert.deepEqual(options, {cwd: base, shell: false, encoding: 'utf8',
        timeout: 180000, maxBuffer: 1048576,
        env: expectedEnvironment});
      calls++;
      if (calls === 3) {
        mkdirSync(join(base, 'native/target/release'), {recursive: true});
        writeFileSync(join(base, 'native/target/release/microgauge-native' + (process.platform === 'win32' ? '.exe' : '')), 'test-owned binary fixture');
      }
      return {status: 0, stdout: calls === 1 ? ${JSON.stringify(tools.rustc)} : calls === 2 ? ${JSON.stringify(tools.cargo)} : '', stderr: ''};
    };
    syncBuiltinESMExports();
    process.argv[1] = join(base, 'scripts/build-native-kernel.mjs');
    await import(pathToFileURL(process.argv[1]).href);
    assert.equal(calls, 3, 'Only the existing PATH probes and fixed build are invoked');
  `);
  const result = spawnSync(process.execPath, [bootstrap], {
    cwd: base, shell: false, encoding: 'utf8', timeout: 10000,
    env: {PATH: join(base, 'unused-path-fixture'), ...environment}
  });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
  const receipt = JSON.parse(result.stdout);
  assert.deepEqual(receipt, JSON.parse(await readFile(join(base, 'native/target/native-build-identity.json'), 'utf8')));
  const {receiptSha256, ...body} = receipt;
  assert.equal(receiptSha256, contentSHA256(body), 'The additive observation is covered by the receipt hash');
  assert.deepEqual(receipt.tools, tools, 'Existing tool-version strings remain unchanged');
  assert.deepEqual(receipt.command, ['cargo', ...buildArgs], 'The fixed build command remains unchanged');
  return receipt;
}

function assertUnverifiedToolchain(receipt) {
  assert.deepEqual(receipt.toolchainObservation, {
    pathVersionProbes: ['tools.rustc', 'tools.cargo'],
    effectiveCompilerFrontend: 'unverified',
    wrapperChain: 'uninspected',
    cargoConfiguration: 'uninspected',
    buildFlags: 'uninspected',
    environmentPresence: receipt.toolchainObservation?.environmentPresence
  });
  assert.match(receipt.notice, /authenticated toolchain/);
  assert.match(receipt.notice, /hermetic/);
}

test('build receipt labels PATH probes without asserting an effective compiler, even with no override variables', async t => {
  const receipt = await fixtureBuild(t, {});
  assertUnverifiedToolchain(receipt);
  assert.deepEqual(receipt.toolchainObservation.environmentPresence, Object.fromEntries(overrideNames.map(name => [name, false])));
});

test('compiler and wrapper override fixtures stay unverified and disclose only allowlisted presence, never values', async t => {
  const environment = {
    RUSTC: '/private/nonexistent/compiler-frontend-fixture',
    RUSTC_WRAPPER: '/private/nonexistent/compiler-wrapper-fixture',
    RUSTC_WORKSPACE_WRAPPER: '/private/nonexistent/workspace-wrapper-fixture',
    RUSTUP_TOOLCHAIN: 'private-toolchain-fixture',
    RUSTFLAGS: '--cfg private_build_flag_fixture',
    CARGO_ENCODED_RUSTFLAGS: '--cfg\u001fprivate_encoded_flag_fixture',
    CARGO_HOME: '/private/nonexistent/cargo-configuration-fixture',
    CARGO_TARGET_FIXTURE_LINKER: '/private/nonexistent/linker-fixture',
    PRIVATE_CREDENTIAL_FIXTURE: 'secret-value-fixture-never-record'
  };
  const receipt = await fixtureBuild(t, environment);
  assertUnverifiedToolchain(receipt);
  assert.deepEqual(receipt.toolchainObservation.environmentPresence, Object.fromEntries(overrideNames.map(name => [name, true])));
  const serialized = JSON.stringify(receipt);
  for (const value of Object.values(environment)) assert.equal(serialized.includes(JSON.stringify(value).slice(1, -1)), false);
  for (const name of ['CARGO_HOME', 'CARGO_TARGET_FIXTURE_LINKER', 'PRIVATE_CREDENTIAL_FIXTURE']) assert.equal(serialized.includes(name), false);
});

test('empty override variables are reported as present without treating presence as compiler or configuration proof', async t => {
  const receipt = await fixtureBuild(t, Object.fromEntries(overrideNames.map(name => [name, ''])));
  assertUnverifiedToolchain(receipt);
  assert.deepEqual(receipt.toolchainObservation.environmentPresence, Object.fromEntries(overrideNames.map(name => [name, true])));
});
