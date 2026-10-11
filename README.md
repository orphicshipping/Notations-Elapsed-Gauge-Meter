# Notations-Turing-MicroGauge

Purpose
A separate portfolio/research project for GPU interface measurement, forensic investigation and simulation-first fuzzing. It is distinct from GaugeLink. Prioritize reproducible workflows and evidence over claims of a driver fix or novel vulnerability.

Initial scope
- Inspect public source or a private driver copy without loading it.
- Build an offline harness around one explicitly identified parser, interface model or state machine.
- Use synthetic inputs, deterministic seeds/replay, malformed-input tests, failure minimization and clear reports.
- Distinguish bugs in actual code from failures in our model. A model is not a firmware emulator.
- Keep hardware access absent from the default backend.

Boundaries
The working NVIDIA driver stays unchanged. No live kernel attachment, elevation, driver loading, firmware flashing, security-setting changes or hardware fuzzing. Private captures and proprietary binaries remain private. Public examples should use synthetic or appropriately licensed material.

Hardware context
The subject device is an RTX 2080 Super Max-Q, Turing, on Windows 11. It owns an HDMI display. Do not substitute desktop RTX 2080 assumptions or infer Linux driver behaviour applies. NVIDIA’s open GPU kernel modules target Linux, not the installed Windows driver.

Related work
- BSOD: https://github.com/0xf4b1/bsod-kernel-fuzzing
- Moneta: https://github.com/yonsei-sslab/moneta
- Red4Sec TuringMachine: https://github.com/Red4Sec/TuringMachine — a general .NET fuzzing framework, not NVIDIA Turing firmware tooling.
  Do not claim public GPU fuzzers are absent or promise protection from bricking on real hardware.

Repository status
The public README is still title-only. Two publication attempts returned cancellation; readback confirmed no change. A fuller draft exists in the prior workspace, but do not assume this window can access it. Inspect the current repository before editing.
