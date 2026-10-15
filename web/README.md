# MicroGauge offline workbench

A browser presentation of the shared scientific backend. The workbench loads a labelled synthetic scenario, imports a bounded scientific envelope, steps through preserved observations and refusals, and presents descriptive statistics plus method/content identities. Source bytes and report exports stay local. There is no collection endpoint or live hardware route.

## Demo journey

1. Load a synthetic scenario: mixed evidence, passing assertions, threshold equality, unknown sensor age or failed provider.
2. Inspect source provenance and the recorded frame. Missing readings, gaps and refusal reasons remain explicit.
3. Review descriptive series summaries. Whole-frame exclusions and equal sample weighting are explicit; no interpolation, energy calculation or causal claims.
4. Expand method/content identities and export either the original source text or analysis report.
5. Import a `microgauge-scientific/1` envelope or clear the workbench. Bad or oversized input retains the previous results; cancelled/late imports cannot overwrite a newer selection.

The independent chart console below is always synthetic. Its existing renderer, model, geometry and PixelFonts are preserved. Imported evidence never enters those charts.

## Validation

`node --test web/tests/*.test.mjs web/tests/*.test.cjs` runs frontend-state, source-boundary, original model and geometry regressions without a browser.

The repository browser smoke suite is an optional real-browser check requiring Playwright and Chromium in an approved environment. Set `GAUGE_URL` to the built `/web/` page. It checks scenarios, refusal/import/error states, exports, keyboard range navigation, 320/768/1024/1440 px overflow, chart presence and unwanted network/page errors. It has not been run in this development environment: an earlier Chromium launch failed at OS local socket permission. Pure DOM harness tests do not establish visual or browser accessibility conformance.

The UI renders all imported data with text nodes. Actual browser/visual verification remains a separate acceptance gate.

## Table alignment revision

Tables use semantic six-column readings and five-column summary layouts, a shared 320 px identity column, right-aligned exact numeric values, and matching outer gutters. Metadata rows use an explicit label/value grid. Panels intentionally stack at 960 px; narrower tables keep local horizontal scrolling rather than squeezing or rounding values.

`web/tests/layout-contract.test.mjs` checks the structural CSS/markup contract; controller tests check header/data semantic mapping. `web/tests/layout-browser.cjs` exports `assertLayout(page, {outputDir})` for a separately authorized browser run. It checks actual cell geometry, long identities, numeric clipping and responsive behavior and can save screenshots. No visual or actual-browser pass is claimed until that helper is run.

## Principal-panel tabs

Evidence Workbench and Synthetic Signals are now separate ARIA tabpanels controlled by two persistent buttons. Arrow keys cycle the buttons; Home/End select the first/last panel. Each panel retains its data, selection and scroll position; playback pauses when hidden and resumes only on explicit request. Signal charts initialize once, on first opening, and never render at zero hidden width. No transition animation is required.

Pure controller tests cover keyboard/focus state, rapid switches and stale scroll restoration. A VM-backed chart lifecycle regression checks hidden rendering and timer pause without changing the original model/renderer. `web/tests/tabs-browser.cjs` exports `assertPanelTabs(page, {outputDir})` for separately authorized real-browser screenshots and geometry/focus checks. Actual browser validation remains pending; this local implementation must be tested/reviewed before publication.

## GPU & Stations (Phase 1)

Setup is now the default first view, followed by Gauge and Evidence. A fictional/custom descriptive draft can include station label, chip vendor, board manufacturer, model, bounding-box dimensions and independent manufacture/installation dates. Optional blanks remain unknown. Apply creates an immutable configuration content identity and a separate local run identity; the fixed synthetic generator remains non-predictive and unchanged.

Apply configures synthetic Gauge only. Offline replay inspection opens Evidence independently, without binding, mapping or rewriting its envelope. Own Network is explicitly unavailable. No device discovery or network configuration exists.

One previous local-run snapshot retains applied metadata plus any synthetic chart data already generated. A subsequent replacement is blocked until the user requests its download and confirms it is saved. This is a single retention slot, not a telemetry archive. Imported evidence remains separate. Current and previous snapshots can be exported locally; nothing persists across reload unless saved by the user.
