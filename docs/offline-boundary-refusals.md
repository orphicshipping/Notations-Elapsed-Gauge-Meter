# Offline boundary refusals

This bounded repair changes error handling and draft-tooling diagnostics only.
It does not change either scientific report schema, the supplied coverage-factor
range, any scientific reason registry, or any finite conformance calculation.
All evidence and uncertainty remain unverified source assertions; no hardware
qualification or action authorization is added.

## Schema /2 arithmetic refusal contract

`parseSourceV2(raw)` and the Node adapter `ingestV2(raw)` continue to accept
schema-valid finite source values and supplied standard uncertainty `u >= 0`
with `1 <= k <= 10`. Ingestion preserves the supplied numbers, including extreme
finite values, and does not promise that later binary64 interval arithmetic is
representable. Not-supplied uncertainty remains not supplied, never zero.

For a supplied statement, both public `decideReading` entry paths (the pure
`uncertainty-core.mjs` export and the `scientific-v2.mjs` re-export) now require
these computed values to be finite before returning a decision:

1. `U = k * u`. Otherwise they throw `ScientificArithmeticRefusal` (a
   `TypeError` subclass) with the exact message
   `Invalid scientific evidence: expanded uncertainty k * u must be finite`.
2. `lo = value - U` and `hi = value + U`. If either is non-finite, they throw a
   `ScientificArithmeticRefusal` with the exact message
   `Invalid scientific evidence: uncertainty interval endpoints value +/- U must be finite`.

This follows the module's existing throwing validation boundary. The exported
exception has name `ScientificArithmeticRefusal` and tooling-only code
`SCIENTIFIC_ARITHMETIC_UNREPRESENTABLE`. That code is not a scientific decision
reason and is not added to any scientific registry. `summarizeSourceV2` propagates that
exception when an eligible reading needs unrepresentable arithmetic; the Node
`analyzeV2` adapter likewise throws at the top level and returns no report or
partial report. A caller must catch the exception as an analysis refusal. There
is no fabricated interval, uncertainty, replacement null record, or scientific
PASS/FAIL/INDETERMINATE verdict for the overflowing calculation.

This differs from the previous incidental failure: the pure summary used to
return Infinity, and only later did report content hashing throw
`TypeError: Content identity requires finite JSON data`. The refusal now happens
inside the decision calculation before a non-finite decision can escape and
before report hashing starts. Input-text hashing still occurs normally.

Existing reading eligibility is unchanged. An ineligible reading never calls
`decideReading`; its established null decision/interval fields and eligibility
reasons remain intact, and its frame remains REFUSED. This applies even when
that reading's accepted source statement would overflow if evaluated. Missing
required metrics remain a frame-level gate rather than a new reading-level gate.
An eligible reading in such a frame still follows the existing evaluation path.

Finite boundaries retain the original binary64 arithmetic, decision rule and
report bytes. For example, `value = MAX_VALUE / 2, u = MAX_VALUE / 2, k = 1`
produces finite endpoints `[0, MAX_VALUE]`; increasing only `k` to `1.9` keeps
`U` finite but overflows the upper endpoint and is refused. `u = MAX_VALUE,
k = 2` overflows the product. Finite intervals with `k = 1` through `10`,
including noninteger factors, are not narrowed to an integer-only policy.

## Local acceptance evidence

On Linux with Node v24.19.0, the new overflow tests first failed four of seven
cases against the prior implementation: neither product nor endpoint overflow
was refused by the direct decision API. A separate baseline probe confirmed an
unhashed Infinity and two `createHash` calls before the old canonical-hash error.
After the guards, the uncertainty, overflow and /2 eligibility suites passed
22/22. The new analyzer tests observe exactly one `createHash` call for each
overflowing input, proving that report hashing does not begin. The source
acceptance, direct APIs, pure summary, Node adapter, finite controls,
not-supplied controls and existing ineligible-reading records are covered.


## Supported safe caller path

The Node adapter `scientific-v2.mjs` exports `analyzeV2Result(rawText)` as the
supported caller path for a bounded structured arithmetic refusal. Its frozen
result uses the separate tooling schema `microgauge-analysis-result/1`:

- Success: `{schema: 'microgauge-analysis-result/1', status: 'SUCCESS',
  actionable: false, report: <the unchanged analyzeV2 report>}`.
- Arithmetic refusal: `{schema: 'microgauge-analysis-result/1', status: 'REFUSED',
  actionable: false, refusal: {code: 'SCIENTIFIC_ARITHMETIC_UNREPRESENTABLE',
  message: <one of the fixed arithmetic messages above>}}`.

The refusal variant has **no report property**, partial report or decision
record. Success means analysis completed, even if its scientific report contains
REFUSED frames. The report itself, including its hash, is byte-for-byte identical
to `analyzeV2(rawText)`. Neither result is actionable.

The wrapper catches only `instanceof ScientificArithmeticRefusal`. Malformed
sources keep their existing validation/parsing exception behavior: for example,
wrong document shape throws `TypeError` and malformed JSON can throw
`SyntaxError`. Unexpected implementation errors propagate unchanged, even if an
unrelated error copies the refusal's name and code. This is not a general
exception-swallowing API. Existing `analyzeV2` callers retain throwing semantics;
callers needing structured arithmetic refusal must use `analyzeV2Result`.

Tests of the new class and wrapper first failed 8/11 overflow cases. With the
implementation, uncertainty, overflow, /2 eligibility and binding tests pass
42/42. Exact success/report/hash identity, both overflow categories, no report on
refusal, ineligible successful analysis, malformed input and unrelated/lookalike
exceptions are covered. Both analyzer entry paths are checked to begin only the
input hash, never report hashing, on arithmetic refusal.

## Draft diagnostic ordering and parser-depth boundary

Diagnostic paths retain the draft's declared field order. Only indexes beneath
actual array containers are sorted numerically. Unknown object keys, including
`"01"`, `"10"` and `"2"`, use lexical ordering at every object level. Array
containers come from parsed descriptor data or safely inspected inventory data;
no untrusted getters or proxy traps are introduced. Internal source/container
context keeps an unknown descriptor object named `evidenceInventory` distinct
from the actual caller inventory even though their diagnostic paths overlap.
The returned diagnostic schema and reason codes are unchanged.

The ordering regressions first failed 2/16 binding tests; the repaired suite
passes 16/16, including R3/R4 and the retained full /1 and /2 report-byte fixtures.
Genuine descriptor and inventory arrays, locators, object keys inside arrays,
nested unknown data and the inventory-name collision are covered.

The inherited JSON nesting bound remains 16 containers. Its regression now
uses the same otherwise-valid object-root descriptor with an unknown depth probe
at depth 16 and 17. At 16, only the unknown-key diagnostic appears; at 17, the
root parse refusal appears instead. A temporary module-loader mutation removing
only the depth guard makes this test fail (0/1), so an unrelated invalid array
root can no longer produce a false-positive depth test. No parser change is
needed or made.

## Native CLI test path

`tests/scientific.test.mjs` converts the CLI file URL with Node's
`fileURLToPath`, rather than passing URL `.pathname` as an operating-system path.
The CLI implementation is unchanged. A Linux regression run through a symlink
whose name contains spaces and `%`, with Node's preserve-symlinks flags, failed
before the test-path correction (0/1) and passed afterward (1/1). This verifies
native path decoding locally and makes the test platform-aware; it is not a
Windows execution result and does not erase the inherited Windows failure.
