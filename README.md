# MARS

MARS helps students **retain** what they learn and turns demonstrated knowledge into an honest measure of **exam readiness**. Its core belief: *learning activity is not evidence of knowledge.* Logging study time never raises readiness; only scored assessment evidence does.

This repository contains the first release candidate: a deterministic domain core, and a multi-user web application around it for one exam (GATE CSE, development subset).

## What works today

A student can:

1. sign in (managed OIDC, or a development sign-in when the server runs in dev mode) and register their timezone,
2. start a GATE CSE exam journey,
3. log a learning session by choosing official syllabus topics and the curated learning units they covered,
4. receive the required review quiz when units fall due (Day 1, 3, 7, 21 ladder, adapted by evidence),
5. submit answers, which the server scores. Retention, mastery, the review schedule, revision debt and readiness all update in one database transaction,
6. see the result, the next review dates, readiness by chapter, and the next action on the dashboard,
7. get locked out of new logging after three missed required quizzes, and unlock it with a qualifying quiz.

## Architecture

A TypeScript modular monolith ([D-09](docs/DECISION_RECORDS/D-09_TECH_STACK.md)):

```
core/                 @mars/core: pure, dependency-free domain rules (retention, scheduling, mastery,
                      importance, readiness, scoring, debt). No I/O, no clock, no randomness. 393 tests.
packages/contracts/   HTTP schemas shared by API (runtime validation) and web (types).
apps/api/             Fastify API, PostgreSQL via Kysely, forward-only SQL migrations, OIDC verification.
apps/web/             React + Vite single-page app, served by the API from the same origin.
docs/                 Product specification, domain model, architecture and decision records (authoritative).
```

How a quiz submission is processed (D-09 §3.2):

```
HTTP → verify token → validate body (closed schemas) → BEGIN
  → lock the student's journey row (one student's commands apply one at a time)
  → close past local days in order, open today (start-of-day required assessment)
  → score from the server's answer keys (client correctness is never accepted)
  → @mars/core: scoreAttempt → applyLuEvidence per unit (retention → mastery → schedule/exit)
                → applyAttemptToDebt → computeReadinessSnapshot
  → write append-only facts and versioned derived state → COMMIT
```

Facts are append-only (database triggers). Every derived record stores the parameter-set and engine versions. A replay verifier rebuilds a journey's state from its facts and compares it with what is stored.

## Verification

`npm run check` builds, typechecks and tests every workspace. API tests run against a **real PostgreSQL server**: an embedded server locally, a service container in CI. They cover:

- the end-to-end journey, with stored state compared against direct core calls,
- replay equality, including detection of tampered state,
- isolation between students,
- concurrent duplicate requests applied exactly once,
- an injected failure mid-transaction leaving no trace,
- append-only enforcement,
- missed days → debt → lock → unlock,
- the local-midnight boundary,
- Day 0 rules,
- exited units never returning to review.

## Status and limitations

This is a release candidate, **not a launched product**.

- **Not deployed.** The Cloud Run + Cloud SQL runbook is in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). It needs a cloud project, an OIDC tenant and a first verified run.
- **Content is for development only.** The syllabus subset still has to be checked against the official GATE document, and the questions are original practice questions, never PYQs. Without official exam-level questions, mastery tops out at L2 and no unit can exit the review cycle.
- **External users are blocked on privacy decisions:** retention, export and deletion ([D-18](docs/DECISION_RECORDS/D-18_AUTHENTICATION_AND_PRIVACY.md)).
- **No load testing has been done**, so no capacity is claimed.
- **Deliberately out of scope for this release** ([D-27](docs/DECISION_RECORDS/D-27_FIRST_RELEASE_SCOPE.md) §3): General Daily Learning, baseline, extension and Topic Focus quizzes, retries, recovery interventions, prerequisites, notifications and AI structuring.

## Running locally

See [docs/DEPLOYMENT.md §8](docs/DEPLOYMENT.md). In short: `npm ci && npm run check`. Then point `DATABASE_URL` at a PostgreSQL database, run `npm run migrate -w apps/api` and `npm run ingest -w apps/api`, and start the API in dev mode with `NODE_ENV=development AUTH_MODE=dev` set explicitly (both are required; the server never assumes development or dev sign-in).
