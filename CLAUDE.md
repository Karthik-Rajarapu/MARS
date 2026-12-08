# MARS — Development Constitution

MARS helps students **retain** what they learn and turns demonstrated knowledge into honest **exam readiness**.
Core belief: **learning activity is not evidence of knowledge.**

## Source of truth

The docs are authoritative. Read the relevant ones before changing anything:

| Doc | Governs |
|---|---|
| [docs/PRODUCT_VISION.md](docs/PRODUCT_VISION.md) | What MARS is and is not. V1 scope. |
| [docs/PRODUCT_PRINCIPLES.md](docs/PRODUCT_PRINCIPLES.md) | Trade-off rules |
| [docs/FUNCTIONAL_SPEC.md](docs/FUNCTIONAL_SPEC.md) | Behavior, with rule IDs (e.g. `DEBT-04`) |
| [docs/USER_FLOWS.md](docs/USER_FLOWS.md) | Journeys |
| [docs/DOMAIN_MODEL.md](docs/DOMAIN_MODEL.md) | Entities, ownership, invariants |
| [docs/AI_BOUNDARIES.md](docs/AI_BOUNDARIES.md) | What AI may and may not decide |
| [docs/DESIGN_PRINCIPLES.md](docs/DESIGN_PRINCIPLES.md) | Experience and information hierarchy |
| [docs/TECHNICAL_ARCHITECTURE.md](docs/TECHNICAL_ARCHITECTURE.md) | Module boundaries, data flow, parameter registry |
| [docs/FOUNDATION_AUDIT.md](docs/FOUNDATION_AUDIT.md) | Resolved contradictions (C-*), assumptions (A-*), deferred decisions (D-*) |
| [docs/DECISION_RECORDS/](docs/DECISION_RECORDS/) | Deterministic models and other decisions (D-01…D-05, D-22 core language, D-23 evidence pipeline and cycles, D-09 application stack and processing model, D-18 authentication, D-25 learning-unit catalog, D-26 interim quiz selection, D-27 first-release scope) |

If code and docs disagree, the docs win. Fix the code, or propose a doc change explicitly. Never let them drift silently.

## Product invariants (never violate)

1. Logging learning **never** changes displayed readiness. Displayed readiness changes only with assessment evidence or an official syllabus change, never with time alone.
2. Demonstrated performance overrides self-report (confidence, time, difficulty).
3. MARS **never fabricates a PYQ** and never invents syllabus content. Official PYQs are always labeled.
4. Qualifying score is 35%. It is completion, **not** mastery.
5. No exit from the retention queue before Day 21 plus L4 clearance. One correct answer never clears L4. Mastery advances at most one level per unit per local day (Q-45).
6. Exited LUs are never automatically resurfaced.
7. Debt lock at 3 unresolved debt items (unfinished required assessments) blocks only new Exam Prep logging. One qualifying quiz that resolves a required assessment or debt item unlocks it (DEBT-05).
8. The primary quiz is ≤ 20 minutes. Longer assessment is an opt-in extension.
9. Prerequisites advise and never block.
10. AI proposes. Deterministic logic decides scores, dates, states, thresholds and exits.

## How to work

- **Inspect before changing.** Read the relevant docs and code first. Understand existing patterns before adding new ones.
- **Preserve invariants.** Reference rule IDs in code comments and tests where a rule is enforced.
- **No speculative features.** Build only what the spec defines. If something is undefined, check FOUNDATION_AUDIT for a deferred decision, then ask or record a new one. Do not invent product behavior.
- **Keep deterministic logic deterministic.** The core takes facts, reference data, parameters and `now` as inputs. No hidden clock, no I/O, no AI calls, no randomness without a recorded seed. Thresholds live in the versioned parameter set, not as magic numbers.
- **Keep AI behind the gateway.** Every AI output is a validated, provenance-tracked proposal. Features must degrade gracefully without AI.
- **Test changes.** Every rule change needs tests that name the rule ID. Core invariants need property or replay tests. Time-dependent tests use an injected clock.
- **Document architectural decisions.** Significant choices (stack, persistence, models, formulas for D-* items) get a decision record in `docs/DECISION_RECORDS/` (named after its D-* ID, e.g. `D-09_TECH_STACK.md`: context, decision, rationale, consequences). Update the affected docs in the same change.
- **Small, incremental changes.** Avoid giant rewrites. Prefer focused changes that keep the system working.
- **Resolve conflicts conservatively.** Don't overstate student knowledge, don't block the student unnecessarily, don't invent behavior. Record the resolution in FOUNDATION_AUDIT.

## Current stage

The deterministic core (`core/`, D-01…D-05, D-22, D-23) is implemented and tested. It stays dependency-free and pure: application code imports it and never re-implements its rules.

The first release is being built as a modular monolith (D-09): `apps/api` (Fastify, PostgreSQL via Kysely, forward-only SQL migrations), `apps/web` (React + Vite), `packages/contracts` (HTTP schemas). Its scope, content and interim policies are D-25, D-26 and D-27. Everything listed as out of scope in D-27 §3 stays out until its decision record exists.

Application rules:
- Every state-changing command runs in one transaction that first locks the student's journey row, opens and closes local days through the day ledger, and only then calls the core (D-09 §3).
- Scores come from the server's answer keys, never from the client.
- Database tests run against real PostgreSQL, never mocks.
- Rules whose parameters are still *TBD* in the registry (TECHNICAL_ARCHITECTURE §3) wait for their decision records.
