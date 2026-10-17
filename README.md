# Notations-Elapsed-Gauge-Meter

## Purpose: affordable optimization research

Notations-Elapsed-Gauge-Meter supports affordable optimization research with
separately acquired, interchangeable inexpensive or used GPUs. The goal is to make research questions,
proposed experiments and comparative evidence explicit and reproducible. Data,
diagnostics and traceable measurements support that work; the system also has a
generative role, producing proposed experiments, synthetic traces and hypotheses
for review. No particular GPU model, purchase, budget or optimization outcome is
assumed. See [the research plan](docs/research-plan.md).

The project name describes the research direction. Current interface ticks are
supplied logical ticks, not physical processing-time measurements. Existing `microgauge-*`
schema/protocol identifiers, file paths and repository source links remain stable
for compatibility; the project rename does not change their meaning or versions.

## Current delivered capabilities

- **Research studies:** a versioned Node-only JSON contract and CLI generate
  seeded, non-executable batch-size proposals and synthetic model traces, validate
  supplied study records, and describe per-record work/time/energy ratios.
  Generated plans contain no observations. Comparisons, rankings and optimization
  claims are explicitly unsupported.
- **Offline evidence and diagnostics:** the Node/CLI and browser
  `microgauge-scientific/1` paths preserve supplied temperature evidence and
  produce validation-gated descriptive summaries. A separate Node API handles
  `/2` uncertainty statements; the shipped browser workbench and CLI do not
  accept `/2`.
- **Synthetic interface research:** a Node harness parses a versioned invented
  command protocol, simulates bounded buffers and a FIFO copy queue, and analyzes
  state hashes, byte counts and supplied logical ticks. Seeded generation,
  malformed-input fuzzing and signature-preserving failure minimization exercise
  that model. An optional Rust implementation supports independent parity checks.
- **Browser workbench:** synthetic Gauge and GPU Setup panels, offline Evidence
  import/export, and a read-only precomputed Interface Model walkthrough make
  those distinct paths inspectable.

These tools support research preparation and reproducible offline analysis.
Synthetic results measure software-model behavior, not an installed GPU or real
driver. Supplied provenance, qualification and any claim of observed origin remain
unverified assertions. Live hardware collection and qualification are unavailable;
no result establishes an optimization gain or statistical significance.

## Research boundaries

Proposed trials and hypotheses are reviewable descriptions, not executable
workloads or permission to operate a device. Public examples use synthetic or
appropriately licensed material; private captures and proprietary binaries stay
private. Public source or a private driver copy can be inspected without loading
it. Binding a documented real interface or capture format requires a separately
reviewed acquisition contract and evidence that distinguishes actual-code defects
from failures in an invented model. The model is not a firmware emulator.

Hardware access stays absent from the default backend. The working NVIDIA driver
stays unchanged. This increment adds no live collector, GPU workload execution,
kernel attachment, elevation, driver loading, firmware flashing, security-setting
changes or hardware fuzzing.

## Hardware context

The earlier device context was an RTX 2080 Super Max-Q, Turing, on Windows 11,
with an HDMI display. That laptop context does not define every future study of
separately acquired cards, and interchangeability in the research plan makes no
claim about that laptop GPU's removability. Each future study must document its
actual card, host, software environment and acquisition method. Desktop RTX 2080
assumptions and Linux driver behavior cannot be transferred to the earlier device;
NVIDIA's open GPU kernel modules target Linux, not its installed Windows driver.

## Related work

- BSOD: https://github.com/0xf4b1/bsod-kernel-fuzzing
- Moneta: https://github.com/yonsei-sslab/moneta
- Red4Sec TuringMachine: https://github.com/Red4Sec/TuringMachine — a general .NET fuzzing framework, not NVIDIA Turing firmware tooling.
  Do not claim public GPU fuzzers are absent or promise protection from bricking on real hardware.

## Offline research-study workflow

The study workflow keeps proposed conditions, supplied observations and synthetic
traces separate. With installed Node.js 22+, from the repository root:

```sh
node src/research-study-cli.mjs generate --seed 7 --count 4 > study.json
node src/research-study-cli.mjs validate study.json
node src/research-study-cli.mjs analyze study.json > study-report.json
node src/research-study-cli.mjs trace study.json --candidate candidate1 > trace.json
node src/offline-research-cli.mjs analyze trace.json > trace-report.json
```

Shell redirection creates the files shown; the CLI itself writes only stdout and
stderr. The generated study contains proposals and an empty observations array.
Its synthetic trace exercises the existing invented interface model, with no
mapping from proposed batch size to a GPU workload or physical elapsed time.

For supported caller-supplied observations, analysis reports work per second,
joules per work unit and average power only when their required inputs, declared
scopes and arithmetic permit it. Missing inputs remain unknown. Timing basis,
energy boundary, replay origin and claimed acquisition cost remain explicit;
cost is retained as context and never used to score a device. Successful schema
validation or analysis does not verify observed provenance or qualify a physical
measurement. The report explicitly refuses cross-record comparisons.

See [the study format, API and interpretation guide](docs/research-plan.md#offline-study-format-and-api)
and [the exact study contract](spec/research-study-1.md).
This new study contract is separate from the temperature-evidence `/1`,
uncertainty `/2`, simulated-interface and native-kernel contracts below.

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

Run `node --test tests/*.test.mjs web/tests/*.test.mjs web/tests/*.test.cjs` or
analyze an existing envelope with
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

Build the self-contained browser demo with `node scripts/build.mjs` (Node.js 22+; no
installation step). Serve the generated `public/` directory with a static HTTP
server and open `/web/` on localhost or HTTPS. The root page links there too.
The browser workbench offers five invented scenarios, exact local-file import and
export, per-frame refusal explanations, full-record summaries, and separate input,
procedure and report identities. Selected files stay in browser memory; there is
no upload service, live collector, local persistence or hardware authorization.

The Node test command above runs backend, browser-adapter and UI regression tests.
Pull-request CI also exercises the built demo in Chromium on loopback. See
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
