# Notations-Elapsed-Gauge-Meter research plan

Notations-Elapsed-Gauge-Meter supports affordable optimization research using
separately acquired, interchangeable inexpensive or used GPUs. A useful study
makes its question, comparison, evidence and limitations easy to inspect and
repeat. Affordability is a research constraint to document, not an assumed price,
budget, purchase recommendation or promised performance gain.

The project name describes a research direction; the interface model uses supplied
logical ticks with no conversion to physical processing-time measurements. Legacy
`microgauge-*` schema/protocol identifiers, file paths and source URLs remain
unchanged for compatibility. Their presence does not rename or extend a contract.

## Two complementary research roles

**Data and diagnostics.** Preserve supplied records, describe their provenance,
validate supported formats, expose missing or refused evidence, and reproduce
descriptive results. Traceable measurements need more than a label: the actual
device, source, units, collection procedure and limitations must be recorded and
independently assessed where needed. A content hash identifies data; it does not
verify that a GPU produced it or qualify a measurement method.

**Generative exploration.** Propose experiments and hypotheses, generate clearly
synthetic traces and fixtures, and exercise analysis methods before considering a
real study. A proposed trial is a description for review, not an executable GPU
workload. A generated pattern is a way to test a method, not evidence of a real
effect. Both roles can inform the next research question without silently turning
synthetic output into observed data.

## What is available now

- The Node-only research-study format, API and CLI generate bounded, seeded
  batch-size proposals, validate supplied records, and report descriptive
  per-record ratios. Generated studies contain no observations. Synthetic traces
  reuse the existing interface generator; no proposed workload is executed.
- The [offline interface harness](offline-research-workflow.md) supplies an
  invented buffer/queue model, deterministic trace generation, bounded malformed
  input fuzzing, outcome classification and signature-preserving minimization.
  Its counts and logical ticks describe that software model. The optional
  [Rust kernel](native-kernel-workflow.md) supports parity checks against the Node
  reference; neither implementation runs GPU experiments.
- The [temperature-evidence backend](SCIENTIFIC-BACKEND.md) preserves and describes
  supplied `microgauge-scientific/1` records through the Node API, CLI and browser
  Evidence panel. Its offline gates do not certify hardware safety or provenance.
- The separate Node-only `/2` uncertainty API has its own
  [arithmetic refusal boundary](offline-boundary-refusals.md). It is not accepted
  by the shipped Evidence UI or temperature-evidence CLI.
- The synthetic Gauge and GPU Setup panels and precomputed Interface Model page
  provide inspectable demonstrations. Setup metadata does not calibrate the
  generator or establish hardware identity.

## Offline study format and API

The [research-study /1 contract](../spec/research-study-1.md) defines the exact
`microgauge-research-study/1` format. Each study declares a study ID, generation
metadata (or null), 1–16 candidate proposals and 0–64 supplied observations. Input is bounded to 65,536 UTF-8 bytes and code units. Unknown keys,
duplicate decoded JSON keys, invalid units, nonfinite numbers, negative zero and
broken record references are rejected. Required unknown values are explicit nulls;
omitting a required field is not the same as supplying null.

Each candidate proposes baseline and alternative batch sizes, a hypothesis and
planned repetitions. It may identify a resource and workload or leave those
unassigned, and may include a descriptor for a separate synthetic trace. The
fixed generator recipe uses seed and count, defaults to 1 and 4, and assigns no
GPU model, price, budget or physical observations. Its illustrative batch sizes
and three planned repetitions are neither recommended device limits nor a claim
of statistical adequacy. Repeated candidate pairs are allowed. It uses no external
AI service and does not infer a new hypothesis from supplied measurements.

Each supplied observation names a candidate and baseline/candidate arm, resource,
workload and configuration, with explicit provenance. Supported measurements are
work (`item`, `byte` or `operation`), duration (`s`, with elapsed/device/unknown
basis) and already-integrated energy (`J`, with gpu-board/system-wall/unknown
boundary). Each measurement can be null. Scope IDs assert that inputs describe
the same completed-work interval within one record; checking their equality does
not verify physical alignment. Acquisition cost may be supplied with currency,
scope and basis as inert context. No exchange rates, cost normalization or
purchasing decisions are part of this contract.

The pure module `src/research-study.mjs` exports:

- `generateResearchStudy({seed, count})`: compact JSON text containing only
  proposals, with identical bytes for the same supported inputs and version.
- `parseResearchStudy(rawText)`: validates and returns an immutable study.
- `validateResearchStudy(rawText)`: returns schema-only validation and input and
  contract content identities, without analyzing observations or simulating a
  trace.
- `analyzeResearchStudy(rawText)`: validates first and returns an immutable report
  preserving the exact raw input, candidates and supplied observations.
- `generateResearchCandidateTrace(rawText, candidateId)`: returns the existing
  generator's synthetic trace text for an assigned descriptor. No observation is
  created or changed and no experiment is executed.

The module also exports schema names, frozen limits and contract data, and the
`ResearchStudyInputError` type with stable code, path and classification fields.
Malformed input produces no partial analysis report; unexpected implementation
exceptions remain distinguishable from refused input.

### Generate, validate and inspect

Run from the repository root with installed Node.js 22+; no installation or network
is required:

```sh
node src/research-study-cli.mjs generate --seed 7 --count 4 > study.json
node src/research-study-cli.mjs validate study.json
node src/research-study-cli.mjs analyze study.json > study-report.json
node src/research-study-cli.mjs trace study.json --candidate candidate1 > trace.json
node src/offline-research-cli.mjs analyze trace.json > trace-report.json
```

The study CLI only emits stdout/stderr. The caller's shell redirection explicitly
creates these output files. File commands accept one bounded regular UTF-8 file,
reject invalid UTF-8 and a BOM, and do not modify it. Unknown, duplicate or extra
options are rejected. Exit 0 means the command completed, including analyses with
refused rates and the always-unsupported comparison. Exit 1 means invalid
input/options or a file error; exit 2 means an unexpected implementation failure.
Inspect the report rather than treating exit 0 as a scientific verdict.

### Interpret supplied values

The checked-in [synthetic metric fixture](../tests/fixtures/research-study/synthetic-metrics.json)
contains invented values solely to exercise the descriptive analysis path:

```sh
node src/research-study-cli.mjs analyze tests/fixtures/research-study/synthetic-metrics.json > synthetic-metrics-report.json
```

For its invented example of 100 items, 2 seconds and 10 joules over the same
asserted interval, the three rates are 50 item/s, 0.1 J/item and 5 W. No physical
experiment or GPU performance is established by those numbers.

For each observation, analysis reports three rates:

- `workPerSecond`: declared work divided by duration, with the declared work unit
  per second.
- `joulesPerWork`: declared energy divided by work, in joules per declared work
  unit.
- `averagePower`: declared energy divided by duration, in watts, retaining the
  declared energy boundary and timing basis.

Each rate is computed, unavailable or refused. Missing inputs yield
`MISSING_INPUT`; scope mismatch, unknown time basis, unknown energy boundary,
zero denominator and arithmetic range are checked in that order when relevant.
Values that overflow or underflow to zero from positive input are refused rather
than serialized as a plausible result. Null never becomes zero; a declared zero
numerator can produce zero with a valid positive denominator. One refused rate
never manufactures or drops another rate.

An `observed` label means caller-asserted observations; it is unverified. A replay
retains an observed, synthetic or unknown origin, without promotion to verified
measurements. Generated traces and computed ratios from synthetic observations
stay synthetic. Hashes identify exact input, canonical content, the declared
contract and report content; they do not authenticate origin.

Reports are non-actionable, with hardware access and provenance verification
explicitly false. `comparison` is always refused with `COMPARISON_NOT_SUPPORTED`.
There is no cross-record aggregation, baseline improvement calculation, ranking,
causal conclusion, inferential statistics or cost-based score. This deliberately
small contract supports later review; it does not say that a separately specified,
well-controlled comparison could never be made.

## Frame a study before collecting data

1. **Write the question.** State a comparison and what result could support,
   weaken or leave its hypothesis unresolved. Define what "optimization" means
   for that study rather than assuming one universal score.
2. **Describe each subject.** Record the actual card and host environment,
   software versions and any unknowns. Separately acquired cards can be considered
   as research subjects without assuming identical condition or compatibility.
   Differences between used cards may confound a comparison.
3. **Declare the comparison.** Identify the baseline and candidate conditions,
   planned repetitions, order, measured quantities, units and relevant controls.
   Record a justified acquisition method and its limits before treating data as
   observations. A new field or measurement type needs an explicit supported
   contract; it cannot be coerced into an existing temperature channel.
4. **Generate and inspect proposals.** Use repeatable seeds and synthetic fixtures
   to test validation, report interpretation and missing-data handling. Keep
   generated hypotheses and fixture values distinguishable from supplied records.
5. **Retain evidence and context.** Preserve originals, content identities,
   declared provenance, exclusions, missingness and procedure revisions. A label
   claiming `observed` provenance remains an unverified claim. Replaying or
   reformatting a record cannot upgrade its origin.
6. **Report the bounded result.** Describe only comparisons supported by the
   accepted records and actual implementation. Keep unresolved confounders and
   excluded records visible. Descriptive differences alone establish neither
   causality nor statistical significance, and do not choose or apply settings.

These steps describe research design. They do not add collection, workload
execution, inferential statistics or device-control capabilities to this release.
An experimental plan must be reviewed before any separately authorized hardware
work, and may remain entirely offline.

## Hardware context and future acquisition

The project's earlier context was an RTX 2080 Super Max-Q laptop GPU on Windows 11
with an HDMI display. Future research may use separately acquired inexpensive or
used cards; no card, price, purchase or host is selected here. "Interchangeable"
describes that research approach and does not establish compatibility or imply
that the earlier laptop GPU is removable.

A real interface or capture path needs a documented acquisition contract, actual
device/software identities and review of what its records can establish. Public
source or a private driver copy can be inspected without loading it. That work
must distinguish actual implementation behavior from the invented interface model;
neither the model nor the Rust sidecar emulates GPU firmware.

## Boundaries and evidence of progress

This increment is offline. It adds no live collector, native GPU loading,
executable GPU workloads, driver or firmware changes, clock or power adjustments,
security-setting changes or hardware fuzzing. It makes no automatic optimization,
hardware safety or statistical-significance claim. Private captures and
proprietary binaries remain private; public fixtures are synthetic or
appropriately licensed. Existing project licences are unchanged.

Progress means a clearly stated study can be inspected, its supported inputs can
be validated, its generated cases and descriptive results can be reproduced, and
its conclusions remain distinguishable from proposals and unverified assertions.
Passing software tests or matching content hashes supports that bounded software
workflow. It does not qualify a real measurement or establish a benefit on a GPU.
