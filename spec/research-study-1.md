# Notations-Elapsed-Gauge-Meter affordable optimization research study /1 — implementation contract

Status: implementation contract for the authorized offline increment, agreed before implementation on 2026-10-17; not scientific ratification.
Public project branding is Notations-Elapsed-Gauge-Meter; existing microgauge schema/protocol identifiers remain stable. The name does not establish physical clock measurement.

Public source baseline: commit `58eb0aa91affd0fd8038b37d789978c90a71c974`, tree `032fe6f6c0ecaa549d04ee3ec1a0405aeefb7e75`, in `notationsystems/Notations-MicroGauge-Demo`. The inspected local baseline has this same tree. Inspection date: 2026-10-17.

## 1. Purpose, authority, and non-goals

Add one small Node-only offline workflow for proposing experiments and describing supplied observations about separately acquired, inexpensive/used interchangeable GPUs. No device model, purchase budget, affordability threshold, optimization benefit, or hardware capability is inferred. The user's existing display-owning GPU is not the experimental target by default.

A proposal is data describing a question and planned conditions. It is not an executable workload, a workload implementation, a driver configuration, a recommendation to run an experiment, or authorization to touch hardware. This increment can generate proposals and existing-model synthetic traces, and accept explicitly labelled caller-supplied observations. It cannot acquire observations, execute a GPU workload, change settings, spend money, install software, load code from input, decode native captures, call external AI, or change licensing.

Source-grounded reuse:

- `src/evidence.mjs:parseDocument`: decoded duplicate-key refusal and nesting bound; reuse without modification.
- `src/canonical-json.mjs` and `src/content-identity.mjs`: existing MicroGauge JSON v1 canonical encoding and SHA-256; reuse without modification.
- `src/offline-fuzz.mjs:generateSyntheticTrace`: deterministic invented buffer/queue traces; reuse without modification.
- `src/simulated-interface.mjs` and `spec/simulated-interface-1.md`: the trace is explicitly synthetic, uses supplied logical ticks, and has no GPU timing interpretation.
- `src/offline-research-cli.mjs` and its tests: bounded regular-file UTF-8 CLI ingestion pattern; follow without changing existing commands.
- `docs/SCIENTIFIC-BACKEND.md`: observed/replay/synthetic are assertions; hashes do not authenticate origins. This new contract does not extend scientific `/1` or `/2`, the procedure registry, existing model semantics, or native parity semantics.

The numerical and generation rules below are newly declared software-tooling choices, not findings about GPUs. In particular, the batch-size values and three planned repetitions are illustrative candidate-generation choices, not evidence of safe limits, statistical adequacy, or optimality.

## 2. Module and API

New `src/research-study.mjs` exports:

- `RESEARCH_STUDY_SCHEMA = 'microgauge-research-study/1'`.
- `RESEARCH_REPORT_SCHEMA = 'microgauge-research-study-report/1'`.
- `RESEARCH_LIMITS` and `RESEARCH_CONTRACT`, recursively frozen.
- `ResearchStudyInputError extends TypeError`, with `name`, `code`, `path`, and `classification: 'malformed-research-study'`.
- `parseResearchStudy(rawText)`: validate full JSON, cross-references, and bounds; return deeply frozen parsed envelope.
- `validateResearchStudy(rawText)`: return the validation record in section 8. It calls the same parser, never analysis or trace simulation.
- `generateResearchStudy(options = {})`: options must be a plain own-data object (Object.prototype or null prototype), may contain only `seed` and `count`, and have no symbols, hidden properties, or accessors; inspect descriptors before reading values. Defaults 1 and 4 apply only to omitted keys; explicit undefined values are invalid. Return compact JSON text containing generated proposals and an empty observations array. No filesystem, clocks, random runtime entropy, process, network, or device access.
- `analyzeResearchStudy(rawText)`: validate first, then return the immutable section 7 report. No partial report for malformed input. Per-rate arithmetic refusal is an ordinary report result, not malformed input.
- `generateResearchCandidateTrace(rawText, candidateId)`: validate study and candidate ID; require an existing candidate with a non-null syntheticTrace; call the unchanged `generateSyntheticTrace({seed, steps, scenario})` and return its exact string. No study observations are added or changed. A trace is model data, not execution of the proposed experiment.

Unexpected implementation exceptions propagate. Only known parser/type errors are wrapped as input errors. No broad exception-to-invalid-input conversion.

## 3. Common validation and exact envelope

Every object has exactly the listed keys. All keys are required; optional values are represented by null. No unknown keys, implicit defaults in parsed JSON, executable code, commands, shell snippets, plugins, file URLs, or external references are interpreted.

Bounds:

- At most 65,536 UTF-8 bytes and JavaScript code units before parsing; depth <=16 through parseDocument.
- 1–16 candidates, 0–64 observations.
- IDs: ASCII `^[A-Za-z][A-Za-z0-9_-]{0,31}$`; unique candidateId values and unique observationId values within their arrays.
- General text: nonempty after trim, <=256 code units, no U+0000–U+001F or U+007F; hypothesis <=512; model <=120; work definition <=120. Preserve accepted text exactly; no trimming or normalization.
- All numeric values finite and not negative zero. Counts/seeds/batch sizes require safe integers within stated inclusive ranges. Measurement values permit binary64 numbers >=0; they are assertions with no introduced uncertainty or precision claim.
- No sorting, deduplication, interpolation, fabricated timestamps, unit conversion, totals across records, or inferential statistics.

Exact envelope:

```json
{
  "schema": "microgauge-research-study/1",
  "studyId": "study1",
  "generation": null,
  "candidates": [],
  "observations": []
}
```

The empty candidates array above illustrates shape only; valid input requires 1–16 candidates.

`generation` is null or exactly `{id: 'microgauge-research-generator/1', seed, count}`. seed is uint32 (0–4294967295); count is 1–16 and must equal candidates.length. Supplied generation metadata is an assertion, not authenticated generator provenance. It does not prevent a caller from adding observations or editing candidates. Deterministic generation can separately be reproduced and compared by hash.

## 4. Non-executable candidate proposals

Each candidate is exactly:

```json
{
  "candidateId": "candidate1",
  "kind": "proposal",
  "resourceId": null,
  "workloadId": null,
  "hypothesis": "Changing batch size may change elapsed time or energy for the same declared workload; the direction and physical effect are unknown.",
  "factor": {
    "name": "batch-size",
    "unit": "items-per-batch",
    "baseline": 1,
    "candidate": 2
  },
  "plannedRepetitions": 3,
  "syntheticTrace": {
    "generator": "offline-seeded-v1",
    "seed": 1,
    "steps": 24,
    "scenario": "valid"
  }
}
```

- resourceId and workloadId are null (unassigned/unknown) or IDs. No model, GPU capability, vendor, budget, price, or installed hardware identity is generated.
- hypothesis is ordinary inert text within the common bound. No truth, novelty, likelihood, or execution is inferred from it.
- factor name and unit are fixed literals above. baseline and candidate are integers 1–1024 and must differ. These are planned workload batching conditions, not GPU clock/power/driver settings.
- plannedRepetitions is 1–100. This is a plan only; it does not imply any repetitions occurred or establish sample independence.
- syntheticTrace is null or exactly the shown descriptor. seed is uint32, steps is 1–128, scenario is `valid`, `mixed`, or `refusal`; generator must be `offline-seeded-v1`.
- Trace steps/ticks/bytes are properties of the separate existing invented model. No mapping is asserted between batch-size factor, empirical workload, or GPU behavior and that trace. This descriptor supports exercising software ingestion/replay separately from collecting physical evidence.

## 5. Caller-supplied observation records

Each observation is exactly:

```json
{
  "observationId": "observation1",
  "candidateId": "candidate1",
  "arm": "baseline",
  "resource": {"id": "cardA", "model": null, "condition": "unknown"},
  "workload": {"id": "workloadA", "revision": null},
  "configurationId": "configurationA",
  "provenance": {
    "kind": "synthetic",
    "originKind": null,
    "sourceId": "synthetic-fixture",
    "description": "Invented fixture; no physical experiment occurred."
  },
  "work": {"value": 100, "unit": "item", "definition": "Invented completed items", "scopeId": "interval1"},
  "duration": {"value": 2, "unit": "s", "basis": "elapsed", "scopeId": "interval1"},
  "energy": {"value": 10, "unit": "J", "boundary": "gpu-board", "scopeId": "interval1"},
  "acquisitionCost": null
}
```

The example is explicitly invented. No fixture may be presented as a measured dataset.

- candidateId must name an existing candidate. arm is `baseline` or `candidate`. It is a caller assertion of which planned condition was used, not proof it was implemented. The tool cannot verify control of confounders, execution, correctness, or measurement quality.
- resource keys exactly id/model/condition: id is an ID, model null or bounded text, condition `new`, `used`, or `unknown`. These are caller assertions. Candidate resourceId, if non-null, must equal resource.id.
- workload keys exactly id/revision: id is an ID; revision null or bounded text. Candidate workloadId, if non-null, must equal workload.id. Null revision remains unknown.
- configurationId is an ID describing the caller's claimed configuration. The tool never loads it or changes settings.
- provenance keys exactly kind/originKind/sourceId/description. kind is `observed`, `replay`, or `synthetic`. For replay, originKind is `observed`, `synthetic`, or `unknown`; for other kinds it is null. sourceId is an ID; description bounded text.
- `observed` means caller-asserted original empirical observation, never independently verified. Replay of synthetic remains synthetic-origin replay; replay of unknown remains unknown. No provenance class is upgraded by arithmetic or hashing. No reference or qualified class is introduced.
- work, duration, energy, and acquisitionCost are each null or their exact object. Null explicitly means unknown/not supplied; omission is invalid. Null never becomes zero.
- work keys value/unit/definition/scopeId: value is a nonnegative safe integer <=Number.MAX_SAFE_INTEGER; unit is `item`, `byte`, or `operation`; definition bounded text explaining the counted work; scopeId an ID.
- duration keys value/unit/basis/scopeId: value >=0 finite, unit exactly `s`, basis `elapsed`, `device`, or `unknown`; scopeId an ID. No logical-tick-to-seconds conversion is offered.
- energy keys value/unit/boundary/scopeId: value >=0 finite, unit exactly `J`, boundary `gpu-board`, `system-wall`, or `unknown`; scopeId an ID. Input energy is asserted already-integrated energy; this tool performs no power integration, timestamp alignment, sensor qualification, or physical reconstruction.
- Matching scopeIds explicitly assert that the two measurements describe the same completed-work interval in this one observation. The tool verifies string equality only, not physical temporal alignment. Different observations' equal scopeIds do not license combination.
- acquisitionCost keys exactly amount/currency/scope/basis: amount >=0 finite, currency matches `^[A-Z]{3}$` (syntax only, not an ISO registry or exchange-rate check), scope `device-acquisition`, `system-acquisition`, or `unknown`, basis `paid`, `quoted`, or `unknown`. It is inert asserted context. No purchase, affordability verdict, price recommendation, currency conversion, amortization, or cost-normalized performance is performed.

## 6. Deterministic candidate generation

Generator version: `microgauge-research-generator/1`.
PRNG: uint32 LCG, initial state=seed; every next draw updates `state = (Math.imul(1664525, state) + 1013904223) >>> 0` and returns state. Zero is a valid seed. No draws are skipped or dependent on clocks.

Fixed sizes `[1, 2, 4, 8, 16, 32]`. For each candidate, in array order, exactly four draws:

1. baselineIndex = next() % 6.
2. candidateIndex = next() % 6; if equal baselineIndex, replace with (candidateIndex + 1) % 6 without another draw.
3. traceSeed = next().
4. traceSteps = 6 * (1 + (next() % 8)).

Set candidateId=`candidate${index+1}`; resourceId/workloadId=null; kind=`proposal`; hypothesis exactly the section 4 example string; factor uses the two size values; plannedRepetitions=3; syntheticTrace={generator:'offline-seeded-v1',seed:traceSeed,steps:traceSteps,scenario:'valid'}.

Study ID=`studySeed${seed}-n${count}`; generation={id:'microgauge-research-generator/1',seed,count}; observations=[]. JSON property insertion order follows the envelope and candidate order shown above. Return `JSON.stringify(envelope)` with no newline; CLI adds one newline. Repeated candidate factor pairs are allowed and remain distinct proposals; no diversity or optimization claim follows from generation.

The contract exports these constants/field lists/formulas as inert data so a contract content hash binds the implementation recipe. Tests pin a canonical generated-plan digest and a delegated synthetic-trace digest for one specified seed/count/candidate vector, after independent expected-value construction.

## 7. Analysis and refusal semantics

Only per-record descriptive ratios are supported. No candidate scoring, causal conclusion, universal cross-card ranking, baseline improvement, statistical significance, optimization promise, or cross-record aggregation is supported. Unknown uncertainty remains unknown; no uncertainty evaluation, precision, or significance conclusion is introduced.

Each observation produces `rates` with exactly three entries, in this order:

- `workPerSecond`: work.value / duration.value; unit `${work.unit}/s` when work exists, otherwise null.
- `joulesPerWork`: energy.value / work.value; unit `J/${work.unit}` when work exists, otherwise null.
- `averagePower`: energy.value / duration.value; unit `W`.

Each rate is exactly `{status, value, unit, reasonCode}`:

- computed: status=`computed`, finite nonnegative value, reasonCode=null.
- unavailable: status=`unavailable`, value=null, reasonCode=`MISSING_INPUT`.
- refused: status=`refused`, value=null, one reason below.

Check each rate in this exact order:

1. If either required input is null: unavailable / MISSING_INPUT.
2. If input scopeIds differ: refused / SCOPE_MISMATCH.
3. If this ratio uses duration and basis is unknown: refused / UNKNOWN_TIME_BASIS.
4. If this ratio uses energy and boundary is unknown: refused / UNKNOWN_ENERGY_BOUNDARY.
5. If denominator is zero: refused / ZERO_DENOMINATOR.
6. Compute one binary64 division. If nonfinite, or a positive numerator yields zero through underflow: refused / ARITHMETIC_RANGE.
7. Otherwise computed. A zero numerator with positive denominator legitimately yields zero.

Device timing and elapsed timing are never interchanged; the report retains the entire observation including timing basis and energy boundary. Synthetic input ratios remain synthetic arithmetic. Observed input ratios describe caller-asserted values and do not become verified measurements. Acquisition cost is retained with the observation but never divided or compared.

Report exact fields:

```text
{
  schema: 'microgauge-research-study-report/1',
  scope: 'offline-research-planning-and-assertion-analysis',
  actionable: false,
  hardwareAccess: false,
  provenanceVerified: false,
  optimizationClaimsVerified: false,
  source: {studyId, rawText, byteLength, rawTextSha256, contentSha256},
  contract: {id: 'microgauge-research-study-contract/1', contentSha256},
  summary: {candidateCount, observationCount},
  candidates: [all unchanged parsed candidates],
  observations: [{observation: unchanged parsed observation, rates: {...}}],
  comparison: {status: 'refused', reasonCode: 'COMPARISON_NOT_SUPPORTED'},
  notice: fixed notice below,
  reportSha256
}
```

Fixed notice: `Proposals are not executable workloads. Supplied observations and provenance are unverified assertions. Synthetic traces and logical ticks do not measure GPUs. Per-record ratios do not establish optimization, affordability, comparability, safety, or authorization.`

Hashes: rawTextSha256 over exact UTF-8 input; contentSha256 over the entire validated parsed envelope using existing canonicalJSON/contentSHA256; contract hash over exported RESEARCH_CONTRACT; reportSha256 over complete report excluding only reportSha256. Preserve raw input exactly. Hashes are content identities, not signatures or proof of origin, reproducibility in physical conditions, or trusted execution. All returned records recursively frozen.

`comparison` always explicitly refuses comparisons; it is not a claim that compatible scientific comparisons are impossible. Such analysis is outside this intentionally minimal contract. There is no implicit comparison request DSL.

## 8. Validation result, input errors, and CLI

Validation result exact fields:

```text
{
  schema: 'microgauge-research-study-validation/1',
  status: 'valid',
  scope: 'offline-research-schema-only',
  actionable: false,
  hardwareAccess: false,
  provenanceVerified: false,
  studyId,
  candidateCount,
  observationCount,
  byteLength,
  rawTextSha256,
  contentSha256,
  contract: {id: 'microgauge-research-study-contract/1', contentSha256}
}
```

Valid means schema-valid assertions only. It does not mean complete data, physical validity, safe execution, qualified hardware, successful optimization, or matching the generator output.

Typed input codes: `INPUT_TYPE`, `INPUT_LIMIT`, `INVALID_JSON`, `INVALID_STUDY`, `INVALID_OPTIONS`, `CANDIDATE_NOT_FOUND`, `TRACE_UNAVAILABLE`. code/path/classification must be stable; message is descriptive, not a machine key. `$` identifies raw input; field paths use `$.candidates[0].factor.baseline` style. Invalid options use `$.options` and subfields. Candidate ID errors use `$.candidateId`. Known parseDocument syntax/duplicate/depth failures map to INVALID_JSON at `$`; other implementation exceptions propagate.

New `src/research-study-cli.mjs` only:

```text
node src/research-study-cli.mjs generate [--seed UINT32] [--count 1..16]
node src/research-study-cli.mjs validate <study.json>
node src/research-study-cli.mjs analyze <study.json>
node src/research-study-cli.mjs trace <study.json> --candidate ID
node src/research-study-cli.mjs --help
```

- Parse unsigned decimal options with `^(0|[1-9][0-9]*)$`; reject unsupported, duplicate, missing, or extra options/arguments. No dynamic modules, executable input, commands, output paths, implicit files, directories, or URLs.
- Explicit file reads only: open O_RDONLY|O_NONBLOCK, require regular file, stat cap, bounded read cap+1 to detect growth; fatal UTF-8 decoding with BOM retained and subsequently refused. No stdin fallback is required.
- generate and trace emit their exact JSON text plus newline. validate/analyze emit JSON.stringify(result,null,2) plus newline.
- No stdout before a command completes. Successful command exit 0; rate refusals/comparison refusal are successful analysis, not malformed input. Typed input/CLI/file error exit 1; unexpected implementation failure exit 2. Expected error stderr is one bounded line including stable code and path. Unexpected exceptions are separately labelled; never relabel arbitrary errno-shaped analyzer failures as I/O failures.
- No file writes except shell redirection explicitly chosen by the caller. Core does not read files. CLI does not execute trace/model workloads; trace generation only produces data.

## 9. Minimum acceptance gates

1. Full existing test script green; locally use `node --test tests/*.test.mjs web/tests/*.test.mjs web/tests/*.test.cjs` directly because the local npm wrapper is unavailable by policy; the hosted npm test workflow is unchanged. Preserve untouched pinned `/1` and `/2` successful digests, simulated-model identities/results, native contract/parity boundaries, and existing CLI semantics. Changes confined to new module, new CLI, new tests/fixtures, this spec copied under spec/, documentation links, factual README scope clarification, and authorized public brand/UI copy additions.
2. Schema: all required keys and exact nested keys; wrong schema; unknown keys; duplicate decoded keys; depth/size caps; bounds and negative zero; missing vs null; invalid units; provenance replay rules; candidate/observation uniqueness; broken references; resource/workload mismatches; invalid generation metadata. Reject before any ratio generation.
3. Immutability: nested parsed and reported objects frozen, original raw text unchanged, no source mutation, idempotent reanalysis.
4. Identity: whitespace/member ordering changes raw hash but not canonical content hash; meaning changes canonical hash; independently verify contract and report hashes; no NaN/Infinity serialized to null.
5. Determinism: seeds 0 and uint32 max; count boundaries; independent LCG known vector and pinned generated hash; same options byte-identical; count extension preserves candidate prefix; no physical measurement, GPU model, price, or budget in generated plans; observations empty.
6. Trace reuse: generated descriptor delegates to unchanged generateSyntheticTrace byte-for-byte; existing analyzer accepts generated trace; compare expected logical/synthetic flags; malformed/unknown/no-descriptor candidate has typed refusal; trace generation never adds observed records.
7. Ratios using an explicitly synthetic fixture: 100 item / 2 s =50 item/s; 10 J /100 item=0.1 J/item; 10 J /2 s=5 W. Preserve source kind, time basis, energy boundary, work definition, configuration, currency and cost scope. Cost never produces a score.
8. For each ratio: missing inputs, scope mismatch, unknown timing, unknown energy boundary, zero denominator, arithmetic overflow and underflow where reachable for that ratio under the input domains, legitimate zero numerator, and deterministic reason precedence. In particular, workPerSecond cannot positive-underflow with positive safe-integer work and finite duration; joulesPerWork cannot overflow with a positive integer denominator. One refused rate does not fabricate or silently drop other rates.
9. Provenance: observed is visibly caller-asserted; replay synthetic/unknown never upgraded; generated traces never called observed; all fixtures contain only invented data and say so. No claims of empirical optimization from tests.
10. CLI end-to-end generate→validate→analyze and trace→existing model analyze; paths with spaces; deterministic stdout; no implicit file writes; unknown/duplicate flags, invalid UTF-8/BOM, oversized/growing/nonregular inputs, malformed JSON; stderr bounded and unexpected failure classification tested through a test-only loader. Runtime CLI never loads user code.
11. Unsupported comparisons explicitly refused; no rankings, pooled statistics, cost-normalized returns, currency conversions, timestamp inference, logical-tick conversions, executable workload launch, collectors, settings, external AI, or network operations appear.
12. Documentation clearly separates proposed plans, caller-asserted empirical records, replay origins, synthetic examples, and existing scientific/model/native contracts. State the hardware model/budget remain unspecified for the new affordable-card research scope.

## 10. Deliberately deferred

Actual benchmark/workload implementations, acquisition contracts, physical timing/energy qualification, correctness/accuracy equivalence, controlled comparison procedures, uncertainty propagation, randomized experimental allocation, thermal stabilization, sample-size analysis, cross-GPU rankings, financial recommendations, and any live execution require separate specification and authorization. This increment provides reproducible planning/data plumbing and transparent dimensional arithmetic only.


## 11. Fixed independent generation witness

For seed=1/count=4, independent recipe construction before implementation produces:

- candidate1 draws: 1015568748, 1586005467, 2165703038, 3027450565; baseline=1, candidate=8, trace seed=2165703038, steps=36.
- candidate2 draws: 217083232, 1587069247, 3327581586, 2388811721; baseline=16, candidate=2, trace seed=3327581586, steps=12.
- candidate3 draws: 70837908, 2745540835, 1075679462, 1814098701; baseline=1, candidate=2, trace seed=1075679462, steps=36.
- candidate4 draws: 2536995080, 3594602695, 1009643386, 4212701329; baseline=4, candidate=2, trace seed=1009643386, steps=12.
- Full plan canonical content SHA-256: `7c429f8e4ec7a064619ac682974b17772dca8ce580dca601652ae8fbfef3fdd7`.
- Parsed candidate1 synthetic trace canonical content SHA-256, using the unchanged existing generator: `e14f9d09e009512dda768a4a39d6927fa3c1a53adeecd36ba3b577f572291737`.

These witness values concern reproducible software data only.
