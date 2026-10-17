# Optional native research workflow

The dependency-free Node model and CLI remain the default. `npm test` and
`npm run build` need no Rust compiler or native binary. The optional Rust sidecar
implements the same invented software buffer/queue model. It has no GPU, driver,
MMIO, firmware, station, credential, network, temperature, or physical-timing
meaning. It does not extend scientific evidence /1 or /2, change their gates,
or enter the browser/static build.

## Review and build explicitly

Review `native/`, `spec/native-kernel-1.md`, and the Node boundary before executing
any binary. The optional build requires an already installed Rust toolchain;
Rust 1.85.0 is the tested CI toolchain. The commands below never install a compiler,
fetch crates, run a shell supplied by input, or download a binary:

```sh
cargo test --locked --offline --manifest-path native/Cargo.toml
node scripts/build-native-kernel.mjs
node tests/native-kernel-parity.mjs
```

The build script runs the installed `rustc --version --verbose`, `cargo --version`,
and `cargo build --locked --offline --release --manifest-path native/Cargo.toml
--target-dir native/target` with `CARGO_NET_OFFLINE=true`. The crate has no external
crate dependencies. Generated output is under the ignored `native/target/` path;
it is never part of the static build or a source commit.

The build creates `native/target/native-build-identity.json`. It records the exact
binary byte hash/size, sorted source-file byte hashes and their canonical tree
hash, protocol/model identity, PATH tool-version probes, command, and a hash of the receipt.
Native source identity covers `native/` excluding only generated `target/` and
`.gitignore`, plus the native and model specifications. Source-file symlinks are
refused. The receipt asserts an observed local build and content identity; it is
not an authenticated toolchain, hermetic/reproducible compilation proof, signature,
or proof that a binary implements that source.

The existing `tools.rustc` and `tools.cargo` strings are only the output of the
PATH-resolved version probes. The additive `toolchainObservation.pathVersionProbes`
field labels those receipt fields explicitly. Cargo may select a different
compiler/frontend through inherited environment or Cargo configuration, and a
wrapper may select another compiler. The effective compiler/frontend is
`unverified`; the wrapper chain, Cargo configuration and build flags are
`uninspected`. This remains true when no listed environment variable is present.
The source identity does not cover configuration or toolchain-selection files
outside its listed files, nor establish effective target/profile/linker overrides
or the compiler chain.

`toolchainObservation.environmentPresence` contains only booleans for `RUSTC`,
`RUSTC_WRAPPER`, `RUSTC_WORKSPACE_WRAPPER`, `RUSTUP_TOOLCHAIN`, `RUSTFLAGS` and
`CARGO_ENCODED_RUSTFLAGS`. Present-but-empty variables count as present. This
bounded list is not a complete inventory or proof that an override was effective;
environment values, private paths and credentials are not copied into this
metadata. No additional executable or override-wrapper probe is added for
metadata, and the build script does not change Cargo's compiler selection,
neutralize inherited configuration or sanitize build flags. Review those inputs
separately before building.

The separate compiled-native gate requires the receipt and binary, verifies the
current source identity and binary identity, and runs actual differential and
negative cases. Missing native prerequisites fail that command; they are never
reported as a skipped native pass. Development can instead explicitly select an
already reviewed binary:

```sh
node tests/native-kernel-parity.mjs --binary /absolute/path/to/microgauge-native --binary-sha256 REVIEWED_SHA256
```

That override verifies binary bytes and semantic parity; it does not assert a
source/build association. The normal manifest-backed gate verifies both the
observed build identity and current source identity.

## Run the complete CLI workflow

Use the absolute binary path and exact `binarySha256` from the reviewed build
receipt. All four operations require both arguments. Shell variables below are
ordinary user-entered examples, not a dynamic shell feature of the adapter:

```sh
BINARY=/absolute/path/to/repository/native/target/release/microgauge-native
SHA=THE_REVIEWED_64_HEX_BINARY_SHA256
node src/native-research-cli.mjs generate --binary "$BINARY" --binary-sha256 "$SHA" --seed 42 --steps 30 --scenario refusal > generation.json
node -e 'const fs=require("node:fs");fs.writeFileSync("trace.json",JSON.parse(fs.readFileSync("generation.json","utf8")).result)'
node src/native-research-cli.mjs analyze trace.json --binary "$BINARY" --binary-sha256 "$SHA" > analysis.json
node src/native-research-cli.mjs fuzz --binary "$BINARY" --binary-sha256 "$SHA" --seed 42 --cases 20 --steps 24 > fuzz.json
node src/native-research-cli.mjs minimize trace.json --binary "$BINARY" --binary-sha256 "$SHA" --target refusal:JOB_UNKNOWN --max-oracle-calls 100 > minimized.json
node -e 'const fs=require("node:fs");fs.writeFileSync("witness.json",JSON.parse(fs.readFileSync("minimized.json","utf8")).result.minimized.rawText)'
node src/native-research-cli.mjs analyze witness.json --binary "$BINARY" --binary-sha256 "$SHA" > replay.json
```

The CLI only reads explicit bounded regular trace/binary files and writes its
verification record to stdout. Shell redirection and the example Node extraction
commands create the requested files; the CLI itself creates none. Trace inputs
must be valid UTF-8 without silently dropping a BOM. A BOM remains part of the
trace and is rejected by the existing model parser. Symlinked input files are
refused. Options such as `--plugin`, `--eval`, and caller executable arguments do
not exist. The library accepts an explicit binary path/hash and fixed process
options only, never an injected executor or loaded module.

For JavaScript use, import `runNativeKernel` from `src/native-kernel.mjs`:

```js
const report = await runNativeKernel('generate', {steps: 24, scenario: 'valid'}, {
  binaryPath: '/absolute/reviewed/microgauge-native',
  binarySha256: 'the-reviewed-64-lowercase-hex-sha256',
  seed: 42,
  timeoutMs: 30000
});
```

`analyze` input is `{rawText}`; `fuzz` is `{cases,steps}`; `minimize` is
`{rawText,target,maxOracleCalls}`. Every listed input member is mandatory, and
extra members are refused. CLI defaults fill these fields before dispatch.
Seeds are exact uint32 integers, including 0 and 4294967295; negative zero and
fractional values are refused. The same fixed LCG and byte-serialization rules
as `offline-fuzz.mjs` apply. Analyze/minimize echo the seed but do not use it.
Cases × steps is at most 4096. The minimizer preserves its explicitly named
signature and does not claim global minimality or an actual implementation bug.

## What Node verifies

`src/native-kernel.mjs` constructs the versioned request and validates all options
before launch. The model hash is pinned to
`9a1756392b8bb821da774b02c91e9dfc1bdb68b0f22be7b975174363b25bb7e5`.
A changed Node model refuses execution until the protocol/version decision is
reviewed. Actual lone UTF-16 surrogate characters in an outer request string are
outside this native UTF-8 transport domain and are refused before launch. The
ordinary Node route remains available. Literal ASCII trace text containing JSON
escapes such as `"\ud800"` is supported: the native inner parser preserves decoded
UTF-16 key identity and the same parser/protocol outcome as Node, including during
malformed-text minimization.

The adapter uses `spawn` with `shell:false`, no child arguments, an empty child
environment, bounded stdin/stdout/stderr and an explicit 1–120000 ms process
timeout (default 30000). It hashes the selected regular binary before and after
execution and detects observed replacement. The response is separately scanned
for decoded duplicate keys and depth above 16 before JSON parsing. The native
response cap is 64 MiB; scientific JSON parser limits remain unchanged. All
returned numbers must be finite safe integers, with negative zero refused.

Exact response keys, JSON types, protocol/model/limit identity, operation and
seed are checked. Node independently:

- Replays every trace through its established model and compares all event
  semantics, measurements and final state
- Hashes each native full after-state and compares it with the corresponding
  independently calculated Node state hash
- Recreates generated bytes, fuzz seeds/recipes and every raw case witness
- Re-runs deterministic minimization, compares witnesses, oracle-attempt results,
  budgets/stopping reason, and rechecks target preservation on original/minimized
  traces

The returned `microgauge-native-verification/1` record contains the ordinary
Node-owned result plus non-actionable synthetic scope flags and exact
request/response/binary byte identities. It also records exact Node reference
source hashes (adapter, model, harness and hashing/parser dependencies), request
configuration, exit code, bounded stderr identity and timeout. The separate build
receipt identifies the native source and PATH version probes when that observed
build is used, with the toolchain limitations above.
Response bytes are hashed before parsing; the canonical source/model hashes use
`microgauge-json-v1`. These are content identities, not origin authentication.

An executable still runs with the caller's OS privileges. These controls are not
an OS sandbox, process-tree containment or proof of harmless execution. A timeout
kills the direct child and releases its streams without waiting for descendants
that may have inherited pipes. It does not claim to stop an arbitrary malicious
process tree. Before/after binary hashes are not atomic execution attestation and
cannot rule out a transient replacement by a concurrent privileged attacker.
Only explicitly reviewed/pinned binaries should be selected.

## Outcomes and tests

- `input-refusal`: invalid caller configuration, unsupported transport string,
  unavailable/nonregular file, missing/mismatching binary pin; no native result
- `accepted`, `expected-model-refusal`, `expected-parser-rejection`: verified
  model/trace outcomes; parser/model refusals are not bugs
- `native-input-rejection`: native returned a valid structured input rejection
  despite the Node-prepared request
- `native-model-fault`: explicit bounded native internal fault
- `malformed-native-output`: invalid JSON, duplicate/deep members, unsafe numbers,
  shape/type/identity failure
- `native-mismatch`: valid-looking semantic values differ from independent replay
- `native-timeout`, `native-output-limit`, `native-unexpected-failure`: process
  boundary failures, never synthetic model refusals
- Other unexpected Node exceptions remain `unexpected-code-failure` in the CLI

CLI success is exit 0; local input refusal is exit 1; native boundary or unexpected
code failure is exit 2. An ordinary model refusal still exits 0 with the explicit
classification. No output is promoted into hardware qualification, physical
measurements, safety approval or driver-defect findings.

`tests/native-build-identity.test.mjs` uses test-local process interception and isolated
environment fixtures to check receipt scope, unchanged build arguments/environment,
and omission of override values. It invokes no real compiler or override wrapper.
`tests/native-kernel.test.mjs` always runs under `npm test` with Node-only fake
outputs/process fixtures. It covers hostile output, exact identity/semantics,
resource/timeout/descendant handling and CLI refusal. It is not evidence that Rust
executed. `tests/native-kernel-parity.mjs` is the separate actual-binary gate:
golden generation, boundary and deterministic randomized seeds, maximum fuzz work,
parser/model refusal parity, malformed-text and command minimization, surrogate
edge cases, native protocol/resource rejection and full CLI witness replay.
The fixed cases and zero mismatches are bounded evidence, not exhaustive coverage
or a proof of either model's correctness.
