# D-25 — Curated, Versioned Learning-Unit Catalog

> Status: **Decided** (2026-10-13, approved by the product owner) for the first release.

## 1. Context

LOG-02 has AI propose which LUs a session creates or reinforces. DOMAIN_MODEL (LearningSession) starts a cycle only for a *structured* session. Without a source of LUs, logging starts no cycles and nothing is ever due. AI structuring is not part of the first release.

## 2. Decision

- MARS ships a **curated catalog of learning units** per syllabus version. LU definitions are canonical, shared structure (A-10); per-student state is separate.
- Every catalog LU is `exam_prep` and maps to ≥ 1 topic of the same syllabus version (MODE-03, DOMAIN_MODEL LearningUnit). The catalog is versioned with its syllabus version and immutable once loaded (D-09 §3.1).
- When logging, the student picks the topic(s) they studied and then **chooses among the curated LUs of those topics** (a bounded choice, LOG-03). The student cannot create LUs.
- A logged session is structured at once, deterministically:
  - an LU the student has no state for gets a new cycle anchored on the log date (Day 0, SCH-01),
  - an active LU gets the re-log rule (D-02 C7),
  - an exited LU is recorded only: no new cycle, no reactivation (EXIT-02, Q-31).
- When AI structuring arrives later, it proposes mappings onto this catalog through the AI Gateway (AI_BOUNDARIES); the catalog stays the validated target.

## 3. Consequences

- Logging works without AI (AI_BOUNDARIES §4.4).
- Merges and splits (KN-02) are not supported in the first release; a catalog change is a new catalog version.
