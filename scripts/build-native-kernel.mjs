/** Explicit optional offline build. Uses an already installed reviewed Rust toolchain. */
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readdir, lstat, readFile, writeFile, mkdir} from 'node:fs/promises';
import {join, resolve, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {contentSHA256} from '../src/content-identity.mjs';
import {NATIVE_MODEL_REVISION} from '../src/native-kernel.mjs';
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
export async function nativeSourceIdentity(base = root) {
  const files = []; let total = 0;
  async function visit(relative) {
    const info = await lstat(join(base, relative));
    if (info.isSymbolicLink()) throw new Error('Native source symlinks are refused');
    if (info.isDirectory()) {
      for (const name of (await readdir(join(base, relative))).sort()) {
        if (relative === 'native' && ['target', '.gitignore'].includes(name)) continue;
        await visit(`${relative}/${name}`);
      }
    } else {
      if (!info.isFile() || info.size > 1048576 || files.length >= 256) throw new Error('Native source file limits exceeded');
      const bytes = await readFile(join(base, relative)); total += bytes.length;
      if (total > 4194304) throw new Error('Native source tree exceeds 4 MiB');
      files.push({path: relative, byteLength: bytes.length, sha256: sha(bytes)});
    }
  }
  await visit('native');
  await visit('spec/native-kernel-1.md');
  await visit('spec/simulated-interface-1.md');
  files.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  return {encoding: 'microgauge-json-v1', files, sha256: contentSHA256(files)};
}
function command(binary, args) {
  const result = spawnSync(binary, args, {cwd: root, shell: false, encoding: 'utf8', timeout: 180000, maxBuffer: 1048576,
    env: {...process.env, CARGO_NET_OFFLINE: 'true', CARGO_TARGET_DIR: join(root, 'native/target')}});
  if (result.error || result.status !== 0) throw new Error(`Installed ${binary} failed: ${(result.error?.message ?? result.stderr ?? '').slice(0, 1024)}`);
  return {stdout: result.stdout.trim(), stderr: result.stderr.trim()};
}
export async function buildNativeKernel() {
  const sourceBefore = await nativeSourceIdentity();
  const rustc = command('rustc', ['--version', '--verbose']).stdout;
  const cargo = command('cargo', ['--version']).stdout;
  const args = ['build', '--locked', '--offline', '--release', '--manifest-path', 'native/Cargo.toml', '--target-dir', 'native/target'];
  command('cargo', args);
  const nativeSource = await nativeSourceIdentity();
  if (nativeSource.sha256 !== sourceBefore.sha256) throw new Error('Native source changed during the build');
  const binaryPath = `native/target/release/microgauge-native${process.platform === 'win32' ? '.exe' : ''}`;
  const info = await lstat(join(root, binaryPath));
  if (!info.isFile() || info.isSymbolicLink() || info.size > 67108864) throw new Error('Built native binary must be a bounded regular file');
  const binary = await readFile(join(root, binaryPath));
  const body = {schema: 'microgauge-native-build/1', protocol: 'microgauge-native-request/1', modelRevision: NATIVE_MODEL_REVISION,
    binaryPath, binarySha256: sha(binary), binaryBytes: binary.length, nativeSource, tools: {rustc, cargo}, command: ['cargo', ...args],
    toolchainObservation: {pathVersionProbes: ['tools.rustc', 'tools.cargo'], effectiveCompilerFrontend: 'unverified',
      wrapperChain: 'uninspected', cargoConfiguration: 'uninspected', buildFlags: 'uninspected',
      environmentPresence: Object.fromEntries(['RUSTC', 'RUSTC_WRAPPER', 'RUSTC_WORKSPACE_WRAPPER', 'RUSTUP_TOOLCHAIN', 'RUSTFLAGS', 'CARGO_ENCODED_RUSTFLAGS']
        .map(name => [name, Object.hasOwn(process.env, name)]))},
    notice: 'Observed offline local build and content identities; not an authenticated toolchain, hermetic or reproducible-build proof, signature, binary authentication, hardware qualification or OS sandbox.'};
  const manifest = {...body, receiptSha256: contentSHA256(body)};
  await mkdir(join(root, 'native/target'), {recursive: true});
  await writeFile(join(root, 'native/target/native-build-identity.json'), JSON.stringify(manifest, null, 2) + '\n', {flag: 'w'});
  return manifest;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 2) throw new Error('This fixed-path build accepts no arguments');
    const receipt = await buildNativeKernel();
    process.stdout.write(JSON.stringify(receipt, null, 2) + '\n');
  } catch (error) {process.stderr.write(`Optional native build failed: ${String(error.message).slice(0, 1024)}\n`); process.exitCode = 1;}
}
