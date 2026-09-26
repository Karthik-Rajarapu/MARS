# D-22 — Deterministic Core Language and Runtime

> **Status:** Accepted, 2026-09-26. **Scope:** the deterministic core library (`core/`) only. The application stack (D-09) remains open.

## Context

The deterministic core (D-01…D-05, debt) must be strictly typed, pure, independently testable and free of I/O. It must also be callable from a future application layer that has not been chosen yet.

## Decision

| Aspect | Choice |
|---|---|
| Language | **TypeScript**, strict mode (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`) |
| Runtime | **Node 24** |
| Compilation | The source must compile with standard `tsc`. Native Node type-stripping may be used for development convenience, but it is **not** an architectural dependency. Avoid `enum`, `namespace` and parameter properties (string-literal unions instead). |
| Tests | Node built-in test runner (`node:test`, `node:assert`) |
| Property tests | `fast-check`, with fixed seeds |
| Runtime dependencies | **None** |
| Dev dependencies | `typescript`, `fast-check` |

## Rationale

- Strong static types and readonly data model the facts/derived split directly.
- TypeScript is callable from the most likely application layers (web client, Node server) without a bridge.
- Node 24 is already installed. The built-in test runner avoids a test-framework dependency.
- No runtime dependencies means the core cannot acquire hidden I/O, clocks or randomness through a library.

## Consequences

- Floating-point: results are exactly reproducible within one runtime. Across JS engines, `Math.log2` and `**` are not guaranteed to be correctly rounded, so golden tests compare continuous values within 1e-9 and integers and dates exactly.
- Calendar arithmetic (local dates → day numbers) is implemented as pure integer math inside the core. Timezone conversion stays in the application layer (decision G).
- Choosing an application stack later (D-09) must be able to call a TypeScript library, or re-host it behind a service boundary.
