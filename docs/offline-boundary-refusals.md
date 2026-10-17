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

1. `U = k * u`. Otherwise they throw a `TypeError` with the exact message
   `Invalid scientific evidence: expanded uncertainty k * u must be finite`.
2. `lo = value - U` and `hi = value + U`. If either is non-finite, they throw a
   `TypeError` with the exact message
   `Invalid scientific evidence: uncertainty interval endpoints value +/- U must be finite`.

This follows the module's existing throwing validation boundary. It introduces
no new scientific reason code or error code. `summarizeSourceV2` propagates that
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
