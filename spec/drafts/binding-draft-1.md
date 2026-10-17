# Binding descriptor draft /1

DRAFT TOOLING CONTRACT — not a scientific procedure, native adapter or approval receipt.
Source: owner-supplied MG-TECHNICAL-DEFINITIONS-r1 §§3.2, 5.3, 6, SHA-256
`f5603a7d35f1cce00864ae3a924bb71c0f603696cf307bc5fbb5a1a05b05f362`.
Original delivery baseline: `bcf93e46cd52dd60f4debb8c045a2f9502b1a977`.
The isolated review slice is based on public main
`970e1feeb1a9c12a7f88710ccf4467aed23dcef4`; existing /1 and /2 scientific behavior
and report bytes remain unchanged. This contract does not require unpublished ancestry.

## API and resource envelope

`validateBindingDraft(rawDescriptorText, evidenceInventory)` is synchronous and pure.
It consumes in-memory JSON text and supplied Uint8Array evidence only. No CLI,
file/network/process access, conversion execution, collector or profile routing.
The existing `parseDocument` duplicate/depth guard is reused, not scientific evaluators.
It decodes member-name literals separately from the single complete-document parse.

Descriptor: ≤65,536 UTF-8 bytes, nesting ≤16 including root container; ordinary
strings/keys ≤1,024 UTF-16 units and well-formed Unicode. Raw unpaired surrogate
code units are invalid and have null descriptor hash. Decoded escaped unpaired
surrogates are invalid but the well-formed raw text retains its hash. Numeric
values must be finite. Arrays of statuses, sentinels and refs: ≤64 each. Unknown
keys/missing required keys and wrong types are invalid, not inferred unknowns.

All objects have exactly the keys below. All optional semantic values must be
explicit null; missing a key is not the null representation. IDs use
`[A-Za-z0-9._-]{1,128}`; standalone `.`/`..` are not identifiers. Other nonempty
text is bounded inert data. JSON selectors accept the empty root pointer or
slash-separated RFC6901 tokens, with only `~0` and `~1` escapes. No selector is
resolved or executed by this validator.

| Object | Ordered exact keys / types |
|---|---|
| descriptor | schema, bindingId, revision, origin, provider, device, channel, fields, statusMap, sentinels, conversion, clock, evidenceRefs |
| schema/revision/origin | `microgauge-binding-draft/1`; positive safe integer; `synthetic` or `documented-native` |
| provider | id, version, nativeSchemaId, nativeSchemaVersion: nonempty string or null |
| device | identityField: pointer or null; scope: nonempty boundary string or null |
| channel | id: identifier; quantityKind: enum below; boundary, nativeUnit, canonicalUnit: nonempty string or null; unitBasis, signConvention: nullable enums below |
| fields | value, status, sourceTime, acquisitionStart, acquisitionEnd, sequence: pointer or null |
| statusMap item | native: string/boolean/finite number; normalized: enum below |
| sentinel item | native: finite number/string; meaning: nonempty text; evidenceRef: reference |
| conversion | operation: nullable enum below; evidenceRefs: reference array |
| clock | sourceDomain, acquisitionDomain: nonempty string or null; epochEvidenceRef: reference or null; updateMeaning: enum below; uncertaintyEvidenceRef: reference or null |
| reference | sha256: 64 lowercase hex; locator: nonempty bounded text |

Quantity/canonical pairs: temperature/°C, power/W, energy/J or Wh, voltage/V or
µV, current/A, utilization/%, frequency/MHz, categorical/state, count/count.
unitBasis: absolute, relative, categorical or null. Power and energy require
absolute basis; categorical requires categorical basis. A numeric quantity
cannot have categorical basis. signConvention: positive-charge,
positive-discharge, not-applicable or null. Only explicit declared boundaries
are compared: device.scope must equal channel.boundary when both are known;
channel names do not establish physical scope or profile membership.

Normalized status: valid, unavailable, stale, invalid,
out-of-range-for-provider, collection-error. Native keys are type-sensitive and
SameValueZero: numeric ±0 collide, numeric 0 and string "0" do not. There is no
wildcard/default mapping and no universal negative sentinel. An empty statusMap
is unresolved; an explicit unsupported token may map to unavailable.

Operations: identity, absolute-mW-to-W, absolute-mJ-to-J,
positive-discharge-to-positive-charge or null. Identity requires equal known
units. Scale conversions require the named power/energy quantity and unit pair.
Sign reversal requires power at the declared battery-terminal boundary, W→W,
absolute basis and positive-discharge source convention. Battery-terminal power
requires a directional sign; identity with positive-discharge is contradictory
to positive-charge canonical output. Battery/sign and nonidentity operations
require nonempty conversion evidence refs. Non-battery identity relies on the
required global semantic refs; an empty conversion ref array is then allowed.
Scale-plus-sign compositions are unsupported: operation:null is INCOMPLETE;
arrays, unknown operations or a composition field are INVALID. No values are converted.

Clock updateMeaning: sensor-update, collection-time, not-exposed, unknown.
Unknown is incomplete. Sensor-update/collection-time need sourceTime and
sourceDomain; their null representations remain incomplete. Not-exposed with
null sourceTime and supplied global semantic evidence declares absence, not
freshness. A known sourceTime contradicts not-exposed. Acquisition fields may
be null; known acquisition bracket selectors need acquisitionDomain. Epoch and
uncertainty refs may be null; neither means zero uncertainty or comparable clocks.

## Supplied evidence inventory

Array ≤64 exact `{sha256,bytes,locators}` records; total bytes ≤1,048,576.
bytes is Uint8Array (Buffer accepted); no implicit encoding. Each locators array
has ≤64 distinct nonempty strings, each ≤1,024 units. Duplicate hashes are
ambiguous INVALID inventory, never first/last-wins. Referenced hashes and
locators must exist, and all declared evidence hashes must match supplied bytes.
All input arrays/records are dense plain data (null-prototype records allowed);
accessors, symbols, extended arrays, proxies and custom prototypes are rejected
without invocation. Mutable and frozen inputs are never modified.

## Result and diagnostics

Exact result keys: schema=`microgauge-binding-validation/1`, descriptorSha256,
structureValid, bindingCompleteness, status, diagnostics, declaredOrigin,
actualArchiveImported=false, semanticEvidenceVerified=false,
providerQualified=false, actionable=false, executable=false.

The descriptor hash covers exact original UTF-8 text including whitespace, even
malformed JSON with valid Unicode; it is not a scientific content identity.
structureValid describes syntactic/type/key/resource validity, not semantic
mapping correctness. bindingCompleteness is incomplete or declared-complete;
INVALID is always incomplete. declaredOrigin is null on INVALID; otherwise it
preserves the declared origin without independently verifying it.

Six exclusive tooling diagnostics, not scientific reason codes:
BINDING_DOCUMENT_INVALID, BINDING_VERSION_UNSUPPORTED,
BINDING_FIELD_UNRESOLVED, BINDING_MAPPING_CONFLICT,
BINDING_EVIDENCE_MISSING, BINDING_EVIDENCE_HASH_MISMATCH.
Status is INVALID if any document/version/conflict/hash-mismatch code exists;
otherwise INCOMPLETE for unresolved declarations/missing references; otherwise
WELL_FORMED. Required semantic fields: all provider/device fields; channel units,
basis, sign and boundary; value/status selectors; conversion operation; nonempty
statusMap/global evidence refs. Unknowns stay explicit, not unusable zero values.

Each diagnostic is `{code,path,detail}`. RFC6901 paths sort by the table's fixed
contract order, then numeric array index and nested contract order; unknown keys
sort lexically after known keys. Inventory paths follow descriptor fields.
Parent diagnostics precede descendants; repeated locations are not deduplicated.
Detail text is display-only and never classified by regex or message matching.
No timestamps: identical input text/inventory gives identical output.

## Examples and limits of use

The deterministic synthetic fixture in `tests/binding-draft.test.mjs` is a full
example with explicit source bytes and matching refs. Setting provider.version
or fields.value to null, statusMap to [], or clock.updateMeaning to unknown
produces INCOMPLETE. Changing a temperature unit to W produces INVALID.
These results do not prove source prose, provider qualification, actual native
support, a usable physical measurement, a safety monitor or any scientific verdict.
