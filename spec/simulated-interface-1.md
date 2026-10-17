# MicroGauge simulated interface /1

## Authority and scope

This is a newly invented, explicitly synthetic offline command protocol. Its
requirements come from this repository's README boundaries and research aim of
an identified parser/state-machine harness. JSON parsing reuses
`src/evidence.mjs` `parseDocument`; content identities use
`src/canonical-json.mjs` and `src/content-identity.mjs`. No GPU driver source,
register map, ISA, firmware, MMIO, capture format, or native device timing is a
source for this model. Similar-sounding buffer and queue operations do not assert
correspondence to a GPU or to the user's NVIDIA/Windows device.

The core performs no file, network, process, clock, driver or hardware I/O. SHA-256
is software hashing through Node's built-in crypto module. It receives JSON text
and returns immutable software records. All measurements describe this model or
user-supplied logical ticks. They are never elapsed runtime, wall time, physical
throughput, device latency, hardware validation, or action authorization.

## Public API and outcome classes

`parseSimulatedTrace(rawText)` returns the deeply frozen validated JSON envelope.
`analyzeSimulatedTrace(rawText)` returns the deeply frozen report below.
`SyntheticTraceInputError` extends `TypeError` with stable `code`, `path` and
`classification: 'malformed-protocol'`. Invalid JSON or schema is a typed input
error. Its codes are `INPUT_TYPE`, `INPUT_LIMIT`, `INVALID_JSON`,
`INVALID_PROTOCOL`. No report is returned for invalid input.

Well-formed commands that violate model preconditions produce report events with
`outcome: 'refused'`, `classification: 'semantic-model-refusal'`, and a stable
`reasonCode`. Refusals are normal model results, not parser failures, crashes,
security findings, or actual driver defects. Other unexpected exceptions are
not caught or relabelled: callers/fuzzers must retain them as unexpected code
failures and may not claim a real GPU bug.

Exports also include `SIMULATED_TRACE_SCHEMA`, `SIMULATED_REPORT_SCHEMA`,
`SIMULATED_LIMITS` and `SIMULATED_MODEL` (deeply frozen implementation contract).

## Exact JSON schema and bounds

Every object requires exactly its listed keys; additional/missing members are
invalid. Duplicate decoded JSON member names and depth above 16 are rejected
before `JSON.parse`. Maximum source text is 65,536 UTF-8 bytes, also bounded to
65,536 JavaScript code units before encoding. Valid inputs contain 0–128 commands.
Strings are ASCII identifiers matching `[A-Za-z][A-Za-z0-9_-]{0,31}` except the
fixed schema/provenance literals below. There are no timestamps or native data.

Envelope:

```
{
  "schema": "microgauge-simulated-interface/1",
  "traceId": "example",
  "provenance": {
    "kind": "synthetic",
    "generator": "handwritten",
    "assertion": "invented-command-sequence"
  },
  "commands": []
}
```

Every command contains `op` and `tick`, a nonnegative safe integer no larger than
1,000,000,000. Negative zero is invalid in every integer field. A tick is a supplied
logical assertion; repeated ticks are allowed. Exact operation forms:

- `{op: 'allocate', tick, bufferId, size}`: integer size 1–64 bytes.
- `{op: 'write', tick, bufferId, offset, bytes}`: integer offset 0–64;
  array of 1–64 integer bytes 0–255.
- `{op: 'enqueue', tick, jobId, sourceId, destinationId, sourceOffset,
  destinationOffset, length}`: offsets 0–64 and integer length 1–64.
- `{op: 'complete', tick, jobId}`.
- `{op: 'reset', tick}`.

IDs follow the identifier rule. Sizes/offsets satisfying those protocol ranges
can still be refused semantically, e.g. offset 63 and length 2 for a 64-byte buffer.
Active model caps are 8 buffers, 256 total buffer bytes, 16 queued jobs. Every
queued copy snapshot contains at most 64 bytes. These are implementation limits,
not GPU properties. Full traces are validated before any simulation starts.

## Deterministic state and transitions

Initial state is `{epoch: 0, tick: 0, buffers: [], queue: [], usedJobIds: []}`.
`buffers` are sorted by `bufferId` and contain `{bufferId, bytes}`. `queue` is FIFO
and contains `{jobId, sourceId, destinationId, sourceOffset, destinationOffset,
length, submittedTick, bytes}`, where bytes is the copy snapshot. `usedJobIds`
contains all job IDs enqueued in this epoch, sorted lexicographically. State
contains no object-keyed maps derived from input IDs.

Every command first refuses `TICK_REGRESSION` if its tick is below the last
accepted state's tick. A refused command changes nothing, including tick. Every
accepted command advances state.tick to its supplied tick.

Further checks occur in this exact order:

1. Allocate: refuse `BUFFER_EXISTS`, then `BUFFER_COUNT_LIMIT`, then
   `BUFFER_BYTES_LIMIT`; otherwise create a zero-filled buffer.
2. Write: refuse `BUFFER_UNKNOWN`, then `WRITE_OUT_OF_RANGE`; otherwise replace
   the indicated bytes. The range is checked against the allocated buffer.
3. Enqueue: refuse `JOB_ID_REUSED`, then `SOURCE_UNKNOWN`, then
   `DESTINATION_UNKNOWN`, then `SOURCE_OUT_OF_RANGE`, then
   `DESTINATION_OUT_OF_RANGE`, then `QUEUE_LIMIT`. Otherwise capture a source-byte
   snapshot immediately and append a FIFO job. Later source writes do not alter
   the snapshot. Source and destination may be the same buffer.
4. Complete: if the ID is absent from the queue, refuse `JOB_ALREADY_COMPLETED`
   when it was previously used in this epoch, otherwise `JOB_UNKNOWN`. If queued
   but not first, refuse `COMPLETION_OUT_OF_ORDER`. Otherwise write the snapshot
   to its destination, remove the first job, and retain its ID in usedJobIds.
5. Reset: always accepted after the tick check. Increment epoch and clear all
   buffers, queued jobs and used IDs. Pending jobs are cancelled, not completed.

No implicit asynchronous work or automatic completion exists. Processing continues
after refusals. A reset allows IDs to be reused in the new epoch. A repeated
completion before reset cannot write bytes twice.

## Report and forensic trail

Report schema is `microgauge-simulated-report/1`. It contains:

- `scope: 'synthetic-model-only'`, `actionable: false`, `hardwareAccess: false`,
  `hardwareClaimsVerified: false`, `nativeTiming: false`, and a fixed notice.
- `status: 'simulated'` if no command was refused, otherwise
  `'simulated-with-refusals'`.
- `source`: `{traceId, provenance, rawText, byteLength, rawTextSha256,
  contentSha256}`. Raw text is retained exactly. rawTextSha256 hashes its UTF-8
  encoding; contentSha256 hashes the validated full envelope using the
  repository's canonical JSON contract. Whitespace/member order change raw
  identity but not content identity. These hashes identify assertions, not
  origin authenticity or hardware qualification.
- `model`: `{id, contractSha256}`. The hash is over `SIMULATED_MODEL`, which records
  all schema bounds, ordering rules and transition/measurement semantics. It
  identifies the declared implementation contract, not source-code attestation.
- `initialStateSha256`, `finalStateSha256`, `finalState`, and `events`.
- Each event: `{index, command, outcome, classification, reasonCode,
  beforeStateSha256, afterStateSha256, effects}`. Accepted events have
  `classification: 'synthetic-transition'`, `reasonCode: null`. Refused events
  have `effects: null` and equal before/after hashes. Accepted allocate effects:
  `{allocatedBytes}`; write: `{writtenBytes}`; enqueue: `{snapshotBytes}`;
  complete: `{copiedBytes, queueLatencyTicks}`; reset:
  `{cancelledJobIds, releasedBytes}`. Every event embeds its exact parsed command.
- `measurements`: `{basis: 'software-model-and-supplied-logical-ticks',
  tickUnit: 'logical-tick', commands, accepted, refused, allocatedBytes,
  peakAllocatedBytes, finalAllocatedBytes, writtenBytes, copiedBytes,
  enqueuedJobs, completedJobs, cancelledJobs, peakQueueDepth, finalQueueDepth,
  resets, acceptedTickSpan, completionLatencyTicks}`. allocatedBytes is cumulative
  accepted allocation over all epochs; peak/final sizes are active memory.
  writtenBytes counts accepted explicit writes; copiedBytes counts completions
  separately. acceptedTickSpan is last accepted tick minus first accepted tick,
  or 0 for fewer than two accepted commands. completionLatencyTicks contains
  `{count, sum, min, max}`, with null min/max for no completions. It is the supplied
  completion tick minus enqueue tick, not a physical or runtime measurement.
- `reportSha256`, hashing the entire report excluding reportSha256 itself.

State hashes cover canonical JSON of the complete visible state. Every accepted
and refused event's before hash equals the preceding event's after hash, starting
at initialStateSha256, and the last after hash equals finalStateSha256. This
supports deterministic reconstruction and comparison; it is not a signed audit
log and does not prove truthful inputs.

## Required regression properties

Tests must demonstrate strict malformed-input refusal (including duplicate keys,
non-synthetic provenance, unsupported fields, invalid numeric domains and caps),
immutability, deterministic exact/canonical hashes, zero initialization, snapshot
copy semantics, FIFO completion, atomic refusal, range/queue/memory limits,
logical-tick monotonicity, reset cancellation and ID reuse, replay equivalence,
chain continuity, and non-actionable/non-hardware flags on every successful report.
This contract is simulation-first scaffolding and does not establish coverage or
correctness of any real GPU interface or installed driver.
