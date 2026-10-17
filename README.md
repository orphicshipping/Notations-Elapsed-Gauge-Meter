# Notations-Turing-MicroGauge

Current delivered increment

An offline temperature-evidence backend and synthetic browser workbench. The
Node/CLI and browser `microgauge-scientific/1` paths preserve and summarize supplied
evidence. A separate Node API handles `/2` uncertainty statements; the shipped
browser workbench and CLI do not accept `/2`. Results are descriptive and
non-actionable, and provenance and qualification remain unverified assertions.

GPU interface measurement, driver forensics and simulation-first driver fuzzing
are broader research aims, not capabilities delivered by this increment. Live
hardware collection and qualification are unavailable.

Broader research aims (not implemented here)

- Inspect public source or a private driver copy without loading it.
- Build an offline harness around one explicitly identified parser, interface model or state machine.
- Use synthetic inputs, deterministic seeds/replay, malformed-input tests, failure minimization and clear reports.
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

The repository contains an offline scientific backend, synthetic Gauge, GPU Setup and Evidence workbench, with local regression tests and pull-request Chromium validation. Live hardware collection and qualification are unavailable.

## Offline scientific backend

A dependency-free Node.js backend now provides bounded evidence ingestion,
explicit synthetic/reference/replay/observed provenance, immutable source records,
and validation-gated descriptive temperature analysis. It has no hardware or network
access and cannot authorize actions. See [the contract and limitations](docs/SCIENTIFIC-BACKEND.md).

Bounded parsing and refusal checks do not guarantee completion for every accepted
numeric input. The separate `/2` API has a known interval-overflow defect that can
prevent report generation for extreme finite inputs. Tests and historical CI
establish only their recorded scope and revision, not measurement qualification.

Run `npm test` or analyze an existing envelope with
`node src/cli.mjs /path/to/scientific-envelope.json` (Node.js 22+).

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

Vercel configuration builds `public/` without installing application dependencies.
A feature-branch push may cause a preview through an existing repository connection;
this repository does not change deployment protection, custom domains or production
promotion settings. A hosting READY state is not a scientific validation result.

## Source and validation records

The built footer exposes the project source revision and packaged project/font/Three.js licences independently of unavailable storefront navigation. Local modified builds identify their base revision and disclose local modifications. If no readable Git revision and worktree status are available, the footer says so. A revision link is not a release tag and does not fulfil the EXT §5 tagged-release source-link gate; that gate remains open until an authorized release tag exists.

[CI run 38701038900](https://github.com/notationsystems/Notations-MicroGauge-Demo/actions/runs/38701038900) passed offline and Chromium checks for `ff461bfff0236807a2436e7049e3338a0fccd7d0`, whose tree matches merged `7d85772a9f7013cea286807145d9cc111f983c2c`. This is historical evidence, not a test result for subsequent edits. CI retains ten allowlisted synthetic PNG screenshots for one day; no private inputs or browser traces are uploaded.

Historical documentation gap: the original uncertainty-core comment cited
`PRIORITY1.md`, which is absent from this repository. The comment now states the
implemented covariance limitation directly. No verified equivalent, replacement
numerical policy or historical approval is inferred.
