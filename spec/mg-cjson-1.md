<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# mg-cjson/1 — MicroGauge canonical JSON (normative)

Status: normative text for the encoding implemented in `src/canonical-json.mjs`, which produces the
pinned digests in `tests/baseline-report-digests.json` and `scripts/bench-stage-core.mjs`.
mg-cjson/1 is **not** RFC 8785 (JCS). Any change to the byte output requires a new identifier (mg-cjson/2).

## 1. Value domain
- Allowed: `null`, `true`, `false`, strings, finite IEEE-754 binary64 numbers, arrays, plain objects.
- Forbidden (encoder MUST throw): `NaN`, `+Infinity`, `-Infinity`, `undefined`, BigInt, functions, symbols,
  symbol-keyed or non-enumerable properties, accessors, sparse or extended arrays, non-plain objects, nesting depth > 32.

## 2. Numbers
- Rendered by ECMAScript `Number::toString(x)` (shortest round-trip digits). This means an exponent IS used
  outside `1e-7 <= |x| < 1e21` (e.g. `1e+21`, `1e-7`).
- `-0` is written as `0`.
- No fixed per-unit decimal places are applied by the encoder. Values are the binary64 results of the
  computation; rounding inside computation is IEEE-754 round-to-nearest, ties-to-even (see `numeric-contract.json`).

## 3. Strings
- Rendered by ECMAScript `JSON.stringify` (escapes `"`, `\\`, U+0000–U+001F; lone surrogates as `\uXXXX`). No Unicode normalisation.

## 4. Objects and arrays
- Object keys sorted by UTF-16 code-unit order (ECMAScript default `Array.prototype.sort`), so `"\uFFFF"` sorts **after** `"\uD83D\uDE00"`.
- Arrays keep their order. No whitespace anywhere.

## 5. Conformance
Vectors: `spec/vectors/mg-cjson-1.json`. A second implementation (Python, Rust) conforms iff it reproduces every vector byte-for-byte
and the pinned report digests.

## 6. Recorded conflict (2026-10-16)
The Instrumentation Engineer's slice S3 asked for "fixed decimal places per unit, no exponent". That would change the bytes of every
pinned report and contradicts r2 ruling J1 (ECMAScript Number-to-String). It was **not** adopted in mg-cjson/1. Per-unit display
resolution is declared in `numeric-contract.json` as presentation metadata only; if wanted in canonical bytes it needs mg-cjson/2.
