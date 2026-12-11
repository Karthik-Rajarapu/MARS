# MARS — Technical Architecture (V1 foundation)

> Status: Authoritative for **boundaries, responsibilities and data flow**. The application stack, persistence, processing model and hosting are decided in [D-09](DECISION_RECORDS/D-09_TECH_STACK.md); the LLM provider is not chosen. Every technology choice must respect this document.
> Interface signatures below are **conceptual** (pseudo-types), not APIs.

---

## 1. Architectural drivers

1. **Deterministic core.** Scores, schedules, states and thresholds must be reproducible and testable in isolation.
2. **Evidence integrity.** Facts are append-only. Derived state is recomputable from facts.
3. **AI is a proposer.** AI outputs pass through a validation boundary before affecting anything.
4. **Official truth is sourced.** Reference data carries provenance.
5. **Explainability.** Every derived value can produce its own "why."
6. **Small and modular.** A modular monolith with strict internal boundaries is the assumed starting shape. [A-11] Distribution is not a V1 goal.

---

## 2. Module map (bounded contexts)

```
                        ┌───────────────────────────┐
                        │   Presentation / Clients  │  (dashboard, flows; no business rules)
                        └─────────────┬─────────────┘
                                      │ application services (use cases)
┌─────────────────────────────────────┼──────────────────────────────────────────┐
│                                     ▼                                          │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  ┌──────────────────┐    │
│  │ Exam Catalog │  │   Learning   │  │  Knowledge   │  │  Question Bank   │    │
│  │ (reference)  │  │   Intake     │  │  (LUs+graph) │  │  (reference)     │    │
│  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘  └────────┬─────────┘    │
│         │                 │                 │                   │              │
│         ▼                 ▼                 ▼                   ▼              │
│  ┌───────────────────────────────────────────────────────────────────────┐     │
│  │                 DETERMINISTIC CORE (pure domain logic)                │     │
│  │  Assessment · Retention · Mastery · Scheduling · Revision Debt ·     │     │
│  │  Quiz Selection · Readiness · Recovery/Intervention · Prerequisite   │     │
│  │  Evaluation                                                          │     │
│  └───────────────────────────────────────────────────────────────────────┘     │
│         ▲                                                                      │
│  ┌──────┴────────┐   ┌───────────────┐   ┌──────────────────┐                  │
│  │  AI Gateway   │   │ Notifications │   │ Explanation      │                  │
│  │ (proposals)   │   │ (nudges)      │   │ (text rendering) │                  │
│  └───────────────┘   └───────────────┘   └──────────────────┘                  │
└────────────────────────────────────────────────────────────────────────────────┘
```

| Module | Owns | Must not |
|---|---|---|
| **Exam Catalog** | Exam, Syllabus versions, Chapter, SyllabusTopic, official weightage, PYQ distribution, active-version pointer | Accept unvalidated AI syllabus content |
| **Learning Intake** | LearningSession, intake validation, lock check (via Revision Debt) | Change readiness or derived state directly |
| **Knowledge** | LearningUnit, LU↔topic mappings, KnowledgeRelationship, structure versions, lineage | Let students write structure. Apply AI output without validation. |
| **Question Bank** | Question, QuestionSource, PYQ labeling, difficulty (source / AI-refined / calibrated), duration estimates | Label a PYQ without a verified official source. Serve AI-generated questions to Exam Prep. |
| **Assessment** | Quiz, QuizAttempt, QuizResponse, scoring, qualifying status | Accept edits after submission |
| **Retention** | RetentionState model | Read confidence or logging as upward evidence |
| **Mastery** | MasteryState, level progression, L4 clearance | Grant clearance from a single response |
| **Scheduling** | RevisionSchedule, 30/70 blend, ladder, exit evaluation | Drop missed items. Resurface exited LUs. |
| **Revision Debt** | Debt items, lock state | Apply to GDL |
| **Quiz Selection** | The selection pipeline and selection reasons | Call AI at selection time. Exceed time ceilings. |
| **Readiness** | Chapter importance, chapter/overall readiness, ReadinessSnapshot | Increase readiness without assessment evidence |
| **Recovery** | Low-score intervention choice | Delegate the choice to AI |
| **AI Gateway** | Prompting, schema parsing, AIProposal storage, provenance, retries | Write domain entities directly |
| **Explanation** | Turning computed values plus reasons into student-facing text (templates, optionally AI phrasing) | Compute or alter values |
| **Notifications** | Nudge generation from state (debt, due, celebrations) | Contain business rules beyond reading state |

**Dependency rule:** the deterministic core depends on nothing outward: no AI, no I/O, no clock, no persistence. Everything it needs is passed in. Outer modules call the core, and the core never calls them.

---

## 3. Deterministic core requirements

1. **Pure functions.** Core computations have the form `f(facts, reference data, parameters, now) → result + reasons`, where `now` is present only for time-dependent computations (readiness has none, D-04).
2. **Injected clock.** Wherever a computation depends on time, `now` and the user's timezone are inputs. No hidden system-time reads. Readiness has no clock input at all (D-04). "Day" boundaries are computed in the user's local timezone [A-01].
3. **Versioned parameters.** Thresholds, weights, ladder steps and limits live in a versioned `ParameterSet`. Every derived record stores the parameter-set version and the model/engine version that produced it. These are two separate identifiers:
   - `parameterSetVersion` names the **numbers** (the ParameterSet).
   - `engineVersion` names the **rules and formulas**. It is a single constant, `ENGINE_VERSION` in `core/src/version.ts`, with a change history.
   Every core result and snapshot carries both: retention, mastery and schedule updates, the evidence pipeline and re-entry, scoring, debt, importance, readiness snapshots and each chapter entry. Any change to derived results for the same facts and parameters bumps `ENGINE_VERSION` in the same commit. The golden replay fixtures record the version they were derived for, so an unbumped change fails them. Stored state moves to a new version through `model_version_change` (decision C).
4. **Reasons as data.** Every result returns structured reason codes (e.g. `DUE_DAY7`, `CONFIDENCE_MISMATCH`, `DECAY_SINCE_LAST_QUIZ`). The Explanation module renders them into text.
5. **Reproducibility.** Replaying the same facts with the same parameter set and clock yields identical results. This is a test requirement.
6. **Determinism of selection.** Any tie-breaking or sampling in Quiz Selection uses a seeded, recorded procedure, so a quiz can be reproduced.

Core named parameters (registry). Values and rationale for model parameters live in the decision records (`docs/DECISION_RECORDS/`). *TBD* values must be set by a decision record before the rule is implemented:

| Parameter | Value | Rule |
|---|---|---|
| `QUALIFYING_SCORE` | 0.35 | CMP-02 |
| `DEBT_LOCK_THRESHOLD` | 3 | DEBT-04 |
| `MAX_PRIMARY_DURATION_MIN` | 20 | TIME-02 |
| `TARGET_DURATION_MIN` | 15 | TIME-01 |
| `MAX_QUIZ_QUESTIONS` | 16 (interim selection `qs-3`; applied by the API's selection, not the core) | D-26 §3, Q-50 |
| `REVISION_LADDER_DAYS` | [1, 3, 7, 21] | SCH-01 |
| `SCHEDULE_WEIGHT_RAW` / `_ADAPTIVE` | 0.30 / 0.70 | SCH-02 |
| `MIN_CYCLE_DAYS` | 21 | EXIT-01 |
| `CALIBRATION_MODE` | true (V1) | SCH-07, D-02 C5a |
| `L4_CLEARANCE_CRITERIA` | N_MIN 3, θ 0.70, no baseline; no distinct-days condition (Q-43) ([D-03](DECISION_RECORDS/D-03_MASTERY_MODEL.md)) | MAS-04 |
| `PREREQ_WEAK_THRESHOLD` | TBD | PRQ-02 |
| `BASELINE_EVIDENCE_WEIGHT` | 0.5 ([D-03](DECISION_RECORDS/D-03_MASTERY_MODEL.md)) | BASE-02 |
| `PYQ_SUFFICIENCY` | ≥ 3 qualifying years, mapping ≥ 0.80 ([D-05](DECISION_RECORDS/D-05_CHAPTER_IMPORTANCE.md)) | RDY-05 |
| `MAX_IMMEDIATE_RETRIES` | TBD | REC-02 |
| `REPEATED_FAILURE_COUNT` | TBD | REC-03 |
| `MAX_OVERDUE_TOLERANCE_DAYS` | TBD | FOC-02 |
| `DIFFICULTY_CALIBRATION_MIN_N` | TBD | DIF-02 |
| `MOCK_READINESS_THRESHOLD` | TBD (D-06) | RDY-08 |
| `L4_DIFFICULTY_CUTOFF` | TBD (with D-10). Interim: official PYQ marks decide, 1 → L3, 2 → L4 (Q-38) | DIF-03 |
| Retention / interval / mastery / readiness / importance parameters | see records | [D-01](DECISION_RECORDS/D-01_RETENTION_MODEL.md) … [D-05](DECISION_RECORDS/D-05_CHAPTER_IMPORTANCE.md) §13 |

---

## 4. Data-flow principles

1. **Facts in, state derived.** Student actions create *facts* (LearningSession, QuizAttempt, QuizResponse). Derived state is computed from facts and never hand-edited.
2. **Append-only facts.** Submitted facts are immutable. Corrections are new facts, never overwrites.
3. **Domain events** connect modules. Illustrative events:
   - `LearningLogged` → Knowledge (structuring), Scheduling (anchor), Prerequisite evaluation
   - `LearningStructured` / `StructureProposalRejected`
   - `AttemptSubmitted` → Retention → Mastery → Scheduling (incl. exit) → Revision Debt → Readiness → Explanation/Post-quiz
   - `AttemptAbandoned` → answered responses applied as evidence for every attempt kind (CMP-05, EXT-04). The attempt never qualifies. Debt is evaluated at day end.
   - `DayClosed(user, localDate)` → Revision Debt (create items), abandoned-extension closure (evidence from answered responses). **No readiness recompute.**
   - `SyllabusActivated` → Knowledge (inactivate LUs), Scheduling, Readiness (structural recompute)
   - `ModelVersionActivated` → replay stored evidence under the new ParameterSet, then a Readiness `model_version_change` snapshot
   - `QuestionBankUpdated` (e.g. new PYQs) → Question Bank and importance inputs only. **No readiness snapshot.** The effect appears at the next assessment.
   - `LearningUnitExited` (emitted by the same event processing that applies the exit, D-23 §2), `ReentryConfirmed` → Scheduling and Mastery start a new cycle (D-23 §3), `DebtLockEngaged`, `DebtLockReleased`
4. **Ordered evidence processing.** For one user, evidence is applied in submission order. Processing is idempotent (safe re-delivery).
5. **Recomputability.** Any derived state for a user can be rebuilt from their facts plus the reference data plus the parameter set. This supports parameter changes, bug fixes and audits.
6. **Readiness gate.** The Readiness module produces a snapshot only for triggers `assessment`, `syllabus_change` or `model_version_change`. An `assessment` snapshot may change only the chapters touched by that assessment (RDY-06, D-04). This is enforced in code, not by convention.
7. **Reference data separation.** Exam Catalog and Question Bank are read-mostly and ingested through controlled pipelines. Student flows never write them.

---

## 5. Major interfaces (conceptual)

```text
# Learning Intake
logLearning(user, sessionInput, now) -> LearningSession | LockedError
  precondition: RevisionDebt.isLocked(user) == false (for exam_prep)

# Knowledge (application layer, uses AI Gateway)
structureSession(session) -> AIProposal[]            # async, retriable
applyStructure(proposal, validation) -> KnowledgeChange | Rejection
offerTopicChoices(session) -> BoundedChoice           # when ambiguous

# Prerequisite evaluation (core)
evaluatePrerequisites(targetLU, graph, evidenceState) -> PrereqAdvice[]   # never blocking

# Quiz Selection (core)
buildQuiz(user, kind, focus?, timeBudget, state, bank, graph, catalog, params, now, seed)
  -> QuizPlan { questions[], reasons[], estDuration, extensionSuggested: bool }

# Assessment (core); CMP-01…05
scoreAttempt({ status, questions[pointsPossible, answer?] }, params)
  -> { score, qualifying, completed, lowScoreRecovery, evidenceQuestionIds }
  # score over every presented question; abandoned never qualifies; earned points carry no negative marking

# Evidence application (core); per LU, order D-01 → D-03 → D-02 (DR D-23 §2)
applyEvidence(attempt, priorStates, params, now)
  -> { retention', mastery', schedule', exits[], reasons[] }
  invariant: an LU that exits on this event leaves with schedule' exited and no due date
reenterCycle(priorStates, confirmedOn, params)            # student-confirmed only (EXIT-04, DR D-23 §3)
  -> { schedule' (new cycle), mastery' (initial), retention (unchanged) }

# Revision Debt (core); DEBT-01…09
requiredAssessmentFor(examPrepSchedulesAtStartOfDay, localDate) -> { dueLuIds } | null
applyAttemptToDebt(debtState, { kind, on, issuedFor, score }, params) -> DebtState' + transitions
  # clears exactly the target it was issued for (A-15); releases the lock only for unlock-capable kinds (DEBT-05)
closeDebtDay(debtState, localDate, requiredAssessment, params) -> DebtState' + transitions   # days close in order
canLogLearning(debtState, domain) -> bool               # the lock blocks Exam Prep logging only (DEBT-08)

# Readiness (core)
computeReadiness(states, catalog, params, trigger, previousSnapshot) -> ReadinessSnapshot
  invariant: trigger ∈ {assessment, syllabus_change, model_version_change}; assessment touches only its chapters
  no clock input: readiness never changes because time passes (D-04, C-01)

# Recovery (core)
chooseIntervention(attemptHistory, graph, states, params) -> Intervention[]

# AI Gateway
propose(taskType, input, schema) -> AIProposal { output?, provenance, status }

# Explanation
explain(reasonCodes, values, locale) -> Text           # may use AI phrasing; cannot alter values
```

---

## 6. AI integration pattern

- All AI calls go through the **AI Gateway**. No other module talks to a model provider.
- The Gateway returns **schema-validated** proposals with provenance and stores every call as an `AIProposal`.
- Owning modules (Knowledge, Exam Catalog, Question Bank) run **domain validation** and decide accept, reject or bounded choice.
- AI calls are **asynchronous relative to fact creation**. Logging succeeds without AI (graceful degradation).
- Prompts and templates are versioned artifacts. A model or prompt change is a versioned change.
- The Quiz Selection, Scoring, Retention, Mastery, Scheduling, Debt and Readiness modules have **no AI dependency at all**.

Full rules: [AI_BOUNDARIES](AI_BOUNDARIES.md).

---

## 7. Testing strategy

| Layer | Required tests |
|---|---|
| Deterministic core | Unit tests per rule ID. Property tests for invariants (readiness never rises without an assessment trigger, no exit before Day 21, a single L4 response never clears, debt lock/unlock transitions). Golden replay tests for reproducibility: committed fixtures in `core/test/fixtures/` with hand-derived expectations, compared within 1e-9 for continuous values and exactly for dates, statuses and reason codes (D-22). |
| Quiz Selection | Fixture banks covering scarcity (smaller quiz, no padding), the time ceiling, EXT-03 repetition rules, exited-LU exclusion, PYQ labeling integrity. |
| AI boundary | Validation tests with malformed, hallucinated (non-existent topic) and adversarial outputs. AI-unavailable degradation tests. |
| Integration | Event flows: `AttemptSubmitted` end-to-end, `DayClosed` debt creation, `SyllabusActivated`. |

Time-dependent tests use the injected clock and never real time.

---

## 8. Cross-cutting concerns (deferred specifics)

| Concern | V1 position |
|---|---|
| Stack, persistence, hosting | Decided in [D-09](DECISION_RECORDS/D-09_TECH_STACK.md): one transaction per command, a per-student journey lock for ordered processing, append-only facts and replay verification. |
| Identity and privacy | Authentication decided (managed OIDC, [D-18](DECISION_RECORDS/D-18_AUTHENTICATION_AND_PRIVACY.md)). Privacy, retention, export and deletion are open and block external users. Student learning data is personal data. |
| Question bank content and licensing | Deferred [D-10]. Ingestion must preserve source type and PYQ provenance. |
| Notifications delivery | Deferred [D-08]. |
| Observability | Log reason codes and parameter versions for every derived change. |
| Multi-exam | Out of scope [D-17]. Do not add journey-level abstractions for it beyond `ExamJourney`. |

---

## 9. Architectural non-goals (V1)

- Microservices or distributed deployment.
- LLM-driven agents that take actions.
- AI-generated question pipelines for Exam Prep.
- Complex syllabus version diffing.
- Real-time collaborative or social features.
- Hosting learning content.
