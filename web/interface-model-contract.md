# Static Interface Model scenario, v1

- This page reads exactly one checked-in ES-module fixture. Its input, buffer bytes,
  FIFO copy protocol and supplied logical ticks are invented. It is non-actionable
  software-model output, never native/GPU observations or hardware timing.
- `interface-model-generate.mjs` creates the bounded trace from fixed seed
  `0x4d475331`, runs `src/simulated-interface.mjs`, and records full states after
  every prefix. The fixture records the generator ID, seed, exact generator source
  SHA-256, complete model contract, exact raw trace, report and states.
- The trace demonstrates allocation, source snapshot at enqueue, FIFO refusal,
  duplicate completion, bounds refusal, reset cancellation and tick regression.
- Browser code only checks content identities and renders the precomputed data.
  It does not run the model, invoke Node/Rust/native code, import evidence, access
  a device, fetch JSON, open network endpoints or change the temperature flows.
- Existing canonical JSON encoding and WebCrypto verify raw/envelope/model/report
  and state hashes. A mismatch or missing WebCrypto leaves the result hidden.
  These are consistency checks against bundled identities, not authentication,
  model validation, hardware qualification, or permission to act.
- A selected-event range, state details and accepted/refused event trail are
  read-only views. Counters describe the entire invented trace; ticks have no
  wall-clock conversion. DOM data uses text nodes only.
- The build explicitly allowlists only the new HTML, CSS, browser module and
  fixture module. Generator, contract and tests stay out of the static output.
  CSP retains `connect-src 'none'` and self-only scripts/styles without unsafe
  directives. No dependencies or external resources are added.
- Acceptance: Node fixture recomputation, browser content-identity failure cases,
  DOM navigation/text rendering, static isolation/CSP/build checks, full existing
  test suite and existing browser smoke where the environment permits it.
- The dedicated scenario smoke uses the CI runner's installed Chrome channel,
  matching the existing browser smoke, with headless mode and Chromium sandboxing
  explicitly enabled. Playwright tooling is pinned in CI; the installed Chrome
  version is not pinned and its actual version and channel are logged for each
  run. A launch failure fails the smoke without a fallback or sandbox relaxation.
