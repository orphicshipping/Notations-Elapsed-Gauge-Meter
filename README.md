# Notations-Turing-MicroGauge

Current delivered increment

An offline temperature-evidence backend, synthetic browser workbench, and an
explicitly invented interface-model research harness. The
Node/CLI and browser `microgauge-scientific/1` paths preserve and summarize supplied
evidence. A separate Node API handles `/2` uncertainty statements; the shipped
browser workbench and CLI do not accept `/2`. Results are descriptive and
non-actionable, and provenance and qualification remain unverified assertions.

The new Node-only research harness parses a versioned synthetic command protocol,
simulates bounded buffers and a FIFO copy queue, and analyzes its trace using
state hashes, byte counts and supplied logical ticks. Deterministic generation,
malformed-input fuzzing and signature-preserving failure minimization operate on
that model. These are software-model measurements and forensic reconstruction;
they do not establish behavior of the installed GPU or any real driver interface.
Live hardware collection and qualification are unavailable.

Research boundaries and remaining acquisition work

- Inspect public source or a private driver copy without loading it.
- Bind a documented real interface or capture format to an independently reviewed acquisition contract.
- Distinguish bugs in actual code from failures in our model. A model is not a firmware emulator.
- Keep hardware access absent from the default backend.

Boundaries

The working NVIDIA driver stays unchanged. No live kernel attachment, elevation, driver loading, firmware flashing, security-setting changes or hardware fuzzing. Private captures and proprietary binaries remain private. Public examples should use synthetic or appropriately licensed material.

Hardware 

The subject device is an RTX 2080 Super Max-Q, Turing, on Windows 11. It owns an HDMI display. Do not substitute desktop RTX 2080 assumptions or infer Linux driver behaviour applies. NVIDIA’s open GPU kernel modules target Linux, not the installed Windows driver.

Related work

- BSOD: https://github.com/0xf4b1/bsod-kernel-fuzzing
- Moneta: https://github.com/yonsei-sslab/moneta
- Red4Sec TuringMachine: https://github.com/Red4Sec/TuringMachine — a general .NET fuzzing framework, not NVIDIA Turing firmware tooling.
  Do not claim public GPU fuzzers are absent or promise protection from bricking on real hardware.

Repository status

The repository contains an offline scientific backend, synthetic Gauge, GPU Setup and Evidence workbench, and a default Node synthetic interface research harness with an optional Rust kernel, with local regression tests and pull-request Chromium validation. Live hardware collection and qualification are unavailable.

## Offline scientific backend

A dependency-free Node.js backend now provides bounded evidence ingestion,
explicit synthetic/reference/replay/observed provenance, immutable source records,
and validation-gated descriptive temperature analysis. It has no hardware or network
access and cannot authorize actions. See [the contract and limitations](docs/SCIENTIFIC-BACKEND.md).

The separate `/2` API explicitly refuses arithmetic that cannot produce finite
expanded uncertainty or interval endpoints, before report hashing. Its supported
`analyzeV2Result` wrapper returns a versioned tooling refusal with no partial report
for those inputs; successful report bytes are unchanged. See
[the boundary contract](docs/offline-boundary-refusals.md). Tests and historical CI
establish only their recorded scope and revision, not measurement qualification.

Run `npm test` or analyze an existing envelope with
`node src/cli.mjs /path/to/scientific-envelope.json` (Node.js 22+).

## Offline interface research workflow

The [synthetic protocol and model](spec/simulated-interface-1.md) define every
operation and bound. No NVIDIA binary format, register map, native clock or driver
implementation is inferred. The [workflow guide](docs/offline-research-workflow.md)
documents generation, replay, bounded parser fuzzing, outcome classification and
signature-preserving minimization. For example, in a scratch directory:

```sh
node /path/to/repo/src/offline-research-cli.mjs generate --seed 7 --steps 24 --scenario valid > trace.json
node /path/to/repo/src/offline-research-cli.mjs analyze trace.json > analysis.json
node /path/to/repo/src/offline-research-cli.mjs fuzz --seed 7 --cases 20 --steps 24 > fuzz.json
node /path/to/repo/src/offline-research-cli.mjs generate --seed 7 --steps 24 --scenario refusal > refusal.json
node /path/to/repo/src/offline-research-cli.mjs minimize refusal.json --target refusal:JOB_UNKNOWN > minimized.json
```

Shell redirection above explicitly creates the output files; the CLI itself writes
only stdout/stderr. The deliberate `JOB_UNKNOWN` refusal is a minimizer exercise,
not a discovered implementation defect. Fuzz reports distinguish expected parser
rejections and model refusals from invariant failures or unexpected exceptions.
Zero unexpected failures is a bounded test result, not a general crash-freedom or
real-driver coverage claim. Input, model, state and report hashes support replay
and comparison but do not authenticate hardware provenance.

## Optional offline Rust kernel

An optional, dependency-free Rust sidecar independently implements the same
invented model, seeded generation, fuzz recipes and deletion minimizer. It accepts
one bounded, versioned stdin request and returns data on stdout. The Node adapter
validates the response as untrusted data and compares complete results with the
Node reference before producing a non-actionable verification record. Exact
request, response, binary, source and model identities remain Node-owned.

The ordinary Node tests and static build require no native toolchain or binary.
To exercise the optional path with an already installed Rust 1.85.0 toolchain:

```sh
cargo test --locked --offline --manifest-path native/Cargo.toml
node scripts/build-native-kernel.mjs
node tests/native-kernel-parity.mjs
node src/native-research-cli.mjs --help
```

The native CLI requires an explicit reviewed binary path and SHA-256; it never
downloads, installs or builds implicitly. See [the wire contract](spec/native-kernel-1.md)
and [native workflow](docs/native-kernel-workflow.md) for resource limits, failure
classes, exact provenance and reproduction. Content hashes are not signatures or
proof that an executable is trustworthy. The subprocess boundary is not an OS
sandbox; use only a trusted build of the reviewed source. This is a synthetic
software kernel, not a native GPU decoder, driver or hardware test.

## Presentable offline demo

Build the self-contained browser demo with `npm run build` (Node.js 22+; no
installation step). Serve the generated `public/` directory with a static HTTP
server and open `/web/` on localhost or HTTPS. The root page links there too.
The browser workbench offers five invented scenarios, exact local-file import and
export, per-frame refusal explanations, full-record summaries, and separate input,
procedure and report identities. Selected files stay in browser memory; there is
no upload service, live collector, local persistence or hardware authorization.

`npm test` runs backend, browser-adapter and UI regression tests. Pull-request CI
also exercises the built demo in Chromium on loopback. See
[the browser integration and regression contract](docs/SCIENTIFIC-BACKEND.md#browser-integration-and-regression-contract)
for precise scope and limitations. Original synthetic charts remain explicitly
separate from imported evidence and do not imply physical energy measurements.

The workbench footer also links to a read-only **Interface Model** scenario at
`/web/interface-model.html`. It verifies bundled content identities, then displays
an invented trace, accepted/refused transitions and precomputed states. It never
calls the native kernel or performs live simulation or acquisition in the browser.

Vercel configuration builds `public/` without installing application dependencies.
A feature-branch push may cause a preview through an existing repository connection;
this repository does not change deployment protection, custom domains or production
promotion settings. A hosting READY state is not a scientific validation result.

## Source and validation records

The built footer exposes the project source revision and packaged project/font/Three.js licences independently of unavailable storefront navigation. Local modified builds identify their base revision and disclose local modifications. If no readable Git revision and worktree status are available, the footer says so. A revision link is not a release tag and does not fulfil the EXT §5 tagged-release source-link gate; that gate remains open until an authorized release tag exists.

[CI run 38701038900](https://github.com/notationsystems/Notations-MicroGauge-Demo/actions/runs/38701038900) passed offline and Chromium checks for `ff461bfff0236807a2436e7049e3338a0fccd7d0`, whose tree matches merged `7d85772a9f7013cea286807145d9cc111f983c2c`. This is historical evidence, not a test result for subsequent edits. CI retains twelve allowlisted synthetic PNG screenshots for one day; no private inputs or browser traces are uploaded.

Historical documentation gap: the original uncertainty-core comment cited
`PRIORITY1.md`, which is absent from this repository. The comment now states the
implemented covariance limitation directly. No verified equivalent, replacement
numerical policy or historical approval is inferred.
