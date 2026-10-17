# Bounded offline synthetic research workflow

This workflow exercises the invented protocol specified in
[simulated interface /1](../spec/simulated-interface-1.md). It is a parser/state
machine research harness, not an adapter for a real GPU interface. No driver
source, device capture, firmware or register map defines its behavior. The
harness performs no network, clock, hardware, driver, firmware, plugin or native
binary operations. Installed Node.js standard-library modules are sufficient;
there is no installation step.

## Run with installed Node.js 22+

Commands write only to stdout; shell redirection below is an explicit caller
choice. Inputs must be regular files of at most 65,536 bytes. Actual reads are
bounded even if a file grows after stat. UTF-8 decoding is fatal, and a BOM is
retained for parser rejection rather than silently removed. Files are never
modified. All filenames in subprocess regression tests use `fileURLToPath`,
including temporary directories containing spaces.

```sh
# Seed, command count and scenario are encoded in traceId; generator is versioned.
node src/offline-research-cli.mjs generate --seed 42 --steps 30 --scenario refusal > synthetic-trace.json
node src/offline-research-cli.mjs analyze synthetic-trace.json > forensic-report.json
node src/offline-research-cli.mjs fuzz --seed 123 --cases 20 --steps 24 > fuzz-report.json
node src/offline-research-cli.mjs minimize synthetic-trace.json --target refusal:JOB_UNKNOWN --max-oracle-calls 100 > minimized-report.json
node --test tests/offline-fuzz.test.mjs tests/offline-research-cli.test.mjs
```

`generate` scenarios are `valid`, `mixed` (default), and `refusal`. The valid
scenario repeats allocation, byte write, enqueue, completion and reset. The
mixed scenario substitutes seeded invalid semantic transitions. The refusal
scenario deliberately replaces the final command with a missing-job completion.
This known expected refusal demonstrates reduction; it is not a discovered bug.
The generator uses a specified unsigned 32-bit LCG with multiplier 1,664,525 and
increment 1,013,904,223. Seeds, including zero, are unsigned 32-bit integers. Tick
increments and bytes come from that generator, never clocks or random APIs.

Defaults: seed 1, steps 24, fuzz cases 20, minimization oracle calls 128. Steps and
cases each range from 1 to 128; their product cannot exceed 4,096. Mutation recipes
are fixed, bounded substitutions: truncated JSON, duplicate decoded member,
unknown field, nonfinite number, non-synthetic provenance, negative-zero integer,
and excessive nesting. Each resulting raw input is capped at 65,536 bytes.
This is a small deterministic corpus, not exhaustive or coverage-guided fuzzing.

## Read results honestly

The pure module `src/offline-fuzz.mjs` exports `generateSyntheticTrace`,
`inspectSyntheticTrace`, `runOfflineFuzz` and `minimizeSyntheticTrace`. It consumes
text, configuration and optionally in-process function arguments for testing;
it never opens a path or loads supplied code. The CLI has only the four commands
above and no arbitrary-command, evaluation, plugin or native execution route.

- `accepted`: a validated trace with no model refusal and passing harness checks.
- `expected-parser-rejection`: the parser's specific `SyntheticTraceInputError`.
  Its exact signature is `parser:<code>:<path>`; copy it from the result.
- `expected-model-refusal`: normal refused model transitions, with signatures
  `refusal:<reasonCode>` such as `refusal:JOB_UNKNOWN`.
- `unexpected-code-failure`: an exception outside the typed parser-input boundary,
  identified by `unexpected:<stage>:<error-name>:<message>`.
- `invariant-failure`: an observed harness check violation, with an exact
  `invariant:<code>` signature.

The harness checks non-actionable/non-hardware flags, exact source and model
identities, event count and command preservation, hash-chain continuity, atomic
refusal, aggregate counts, final state identity/caps, logical measurement labels, finite nonnegative integer
measurements and report hash. Checks are intentionally limited; passing them is
not a proof of implementation correctness. A structural failure in the invariant
checker is an unexpected failure, not silently accepted or called malformed input.

Each fuzz case retains exact raw text and UTF-8 SHA-256, case seed, generation
configuration, mutation recipe, classification and invariant results. The run
retains its complete configuration, bounds, recipe order, PRNG identity and model
contract hash. Raw witnesses can be saved by the caller and passed to `analyze`.
Equivalent configurations and versioned code produce equivalent reports. Hashes
identify bytes or declared contracts, not authentic sources or qualified hardware.
No execution timestamps or unstable stack paths are inserted.

Exit status is 0 for successful commands, including ordinary expected refusals;
1 for invalid command/configuration/file input; 2 for a completed fuzz run with
unexpected failures or an unexpected CLI/model exception. Unexpected exceptions
are labelled separately from refused inputs, with a bounded diagnostic. A successful reduction returns 0 even when its explicitly
selected target is unexpected. No failure fixture is presented as a real finding:
unit tests inject test-only failures to verify that classification and reduction
preserve them. A real fixed-seed run with zero unexpected failures says exactly
that, without claiming bug absence.

## Reproduce and reduce

The analyzer's report preserves the exact source, provenance assertions,
canonical content identity, model contract identity, ordered commands and state
hashes. Its counts and latency values describe software operations and supplied
logical ticks. They do not measure physical latency, throughput, GPU performance,
power, freshness or device health, and cannot authorize hardware operations.

Minimization requires one exact signature already present in the original input.
For parser-accepted traces, deterministic chunk deletion removes commands while
preserving every other envelope field, including the original provenance
assertion. For malformed traces, it deletes Unicode code points from the raw
text. It tests only that the requested signature remains, not that every original
symptom or causal context is preserved. A model-refusal target stays explicitly
classified as expected. The exact original and minimized text and hashes, target,
mode, configured bounds, attempt hashes and outcomes are retained.

The initial oracle call counts against the budget. At most 512 calls are allowed;
calls times the initial command count cannot exceed 65,536, and every candidate
remains under the input cap. The result reports `oracle-budget-exhausted` or
`deletion-fixed-point`. A fixed point is relative to this deletion algorithm,
never a globally minimal witness. Saved generated trace identifiers/provenance
remain original assertions after deletion; the enclosing minimization report
explicitly identifies the derived transformation.

No worker invokes external commands from trace content. No live hardware,
Windows driver loading, firmware emulation, station activation, native timing
qualification or actual GPU bug finding is established by this workflow.
