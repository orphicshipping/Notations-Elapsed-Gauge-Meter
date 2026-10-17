# Offline binding-descriptor tooling

MG-BINDING-DESCRIPTOR-01 implements the owner-supplied
MG-TECHNICAL-DEFINITIONS-r1 §§3.2/5.3/6. Its original delivery was
`38833f5feafff6ee77fdb82e232de8fb6f954859`, based on recovered local baseline
`bcf93e46cd52dd60f4debb8c045a2f9502b1a977`. This review slice isolates its four
additive files onto public main `970e1feeb1a9c12a7f88710ccf4467aed23dcef4`, without
importing the other local or separate audit-branch changes. Draft data validation only.
See `spec/drafts/binding-draft-1.md` for the exact contract and diagnostics.

## Invoke with already installed Node (>=22)

```sh
node --test tests/binding-draft.test.mjs
# Existing complete local gate; never installs or accesses remotes:
bash tools/verify.sh
```

A caller may import without CLI or arbitrary path traversal:

```js
import {validateBindingDraft} from './scripts/validate-binding-draft.mjs';
const result = validateBindingDraft(rawDescriptorText, suppliedEvidenceInventory);
// Caller supplies raw JSON text and [{sha256, bytes: Uint8Array, locators: [...]}].
// No file is opened and no locator is fetched or interpreted by the validator.
```

No new dependency, collector, profile evaluator, conversion engine or native
archive decoder is introduced. The implementation imports Node crypto/util and
the existing named parseDocument guard. It does not invoke legacy evaluators or
import uncertainty/scientific modules. The compatibility test deliberately uses
existing scientific adapters against explicit retained synthetic fixture bytes.

## Interpreting output

- INVALID: malformed/type/key/resource/version/mapping/hash inconsistency.
- INCOMPLETE: structurally declared unknown semantics or missing evidence links.
- WELL_FORMED: declared-complete descriptor, not a qualified provider or measurement.

Source/coverage information is the complete ordered diagnostics array: explicit
paths identify missing provider versions, fields, unit/sign/boundary/timing
metadata or evidence links. It covers one descriptor, not the future profile
matrices. A WELL_FORMED synthetic binding remains synthetic. Every result keeps
actualArchiveImported, semanticEvidenceVerified, providerQualified, actionable
and executable false. No PASS/FAIL/health/thermal/efficiency verdict is emitted.

The native adapter boundary is separate: actual provider fields/versions,
units/statuses/sentinels, device identity, update-clock meaning, apparatus and
uncertainty require preserved source examples and documentation. Null is not
zero; absence of exposed source time is not freshness; clocks are not compared.
No O4–O12 bench values are needed to validate explicit unknowns.

## Acceptance evidence

Tests A1–A10 cover the new pure contract with synthetic bytes: deterministic
flags/hash, guarded JSON/Unicode/caps, explicit unknowns, typed status keys,
unit/boundary/conversion consistency, battery sign evidence, supplied evidence,
clock declarations, inertness/input preservation, and ordered code-only diagnostics.
A11 compares complete retained /1 and /2 report bytes plus procedure content from
the unmodified recovered baseline; it does not regenerate expectations at test time.
A12 is the actual external tools/verify.sh invocation and full receipt, not a
recursive subprocess launched from this test.

R3 adds bounded subprocess checks of legal and malformed 1,024-unit pointers.
Pointer syntax uses a single-pass scanner rather than nested-regex backtracking.
R4 checks that decoded non-object roots remain structurally invalid even when
inventory hash errors coexist. Parse failure and decoded JSON null are distinct.
These checks do not resolve selectors or change the descriptor schema.

The work-order target is approximately 400 changed non-fixture lines per slice;
implementation is split into small local commits rather than weakening tests.
Four additive validator/contract/test files accompany narrowly scoped README and
scientific-documentation corrections, including one source comment. Scientific
arithmetic, registries, reasons, procedure IDs, canonical encoding and report
pins remain unchanged. Existing recovered and audit snapshots remain distinct.

## Platform qualification

The original delivery reported Windows Node v26.7.0; its recovery package's
v24.19.0 184-test result is inherited evidence, not a result for this review slice.
That delivery's full Windows baseline and candidate gates had one CLI test failure in scientific.test.mjs
(the test passes a file URL pathname as an OS path). This slice does not modify
that existing test or CLI to conceal it. Its recorded full-gate result remains a
failure; a later run on another platform does not erase it. Report this review
slice's runtime, revision and results separately.
A separate native-path CLI check may qualify the same unchanged executable, but
cannot replace the existing test's result. No dependency or runtime-pin changes
are introduced by this slice.

Submission for repository review does not authorize merging, production promotion,
raw native replay, scientific migration, hardware collection/control or station
activation. The validator cannot enable a station procedure.
