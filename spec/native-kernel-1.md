# Optional offline native kernel /1

## Scope and trust boundary

The optional dependency-free Rust executable implements the same invented buffer,
snapshot-copy, FIFO, logical-tick and reset model as
`simulated-interface-1.md`. It is not a GPU protocol or native driver interface.
It uses only stdin and stdout at runtime, with no filesystem, network, device,
clock, process spawning, dynamic loading, or unsafe Rust. Node owns evidence,
provenance, canonical hashing, binary/source identities, and independent replay.
Every native response is untrusted until Node validates and compares it.

## Transport and exact request

One UTF-8 JSON object is read from stdin through EOF. One compact UTF-8 JSON object
plus LF is written to stdout, then the process exits. A second JSON value is an
error. Diagnostics never go to stdout. Successful responses exit 0; input errors
exit 2; native faults exit 3. Maximum request bytes: 1,048,576. Maximum response
bytes including LF: 67,108,864. Both ends enforce their own byte caps. The Rust serializer measures the complete
output with checked arithmetic before allocating the bounded response buffer.
Workload caps bound the in-memory model tree; this is not an OS memory sandbox. A timeout
or abnormal exit is a boundary failure, never a synthetic model refusal.

All objects require exactly the keys described here. Decoded duplicate keys,
invalid UTF-8/JSON, nesting above 16, negative zero, non-finite numbers, fractional
or out-of-range integer fields, unknown operations and extra fields are refused.
Request integer semantics are parsed finite safe ECMAScript integers, including
integral decimal/exponent spellings. Outer request strings must contain Unicode
scalar values: actual lone UTF-16 surrogates supplied through Node are an explicit
unsupported native transport domain and must be refused before launching. The
unchanged Node implementation remains available for those strings. This does not
exclude ASCII raw trace text containing escaped lone surrogates: the inner trace
parser preserves decoded UTF-16 identity for schema and duplicate-key validation,
including minimizer candidates. Internally, it encodes NUL and lone surrogates
injectively; valid model strings are ASCII-only, so no such marker is accepted
or serialized as a model value. The raw trace retains its own 65,536-byte,
65,536 UTF-16-unit and depth-16 bounds, independently of the outer envelope.

Request keys are `schema`, `modelRevision`, `operation`, `seed`, `limits`, `input`:

- schema: `microgauge-native-request/1`
- modelRevision: `9a1756392b8bb821da774b02c91e9dfc1bdb68b0f22be7b975174363b25bb7e5`
- operation: `analyze`, `generate`, `fuzz`, or `minimize`
- seed: integer 0..4294967295, required and echoed for all operations; unused by
  analyze/minimize
- limits: exactly `{maxRequestBytes:1048576,maxResponseBytes:67108864,maxTraceBytes:65536,maxSteps:128,maxCases:128,maxCaseSteps:4096,maxOracleCalls:512,maxOracleCommandWork:65536}`
- input depends on operation:
  - analyze: `{rawText}` where rawText is a string within raw trace bounds
  - generate: `{steps,scenario}`; steps 1..128; scenario `valid`, `mixed`, `refusal`
  - fuzz: `{cases,steps}`; cases 1..128, steps 1..128, product <=4096
  - minimize: `{rawText,target,maxOracleCalls}`; calls 1..512; calls times initial
    command count (or 1 for malformed text) <=65536. Target is an explicit string
    <=2048 UTF-16 units beginning `refusal:`, `parser:`, `unexpected:`, or
    `invariant:` and must occur in the original inspection. A prefix alone never
    creates a finding.

## Exact response and inspections

Every response has exactly `schema`, `modelRevision`, `operation`, `seed`,
`limits`, `outcome`, `result`, `error`. Schema is `microgauge-native-response/1`;
modelRevision and limits are the fixed constants above. For successful validated requests,
operation and seed echo the request. For invalid requests and native faults they are null.
Outcome is `ok`, `input-error`, or `model-fault`. Successful result is described
below and error is null. Failure result is null and error has exactly `{code,path}`
using stable ASCII codes and a JSON-style path. Request errors use code
`INVALID_REQUEST`, `REQUEST_LIMIT`, `INVALID_JSON` or `INVALID_UTF8`; an invalid
minimizer configuration or absent target uses `INVALID_REQUEST`. Faults use
`INTERNAL_FAULT` or `RESPONSE_LIMIT`. A fault is not a discovered driver defect.

An inspection has exactly `{classification,signatures,error,analysis}`.
Classification is `accepted`, `expected-model-refusal`,
`expected-parser-rejection`, or `invariant-failure`. Signatures are an ordered
unique string array. Expected parser errors carry `{code,path}` matching the
Node trace parser and null analysis. Valid analysis carries null error; signatures
are first-seen `refusal:REASON` strings, or explicit `invariant:CODE` findings.
Native checks structural model invariants; Node separately verifies the full
hash/provenance invariant set. No hash is supplied or vouched for by Rust.

An analysis is exactly `{initialState,finalState,events,measurements}`. States and
measurements have the exact shapes in `simulated-interface-1.md`. Each event is
exactly `{index,command,outcome,classification,reasonCode,effects,afterState}`;
all fields match Node's events except hashes are replaced by the full afterState.
The preceding afterState (initialState for the first event) is the beforeState.
This exposes every native transition for independent Node replay and hashing.

Operation results:

- analyze: the inspection itself
- generate: `{rawText,inspection}`. rawText is byte-for-byte the current Node
  `generateSyntheticTrace` output, including object insertion order.
- fuzz: `{cases,summary}`. Each case is
  `{index,caseSeed,recipe,rawText,inspection}`. Summary is
  `{accepted,expectedParserRejections,expectedModelRefusals,unexpectedFailures}`.
- minimize: `{target,mode,original,minimized,oracleCalls,attempts,stoppingReason,globallyMinimal}`.
  Original and minimized are `{rawText,units,inspection}`. Each attempt is
  `{oracleCall,units,matchedTarget,classification,signatures}` in execution order.
  Mode, algorithm, ordering and stoppingReason are the existing deterministic
  chunk-deletion-v1 algorithm. Mode is `command-deletion` or `text-deletion`;
  stoppingReason is `deletion-fixed-point` or `oracle-budget-exhausted`.
  `globallyMinimal` is always false. Text units are Unicode scalar characters,
  equivalent to `Array.from(rawText)` for valid UTF-8 request strings. Command
  serialization retains parsed object insertion order, matching JSON.stringify.

## Determinism and failure meaning

The native generator and fuzz loop use wrapping uint32
`state = 1664525 * state + 1013904223`; recipes and consumption order are exactly
`src/offline-fuzz.mjs` FUZZ_VERSION `microgauge-offline-fuzz/1`:
valid, mixed, refusal, truncated-json, duplicate-decoded-key, unknown-field,
nonfinite-number, non-synthetic-provenance, invalid-integer, excess-depth.
Expected parser rejections and model refusals are ordinary results. A minimizer
retains only its named signature and does not claim global minimality, bug status,
coverage, or physical measurements. Panics and output-cap failures fail closed.

The executable is an optional local build. `cargo build --offline` and
`cargo test --offline` require an installed Rust toolchain but no downloaded
crate dependencies. Node operation remains available without Rust. Release-mode
panic handling is unwind so an unexpected panic yields a bounded model-fault
response when possible. Process termination, OOM and runtime platform failures
remain boundary failures handled by Node.
