# D-09 — Technology Stack, Persistence, Processing Model and Hosting

> Status: **Decided** (2026-10-13, approved by the product owner). Supersedes the "not chosen" entries for D-09 in FOUNDATION_AUDIT §5 and TECHNICAL_ARCHITECTURE §8.
> Scope: the application around the deterministic core. The core itself stays as decided in [D-22](D-22_CORE_LANGUAGE.md): TypeScript, Node 24, no runtime dependencies, no I/O, no clock.

## 1. Context

The deterministic core (`core/`, D-01…D-05, D-23) is implemented. A first release needs an application that is multi-user, durable and deployable, without distributed-system complexity it does not need (TECHNICAL_ARCHITECTURE §1 driver 6, §9 non-goals, A-11).

## 2. Decision

| Concern | Decision |
|---|---|
| Shape | A **modular monolith** (A-11) in one npm-workspaces repository: `core/` (unchanged), `packages/contracts` (HTTP request/response schemas shared by API and web), `apps/api`, `apps/web`. |
| API | **Node 24 + TypeScript + Fastify 5**, every route schema-validated (TypeBox). The API serves the built web app from the same origin. |
| Web | **React + TypeScript + Vite**, a single-page app. Functional UI, no design system. |
| Database | **PostgreSQL** (16 or later), queried with **Kysely** and the `pg` driver. |
| Migrations | Committed, **forward-only SQL files** (`apps/api/migrations/NNN_name.sql`), applied in order by a migration command and recorded in a `schema_migrations` table. No down migrations in production. Changes follow expand-then-contract so the previous release keeps working (rollback = redeploy the previous image). |
| Authentication | Managed OIDC provider ([D-18](D-18_AUTHENTICATION_AND_PRIVACY.md)). |
| Hosting | **Google Cloud Run** (one container image) + **Cloud SQL for PostgreSQL** (point-in-time recovery on) + **Secret Manager**. Separate projects or instances for staging and production. |
| Background jobs | **None.** Day closing happens inside requests (§3.3). |
| Tests | `node:test`. Database tests run against **real PostgreSQL**: a CI service container, or locally the `embedded-postgres` package (real PostgreSQL server binaries). Mocks never stand in for transaction guarantees. |

## 3. Processing model

### 3.1 Data kinds (DOMAIN_MODEL §1, TECHNICAL_ARCHITECTURE §4)

- **Reference data** (exam, syllabus version, chapters, topics, learning-unit catalog, questions, sources) is loaded by an ingestion command from versioned files in the repository. A version, once loaded, is immutable: re-loading the same version with different content is rejected.
- **Facts** are append-only: journeys, learning sessions, quiz plans, quiz submissions with their responses, day-ledger rows. Database triggers reject `UPDATE` and `DELETE` on fact tables, except the single one-time `closed_on` stamp on a day-ledger row.
- **Derived state** (per-LU retention, mastery and schedule; revision debt; readiness snapshots) is stored as the core's own state objects (JSON), with `parameter_set_version`, `engine_version` and the event sequence number it reflects. Readiness snapshots are append-only.
- Each response stores the question metadata used to score and apply it (level, source, exam-equivalent flag, difficulty, mapped LUs and topics, first-time flag), so replay never depends on later bank changes.

### 3.2 One transaction per command, serialized per student

Every state-changing command (start journey, log learning, build quiz, submit quiz, open/close days) runs in **one PostgreSQL transaction** that begins by locking the student's active journey row (`SELECT … FOR UPDATE`). Commands of one student are therefore applied strictly one at a time, in a recorded order (`event_seq`, TECHNICAL_ARCHITECTURE §4.4). Commands of different students do not block each other.

A submitted quiz is processed entirely inside that transaction, in the order of TECHNICAL_ARCHITECTURE §4.3 and D-23 §2: server-side scoring from the bank's answer keys (client correctness is never accepted) → `scoreAttempt` → `applyLuEvidence` per affected LU → `applyAttemptToDebt` → `computeReadinessSnapshot` (when any response was answered) → write facts and derived state. Any failure rolls everything back. Retention, mastery, schedule, debt and readiness are never partially updated.

### 3.3 Day ledger (DEBT-01, Q-33, A-01)

The local date is computed from the **server clock** and the student's stored timezone. Before a command does anything else, under the journey lock:

1. Every earlier, unclosed day is closed in order with `closeDebtDay`, using that day's stored required-assessment snapshot. A day with no snapshot (no request that day) gets one from `requiredAssessmentFor` on the current state: nothing happened on that day, so the current state *is* its start-of-day state.
2. Today is opened: if it has no ledger row, `requiredAssessmentFor` is evaluated now, before any of today's events, and stored.

Each local day is therefore opened once, before any of its attempts, which is exactly the start-of-day rule of DEBT-01.

### 3.4 Idempotency

- Submitting a quiz is keyed by the quiz id. A repeated submission with the same answers returns the stored result; different answers are rejected with `409`.
- Logging learning requires an `Idempotency-Key` header, unique per student. A repeat with the same body returns the stored session; a different body is rejected with `409`.
- Concurrent duplicates are safe because the journey lock serializes them; the second sees the first's committed fact.

### 3.5 Replay verification (TECHNICAL_ARCHITECTURE §3.5, §4.5)

The API contains a replay function that rebuilds a journey's derived state from its facts and the reference data, using the same core calls, and compares it with the stored state (exact JSON equality). It is exercised by integration tests. Replaying under a **new** engine or parameter version (`model_version_change`, decision C) is not built yet and is a release blocker for the first version bump.

## 4. Rationale

- One language end to end, and the core is imported directly (D-22 §rationale).
- Fastify gives schema validation and structured logging (pino) built in. Kysely gives typed SQL with explicit transactions and row locks, which the processing model depends on.
- A per-student row lock is the simplest correct serialization for an append-only, per-student event stream. It needs no queue.
- Lazy day closing needs no scheduler and stays deterministic.
- Cloud Run + Cloud SQL run a standard container and standard PostgreSQL, so the application is portable.

## 5. Consequences

- `core/` keeps no runtime dependencies. Dependencies live in `apps/*` and `packages/*`.
- A Cloud Run service autoscaling past the database's connection limit is a real risk: `max instances × pool size` must stay below it.
- An engine or parameter version change needs the replay-under-new-version procedure before it can ship (§3.5).
- Rejected alternatives: SQLite or local-only storage (not multi-user, not durable in the required sense); microservices or Kubernetes (TECHNICAL_ARCHITECTURE §9); an ORM with weak row-lock support.
