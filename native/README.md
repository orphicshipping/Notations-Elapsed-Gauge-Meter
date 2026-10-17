# Optional Rust offline kernel

This is an optional, dependency-free implementation of the repository's invented
synthetic model. It does not speak to GPUs, drivers, files, networks or devices.
At runtime its only I/O is one bounded stdin request and one stdout response.
It does not execute Node, dynamically load code, read environment variables,
use clocks, or perform asynchronous work. `#![forbid(unsafe_code)]` covers it.

An installed Rust toolchain supporting edition 2021 is required. Rust 1.85.0 on
x86_64-unknown-linux-gnu was used for the recorded local tests. No Rust toolchain
is downloaded by these commands, and no third-party crates are required:

```
cargo test --offline --manifest-path native/Cargo.toml
cargo build --offline --release --manifest-path native/Cargo.toml
node native/tests/differential.mjs
```

On Windows, pass the built executable explicitly to the differential test:
`node native/tests/differential.mjs native/target/release/microgauge-native.exe`.
The presence of that command is not a claim of Windows testing.

See `../spec/native-kernel-1.md` for the exact transport, bounded workload,
operation results, and failure meanings. The native kernel implements analysis,
deterministic generation, the fuzz case loop, and signature-preserving deletion
minimization itself. Tests compare generated raw bytes, every event's state,
measurement fields, parser/refusal classifications and minimization attempts
against the independent Node implementation. Expected rejections are not bugs.

Node remains the source of provenance/evidence and all hashes, including binary
and source identity. The executable's claimed model revision is only a declared
contract; it is not attestation. Only a successful independently checked response
may be used. Neither matching models nor passing tests establish coverage or
correctness of any real GPU interface. Parent-process timeouts are useful bounds
on waiting; they are not an operating-system memory sandbox.
