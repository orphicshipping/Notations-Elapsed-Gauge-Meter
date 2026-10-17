# Offline scientific backend, increment 1

This layer imports, preserves and describes measurement evidence. It cannot collect
hardware data, qualify a provider, run workloads, change firmware or settings, shut
down a computer, or authorize any physical action. Accepted model closeout is not
reopened. No new measured dataset or physical energy conclusion is supplied.

## Run

Node.js 22 or newer; no third-party dependencies, installation or network needed.

- `npm test`
- `node src/cli.mjs /path/to/scientific-envelope.json`

The CLI reads one regular UTF-8 JSON file (at most 1 MiB), writes a JSON report to
stdout and does not create files. Exit 1 means malformed/unsupported input or I/O
failure. Exit 0 means analysis ran, **not** that all frames passed: inspect report
`status` and `frames`. Even `offline-checks-only` is never actionable.

Programmatic entry points in `src/scientific.mjs`:

- `ingest(rawText)` returns an immutable parsed record with the exact source text
  and SHA-256 of its UTF-8 representation, preserving whitespace and source order.
- `analyze(rawText)` revalidates input and returns an immutable descriptive report.

These entry points, the CLI and the shipped browser workbench accept
`microgauge-scientific/1`. A separate Node API in `src/scientific-v2.mjs` provides
`ingestV2`, `analyzeV2`, `analyzeV2Result` and `migrate` for `/2` uncertainty statements; it is not wired
into the shipped browser workbench or CLI. Its report embeds a decision rule and
input/report hashes, without the separate procedure digest used by `/1`.
Uncertainty statements are unverified and evaluated independently; covariance is
not propagated. Extreme finite `/2` inputs that overflow expanded uncertainty or
interval endpoints now produce a named `ScientificArithmeticRefusal` before report
hashing. `analyzeV2Result` catches that arithmetic refusal and returns a versioned,
non-actionable tooling result with no partial report; successful results embed the
unchanged `/2` report. Malformed input and unexpected implementation exceptions
retain their existing exception behavior. The original `analyzeV2` still throws
the named arithmetic refusal for compatibility with its throwing API. See
[the exact boundary and regression contract](offline-boundary-refusals.md).
This adds no uncertainty, tolerance, coverage-factor or scientific reason policy.

The separate [offline interface research workflow](offline-research-workflow.md)
uses a newly invented synthetic protocol. Its buffer/queue traces and logical-tick
measurements are not scientific `/1` or `/2` evidence, native captures or physical
measurement qualification. The binding descriptor validator remains declaration
tooling; it performs no native decoding, unit conversion, clock comparison or
scientific evaluation.

CLI invalid UTF-8 and a leading UTF-8 BOM are rejected rather than silently normalized.
The immutable ingested record retains signed zero; ordinary JSON report serialization
may render -0 as 0, so the exact raw source remains the forensic record. Hashing identifies
content; it does not authenticate a source or prove that a device produced it.

## Input envelope

The outer document has exactly three fields:

```json
{
  "schema": "microgauge-scientific/1",
  "provenance": {
    "kind": "synthetic",
    "sourceId": "explicit-source-identifier",
    "sourceRevision": "explicit-revision-or-unknown",
    "description": "Explicit origin and limitations"
  },
  "evidence": {"schema": "microgauge-evidence/1", "...": "existing UI export"}
}
```

The evidence placeholder above is explanatory, not a valid fixture. Use an actual
UI evidence export unchanged as the `evidence` value. No sample export is presented
as measured data. Tests use only explicitly synthetic deterministic fixtures.

`provenance.kind` is one of `synthetic`, `reference`, `replay`, `observed`.
`replay` additionally requires `originKind`: `synthetic`, `reference`, `observed`,
or `unknown`. Other kinds forbid that field. All classifications are unverified
assertions. `reference` describes supplied reference material, not a measured
baseline. `observed` claims original observations; it does not establish independent
verification. Replay retains its origin and cannot upgrade synthetic data into
observations. Existing UI `mode: demo` requires synthetic kind. UI `mode: replay`
only indicates an offline import path; it does not establish the scientific kind.
A party can mislabel data, so the backend never trusts kind as qualification.

`sourceId`, `sourceRevision` and `description` are required nonempty strings,
maximum 1024 characters each. Unknown revision must be explicit. Unsupported keys,
duplicate decoded JSON members (including escaped equivalents), nonfinite numbers,
malformed dates, wrong units and excessive nesting are rejected. The nested UI
schema has its own limits: 2000 frames, 32 readings per frame, 32 provider evidence
IDs; the outer 1 MiB size limit may bind first. Arbitrary counters and power/energy
units are not supported in this increment and cannot be coerced into temperatures.

## Scientific interpretation

Every original frame, bracket, resource identity, reading, unchanged value,
duplicate and recorded gap remains in the ingested record. The report identifies
samples by frame and reading array indices, so duplicate IDs are not conflated.
No sorting, deduplication, interpolation, resampling or invented timestamps occur.

The existing UI gate retains its original decision behavior; its numeric limits
and required metric list now come from the versioned procedure. It refuses temperature >=80 °C,
negative readings, nonvalid/sentinel/failed/unknown readings, unqualified readings,
unknown/failed providers, missing provider evidence, missing required CPU/GPU
channels, gaps, unknown sensor age/evidence, future or stale sensor timestamps.
Every additional Celsius channel is checked too. A sensor age of exactly 2000 ms
passes that offline assertion check; greater than 2000 ms fails. A reading exactly
80 °C fails. Poll brackets and changing values do not prove freshness. All imported
qualification, evidence IDs and freshness remain assertions, not validated facts.

Reports show refusal reasons and original reading details for each frame. Global
status is refused if any frame is refused. Sample count, min, max and arithmetic
mean are grouped strictly by metric, resource ID and unit. Only whole frames that
pass all offline checks contribute to these statistics. Excluded sample locations
remain visible. These are descriptive statistics of a selected subset, not an
unbiased estimate, complete coverage claim, independent sample count or time average.
Duplicate readings retain their weight. Recorded gaps are explicit; undocumented
gaps cannot be inferred without a declared collection schedule.

No physical energy integration, counter differencing, wall/current inference,
causal attribution or device-health verdict is performed. Qualified wall-power and
current collectors are not established. Ambiguous synthetic counter timestamps
cannot support a physical energy conclusion.

## Scope and provenance of this increment

Repository inspected and cloned from `notationsystems/Notations-MicroGauge-Demo`,
default branch `main`, commit `01898b0` (2026-10-14). Initial tree contained only
README, LICENSE and .gitignore; no existing code architecture, AGENTS.md or work
orders were present. The initial implementation was merged via PR #1 at
`4698861`; baseline CI was merged via PR #2 at `f58accd` on 2026-10-14.
Procedure identity and browser integration are separate review increments.

`src/evidence.mjs` began as a copy of the existing measurement UI's
`diagnostics/evidence.mjs` from the offline-evidence deliverable dated 2026-10-14.
Original source SHA-256: `47c4d141eba790010e78114ec5d016d8cdbe3af0198651414b37b94f19dc7993`.
The backend now references shared procedure constants rather than duplicating
the existing limits; regression tests preserve the original boundary behavior.
Its regression tests are reused with only the import path adjusted. The scientific
wrapper adds provenance, content identity, strict envelope validation and bounded
CLI ingestion without modifying that UI or its accepted model.

Future work would need an independently reviewed acquisition contract, clock and
unit semantics, and provider qualification evidence before supporting any native
capture or physical energy analysis. Nothing in this increment establishes those.

## Pull-request validation

The dependency-free Node job runs offline tests for pull requests targeting main on
an Ubuntu 24.04 hosted runner with Node.js 24.19.0, matching the locally tested
version. The job has a five-minute timeout, read-only contents permission and no
persisted checkout credentials. Official checkout/setup-node v5.0.0 actions are
pinned to verified full commit SHAs. In that Node job no package installation, user secrets,
artifacts, deployment, hardware capture or external experimental workload is used.
Action/runtime setup may download official GitHub/Node.js distribution files.

## Versioned procedure and content identities

Every analysis report now includes a `procedure` definition and its `sha256`, plus
a `reportSha256`. These are separate from the existing exact-input `inputSha256`:

- Input SHA-256 binds the original UTF-8 envelope text, including whitespace.
- Procedure SHA-256 binds the explicit versioned decision and arithmetic recipe.
- Report SHA-256 binds the complete returned report except `reportSha256` itself.

The independently authored procedure `microgauge.temperature-summary.v1` declares
existing thermal and supplied-sensor-metadata limits, whole-frame exclusion,
metric/resource/unit grouping, retained ordering, duplicate weighting and binary64
incremental-mean arithmetic. This closes a reproducibility gap: a report schema and
input identity alone do not identify which method produced the summary. Semantic
changes must introduce a new procedure version; historical definitions must not be
silently relabeled. A pinned digest and boundary tests guard this initial version.

The 2000 ms limit concerns supplied timestamps and evidence IDs only. It does not
verify actual sensor freshness. Unknown age remains unknown; polling and value
changes do not qualify it. Temperature >=80 °C still refuses the frame.

`microgauge-json-v1` deterministically encodes finite plain JSON data: object keys
are sorted using JavaScript UTF-16 order, arrays remain ordered, and JSON.stringify
provides string/number rendering with no Unicode normalization. Signed zero becomes
zero in content hashes, as in ordinary JSON output; the exact source text and input
hash retain the original distinction. This is a named local encoding, not a claim
of compatibility with a cross-language canonicalization standard.

Content hashes can reveal inconsistent changes but are unkeyed and anyone can
recompute them. They do not authenticate an origin, establish that execution
occurred, verify numerical correctness or physical validity, or authorize actions.
Repeated analysis of identical input produces identical content identities; these
are not invocation IDs. No stored-report loading, execution receipts or fresh
verification API is added. All existing refusal and non-actionable flags remain.

This increment applies general reproducibility and separation-of-authority
principles using original MicroGauge code and tests. It imports no external
implementation, schema, dependency or private source material.

## Browser integration and regression contract

The Node adapter and browser adapter use one pure validation/analysis core.
`src/browser.mjs` exports asynchronous `ingestText` and `analyzeText`; their results
must match the synchronous Node `ingest` and `analyze` exactly. WebCrypto computes
SHA-256 locally on HTTPS or localhost. If unavailable, analysis refuses clearly;
there is no network fallback or simulated digest. Browser file import uses fatal
UTF-8 decoding. A BOM is retained and refused by the JSON parser, never removed
silently. Original file text is retained for exact export.

Five explicitly invented scenarios demonstrate passing supplied assertions,
thermal equality refusal, unknown sensor age, failed providers, and a mixed record
with unchanged samples and a recorded gap. They are test/demo fixtures, not
measurements or qualified reference datasets. A baseline digest manifest retains
five pre-refactor reports; adapter regression tests include deterministic mutations
and verify exact input, procedure and report identity agreement.

`npm run build` requires no dependency installation or network access. It copies
only explicitly allowlisted runtime modules, styles, fonts, vendored visualization
code and required licenses to generated `public/`. It does not copy tests, CLI code,
notes, private records, environment files or arbitrary input JSON. Symlinked sources
and unrecognized output directories refuse the build. A source-validation failure
preserves the last successful generated output. The root page links/redirects to
`/web/`, with browser modules under `/src/`.

The UI only inspects locally selected files; it contains no upload endpoint,
analytics, persistence or collection service. Navigating recorded frames does not
recompute measurements, and display playback cadence is not a sampling clock.
Report statistics remain full-record summaries, with excluded frames identified.

Pull-request CI separately runs Node tests/static build and a ten-minute-bounded
Chromium job using pinned official Playwright 1.58.2 tooling. Both browser smokes
select the runner's installed Chrome with headless mode and Chromium sandboxing
enabled, and record its actual version and channel; Chrome's version is not pinned.
Browser tooling is installed only in the ephemeral runner, not in the product.
The browser tests serve generated files on loopback and reject external page
requests. CI retains only the explicitly allowlisted synthetic PNG screenshots
and synthetic benchmark JSON receipt for one day, excluding hidden files. No
private inputs, secrets, hardware or deployment commands are used.
Browser results must be reported separately from Node-hosted WebCrypto/unit tests.
A successful static build or hosting READY state alone does not prove browser
behavior or scientific qualification.
