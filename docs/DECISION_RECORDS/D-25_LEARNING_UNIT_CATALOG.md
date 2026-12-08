# D-25 — Curated, Versioned Learning-Unit Catalog

> Status: **Decided** (2026-10-13, approved by the product owner) for the first release.
> **Amended 2026-12-08** (audit Q-39, Q-41, approved by the product owner): only LUs with L1 questions are loggable; the student describes the session in free text, MARS suggests LUs and the student confirms (§2, §3).

## 1. Context

LOG-02 has AI propose which LUs a session creates or reinforces. DOMAIN_MODEL (LearningSession) starts a cycle only for a *structured* session. Without a source of LUs, logging starts no cycles and nothing is ever due. AI structuring is not part of the first release.

## 2. Decision

- MARS ships a **curated catalog of learning units** per syllabus version. LU definitions are canonical, shared structure (A-10); per-student state is separate.
- Every catalog LU is `exam_prep` and maps to ≥ 1 topic of the same syllabus version (MODE-03, DOMAIN_MODEL LearningUnit). The catalog is versioned with its syllabus version and immutable once loaded (D-09 §3.1).
- When logging (Q-41; this replaces the original picker, where the student chose topics and then curated LUs of those topics), the student **types what they learned as free text**, MARS **suggests catalog LUs**, and the student **confirms** which ones they studied (a bounded choice, LOG-03). Only confirmed LUs are logged. The student cannot create LUs.
  - **Keyword matcher (always available).** Suggestions come from a deterministic keyword match against per-LU keywords. The keywords live in a **separate file**, not in the syllabus fixture, so they do not change the fixture's content hash or the frozen catalog.
  - **Gemini suggestions (optional).** Behind a flag, a Gemini layer may propose LUs from the free text. Each call has a timeout; on timeout, error or invalid output, the keyword matcher's suggestions are used. Its output is a proposal, validated against the catalog through the AI Gateway (AI_BOUNDARIES). **When the flag is on, the student's free text is sent to Google** ([D-18](D-18_AUTHENTICATION_AND_PRIVACY.md) §2).
- **Loggable LUs (Q-39).** An LU is loggable only if its syllabus version has at least one L1 question for it (L1 questions are MARS practice material written by the product owner, Q-44). Other LUs are shown with **"questions coming soon"** and cannot be confirmed. Reason: at level 0 an LU is quizzed only at L1 (D-26: t = level + 1), so an LU without L1 questions gets a Day-1 review that can never be built (`no_questions`). Its day becomes a debt item that can never be cleared, and because debt-clearing always takes the oldest item, it blocks the whole backlog and, at 3 items, the lock.
- A logged session is structured at once, deterministically:
  - an LU the student has no state for gets a new cycle anchored on the log date (Day 0, SCH-01),
  - an active LU gets the re-log rule (D-02 C7),
  - an exited LU is recorded only: no new cycle, no reactivation (EXIT-02, Q-31).
- When AI structuring arrives later, it proposes mappings onto this catalog through the AI Gateway (AI_BOUNDARIES); the catalog stays the validated target.

## 3. Consequences

- Logging works without AI (AI_BOUNDARIES §4.4): the keyword matcher needs no AI, and the Gemini layer always falls back to it.
- Suggestions, keywords and the Gemini layer never change readiness, schedules or mastery (LOG-04); only the student's confirmation structures a session.
- Keywords can change without a new syllabus version, so they are not part of the versioned catalog.
- Merges and splits (KN-02) are not supported in the first release; a catalog change is a new catalog version.
