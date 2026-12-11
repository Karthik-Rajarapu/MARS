# MARS — Domain Model (V1)

> Status: Authoritative for concepts, ownership and invariants. It is **technology-agnostic**: no storage schema is implied. Field lists are conceptual, and names become code identifiers.
> Rule IDs refer to [FUNCTIONAL_SPEC](FUNCTIONAL_SPEC.md).

---

## 1. Overview

```
User ──1:1(active)── ExamJourney ──► Exam ──► Syllabus(active version) ──► Chapter ──► SyllabusTopic
  │                                                                                   ▲
  │                                                                                   │ maps to (n:m)
  ├──► LearningSession ──(reinforces/creates)──► LearningUnit ◄──KnowledgeRelationship──► LearningUnit
  │                                                  │
  │                                                  ├── RetentionState (per user × LU)
  │                                                  ├── MasteryState   (per user × LU)
  │                                                  └── RevisionSchedule (per user × LU)
  │
  ├──► Quiz ──► QuizAttempt ──► QuizResponse ──► Question ──► QuestionSource
  │                                  │
  │                                  └──(evidence)──► Retention/Mastery/Schedule/Readiness
  ├──► RevisionDebt
  └──► ReadinessSnapshot (immutable, per recomputation)
```

### Three kinds of data

| Kind | Examples | Rule |
|---|---|---|
| **Reference / official** | Exam, Syllabus, Chapter, SyllabusTopic, Question, QuestionSource | Comes from official or trusted sources. Never invented. |
| **Facts / evidence** | LearningSession, QuizAttempt, QuizResponse | Append-only once finalized. Never edited to change outcomes. |
| **Derived state** | RetentionState, MasteryState, RevisionSchedule, RevisionDebt, ReadinessSnapshot | Computed deterministically from facts plus a parameter version. Reproducible. |

AI proposals (mappings, LU structuring, prerequisites, difficulty refinements) are stored separately as **AIProposal** records with provenance. They affect domain data only after validation (see [AI_BOUNDARIES](AI_BOUNDARIES.md)).

---

## 2. Entities

### User
The student. V1 has a single role.
- **Key attributes:** id, timezone (defines the "day", [A-01]), notification preferences, GDL Focus Level.
- **Invariants:** at most one `ExamJourney` with status `active` (MODE-02).

### Exam *(reference)*
A specific exam defined by an official exam authority.
- **Key attributes:** id, name, conducting authority, official source references, active syllabus version pointer, official structure (sections, marks and question patterns where officially available).
- **Invariants:** official structure fields come only from official sources, with provenance.

*Supporting entity:* **ExamJourney**. The student's preparation for one exam: user, exam, attempt date, start date, status (`active` | `ended` | `archived`), baseline status. Lifecycle details [D-11].

### Syllabus *(reference)*
One version of an exam's official syllabus.
- **Key attributes:** exam, version label, effective date, source document reference, status (`active` | `superseded`).
- **Invariants:** exactly one `active` version per exam (SYL-04). Content is never AI-invented. AI-parsed structure must be validated before activation. Activation is **rejected** if any of the version's active chapters has no active SyllabusTopic (Chapter invariant, audit Q-19).

### Chapter *(reference)*
An official grouping in a syllabus version. It is the **primary reporting unit**.
- **Key attributes:** syllabus version, first-appeared syllabus version (to detect chapters too new for PYQ history, D-05 §3.3), title, order, `official_share` (official weightage, if available), `pyq_share` (derived from the PYQ distribution), derived `importance` (RDY-05).
- **Invariants:** belongs to exactly one syllabus version. A student cannot create chapters. Every active chapter has **at least one active SyllabusTopic** in the same syllabus version. This is enforced at three points:
  - **Activation:** a syllabus version that violates it cannot be activated (SYL-01).
  - **Catalog mutation:** a change to an active syllabus that would violate it is rejected (SYL-01).
  - **Readiness (defensive guard):** if invalid data reaches readiness anyway, the calculation is rejected with `CATALOG_CHAPTER_WITHOUT_TOPICS` and no new snapshot is produced. The chapter is never omitted, no topic weights are invented, and nothing divides by zero (D-04 §5, D-05 §5, audit Q-15, Q-19).

*Supporting entity:* **SyllabusTopic** [A-04]. The finest official unit inside a chapter: chapter, title, official text, optional weightage, first-appeared syllabus version (to detect topics too new for PYQ history, D-05 §3.5). LUs map to SyllabusTopics, and chapters aggregate through them.

### LearningUnit (LU) *(canonical knowledge)*
MARS's internal unit of knowledge the student has learned. **It is not a chapter.**
- **Key attributes:** id, title and description (canonical), domain (`exam_prep` | `gdl`), mapped SyllabusTopics (n:m, empty for GDL), status (`active` | `inactive` | `merged` | `split`), lineage (`derived_from` for merges and splits), structure version.
- **Scope:** LU *definitions* are canonical, shared knowledge structure. Per-student state lives in RetentionState, MasteryState and RevisionSchedule. *(Whether LU definitions are shared across students or per student is an implementation decision. Architecture assumes they may be shared, [A-10].)*
- **Invariants:**
  - an `exam_prep` LU maps to ≥ 1 active SyllabusTopic, or becomes `inactive` (SYL-03),
  - the student never edits LUs directly (LOG-03),
  - merges and splits preserve evidence lineage. Evidence is never orphaned.

### LearningSession *(fact)*
One logged learning event.
- **Key attributes:** user, timestamp, domain, selected SyllabusTopics, optional what was learned (text) and source (Q-48), perceived difficulty, learning depth, optional confidence, notes/tags, optional time spent, resulting LU links (after structuring), structuring status (`pending` | `structured` | `needs_student_choice` | `rejected`).
- **Invariants:**
  - cannot be created for `exam_prep` while the debt lock is active (LOG-05),
  - never changes displayed readiness (LOG-04),
  - a structured session that creates an LU, or reinforces an LU that never had a cycle, starts one (sets the Day-0 anchor),
  - a session that re-logs or reinforces an **exited** LU never starts a new cycle and never re-activates its schedule. Only the student-confirmed re-entry transition does (EXIT-02, EXIT-04, D-23 §4, audit Q-31).

### KnowledgeRelationship
A directed relationship between LUs.
- **Key attributes:** from LU, to LU, type (V1: `prerequisite_of`), criticality (`critical` | `non_critical`), status (`proposed` | `accepted` | `rejected`), provenance.
- **Invariants:** the prerequisite graph is acyclic. Only `accepted` relationships affect recommendations.

### Question *(reference)*
An assessable item.
- **Key attributes:** id, stem, answer spec (auto-scorable, [A-03]), mapped SyllabusTopics / LUs, mastery level (L1–L4), difficulty (source value, AI refinement, calibrated global value — stored separately), estimated duration, question type, `is_official_pyq`, PYQ metadata (exam, year, paper, and the paper's **exact calendar exam date**, required; it is compared with syllabus effective dates for D-05 newness and the post-introduction window: a paper on the effective date counts, a paper before it does not; audit Q-14, Q-17) when applicable, source reference, status.
- **Invariants:**
  - `is_official_pyq = true` only when backed by a verified official QuestionSource. **Never set by AI** (QS-02, QS-03),
  - AI-generated content is never labeled PYQ and is excluded from V1 Exam Prep quizzes (QS-05),
  - global difficulty changes only through aggregate calibration (DIF-02).

### QuestionSource *(reference)*
Where questions come from.
- **Key attributes:** id, type (`official_pyq` | `trusted_database` | `practice_material`), name, authority / publisher, trust status, licensing notes [D-10].
- **Invariants:** the type determines signal strength (QS-01). Only `official_pyq` sources can produce PYQs.

### Quiz
A planned assessment produced by the selection engine.
- **Key attributes:** id, user, kind (`baseline` | `primary_recommended` | `primary_topic_focus` | `extension` | `retry` | `debt_clearing` | `post_log` | `manual_revision` | `gdl`), date, ordered questions with a **selection reason each** (QZ-04), estimated duration, selection engine version and parameter version, focus target (Topic Focus only).
- **Invariants:**
  - a primary quiz's estimated duration is ≤ `MAX_PRIMARY_DURATION_MIN` (TIME-02),
  - a quiz built by interim selection holds at most `MAX_QUIZ_QUESTIONS` (16) questions (D-26, audit Q-50),
  - an extension never repeats the same (concept, difficulty, type) as the same day's primary quiz (EXT-03),
  - never includes exited LUs, except `manual_revision`,
  - never includes AI-generated questions in Exam Prep (QS-05).

### QuizAttempt *(fact)*
A student's attempt at a quiz.
- **Key attributes:** quiz, started/submitted timestamps, status (`in_progress` | `submitted` | `abandoned`), score (CMP-01), `qualifying` (score ≥ 35%), which debt item it cleared (if any).
- **Invariants:**
  - evidence = the answered responses of `submitted` **and** `abandoned` attempts. Unanswered questions produce none (CMP-05, EXT-04),
  - an `abandoned` attempt is never completed or qualifying,
  - `qualifying` is derived from the score and never set manually,
  - immutable once submitted.

### QuizResponse *(fact)*
One answer within an attempt.
- **Key attributes:** attempt, question, answer given, correctness / points, response time, optional per-question confidence.
- **Invariants:** immutable once the attempt is submitted. It is the atomic unit of evidence.

### RetentionState *(derived; per user × LU)*
- **Key attributes:** half-life `H` (days), demonstrated retention `D` (0–1, displayed), cumulative evidence weight, last assessed at, last evidence reference, model version, `frozen_at_exit` flag. Internal predicted recall `R(t)` is computed, not stored.
- **Invariants:**
  - computed only from evidence plus elapsed time (RET-01). Never from logging, confidence or AI,
  - frozen for exited LUs until new manual-revision evidence arrives (EXIT-02),
  - model: [DR D-01](DECISION_RECORDS/D-01_RETENTION_MODEL.md). Scheduling: [DR D-02](DECISION_RECORDS/D-02_ADAPTIVE_INTERVAL.md),
  - reproducible by replaying evidence.

### MasteryState *(derived; per user × LU)*
- **Key attributes:** current level (L0–L4), per-level evidence counts and accuracy, L4 clearance flag and date, date of the last advancement (Q-45), model version. A confirmed re-entry resets it to the initial state (L0, no evidence windows) for the new cycle (EXIT-04, D-23 §3).
- **Invariants:** progression requires sufficient evidence (MAS-02) and is at most +1 level per local day (Q-45). It can regress (MAS-03), but only on evidence of decline in that event, and regression is evaluated before advancement (D-03 §3.4). L4 clearance is never granted from one response (MAS-04). Model: [DR D-03](DECISION_RECORDS/D-03_MASTERY_MODEL.md).

### RevisionSchedule *(derived; per user × LU)*
- **Key attributes:** cycle anchor (Day 0), cycle number (1 for the first cycle, +1 per confirmed re-entry), ladder stage, next due date, **scheduled interval** `I_sched` (the interval D-02 computed at the last interval-computing assessment), raw interval, adaptive interval, blended interval, reason, status (`active` | `exited` | `inactive`), exit date.
- **Invariants:**
  - `next_interval = w_raw × raw + w_adaptive × adaptive` with versioned weights (SCH-02, [DR D-02](DECISION_RECORDS/D-02_ADAPTIVE_INTERVAL.md)),
  - `exited` only when EXIT-01 holds. It becomes `exited` on the same event that meets EXIT-01, with no next due date and no scheduled interval (D-23 §2),
  - `exited` → `active` only through a student-confirmed re-entry, which starts a new cycle (EXIT-04). Neither evidence, re-logged learning nor a recommendation does it (D-23 §4),
  - the scheduled interval is kept separate from the next due date: C3, C6 and C7 move the date without redefining the interval (D-23 §1, audit Q-28),
  - in calibration mode, during each cycle, `next due ≤` the next uncovered D1/D3/D7/D21 checkpoint of that cycle (SCH-07),
  - a missed due date moves forward and is never dropped (SCH-03).

### RevisionDebt *(derived; per user, Exam Prep only)*
- **Key attributes:** outstanding debt items (each has a date and the due LUs it represented), count, lock state (`unlocked` | `locked`), last lock/unlock event.
- **Invariants:**
  - one item = one unfinished required assessment (DEBT-01). Whether a day has a required assessment is decided from the schedules at the start of the local day. New learning that is not yet due never makes Day 0 required (audit Q-33). An item is cleared only by a qualifying attempt issued for it (DEBT-03),
  - lock and unlock follow DEBT-04/05 exactly. Only a qualifying attempt of kind `primary_recommended`, `primary_topic_focus`, `retry` or `debt_clearing` that resolves a required assessment or debt item releases the lock. `extension`, `baseline`, `post_log`, `manual_revision` and `gdl` never do,
  - GDL never contributes (DEBT-09).

### ReadinessSnapshot *(derived; immutable)*
- **Key attributes:** user, journey, syllabus version, timestamp, trigger (`assessment` | `syllabus_change` | `model_version_change`), overall readiness, per-chapter readiness with components and main weakness, chapter importance values used, input evidence references, model and parameter version.
- **Invariants:**
  - immutable. The displayed readiness is the latest snapshot,
  - a snapshot exists only for trigger `assessment`, `syllabus_change` or `model_version_change`. Displayed readiness never changes with time alone, and never directly from question-bank updates (RDY-06),
  - an `assessment` snapshot changes only the chapters touched by that assessment (D-04),
  - never triggered by a LearningSession.

---

## 3. Supporting records

| Record | Purpose |
|---|---|
| **AIProposal** | Any AI output (mapping, LU structure, prerequisite, difficulty refinement, syllabus parse). Stores the input reference, output, model/prompt version, timestamp, validation result and status (`proposed` / `accepted` / `rejected` / `superseded`). |
| **DomainEvent log** | An append-only record of facts and state transitions (see [TECHNICAL_ARCHITECTURE](TECHNICAL_ARCHITECTURE.md)). |
| **ParameterSet** | A versioned set of deterministic parameters (thresholds, weights, ladder). Every derived value records the version it used. |

---

## 4. Cross-cutting invariants

1. **Evidence is the only upward force.** Retention, mastery and readiness increase only from assessment evidence. Displayed readiness changes (in either direction) only with assessment evidence or an official syllabus-model change, never with time alone.
2. **Official truth is sourced.** Syllabus structure, official weightage and PYQ status always carry a provenance reference to an official or verified source.
3. **Derived state is reproducible.** Given the same facts, parameter set and clock, recomputation produces identical results.
4. **History is kept.** Syllabus changes, LU merges/splits and exits never delete evidence.
5. **Student inputs are bounded.** Students create LearningSessions and QuizResponses and choose among offered options. They never write derived state or reference data.
