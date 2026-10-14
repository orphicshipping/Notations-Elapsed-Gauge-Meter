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

The existing UI gate is reused byte-for-byte. It refuses temperature >=80 °C,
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
orders were present. The initial implementation was submitted on a review branch
and subsequently merged via PR #1 at commit `4698861` on 2026-10-14. CI is a
separate review increment. No deployment is included.

`src/evidence.mjs` is an unchanged copy of the existing measurement UI's
`diagnostics/evidence.mjs` from the offline-evidence deliverable dated 2026-10-14.
SHA-256: `47c4d141eba790010e78114ec5d016d8cdbe3af0198651414b37b94f19dc7993`.
Its regression tests are reused with only the import path adjusted. The scientific
wrapper adds provenance, content identity, strict envelope validation and bounded
CLI ingestion without modifying that UI or its accepted model.

Future work would need an independently reviewed acquisition contract, clock and
unit semantics, and provider qualification evidence before supporting any native
capture or physical energy analysis. Nothing in this increment establishes those.

## Pull-request validation

GitHub Actions runs the existing offline tests for pull requests targeting main on
an Ubuntu 24.04 hosted runner with Node.js 24.19.0, matching the locally tested
version. The job has a five-minute timeout, read-only contents permission and no
persisted checkout credentials. Official checkout/setup-node v5.0.0 actions are
pinned to verified full commit SHAs. No package installation, user secrets,
artifacts, deployment, hardware capture or external experimental workload is used.
Action/runtime setup may download official GitHub/Node.js distribution files.
