# D-27 — First Release: Exam, Content, Interim Policies and Scope

> Status: **Decided** (2026-10-13, approved by the product owner). Records the decisions the first release needs and that no other record covers. It partly resolves D-10, D-16 and D-21 for the first release only.
> **Amended 2026-12-03** (audit Q-34, approved by the product owner): late submissions (§2, "Day of an attempt").
> **Amended 2026-12-08** (audit Q-38, Q-40, Q-41, Q-42, Q-44, approved by the product owner): official GATE CSE PYQs as interim D-10 content, General Aptitude excluded (§1); LU suggestions when logging, with optional Gemini (§3).

## 1. Exam and content (JRN-03, D-10 partial)

- The first exam is **GATE CSE (Computer Science and Information Technology)**, starting with a **subset** of the official syllabus sections.
- The syllabus fixture is transcribed from the official GATE CS syllabus. It is a development fixture until it is checked against the official document of the organising institute; that check is a launch blocker (JRN-03). No official weightage is loaded, so chapter importance uses the D-05 uniform fallback (`IMP_BASIS_UNIFORM`).
- Questions are **original questions written for MARS development**, from one source of type `practice_material` labelled as such. **None is a PYQ** and none is labelled or presented as one (QS-02, QS-03). They are levels L1 and L2 only.
- Consequence (D-03 §3.1, decision F): practice material gives no L3/L4 evidence, so mastery cannot pass L2 and **no LU can exit** on this content. `ℓ_avail = 2`, so the readiness mastery component is not penalized for the gap (D-03 §3.6). Real PYQ content, sourcing and licensing remain D-10.

**GATE CSE content (amended 2026-12-08).** The three bullets above describe the development fixture. Real content follows these interim D-10 rules:
- **PYQ sources (Q-40):** official GATE CSE papers only. One question source of type `official_pyq` per paper, named for the paper (e.g. "GATE CSE 2025, Set 1"); the question number is kept in the question id. Every answer key is checked against the official final answer key before ingestion. Single-answer MCQs only (no MSQ, no NAT) and no questions that need a figure. Use is a non-commercial demonstration. The trusted-source list and general licensing remain D-10.
- **Levels, points, durations (Q-38):** a 1-mark PYQ is L3 and a 2-mark PYQ is L4 (D-03 §4 interim rule); points = marks; duration = 120 s per mark.
- **Syllabus (JRN-03):** the GATE CSE 2027.1 syllabus version is transcribed from the GATE 2026 CS syllabus (IIT Guwahati); the product owner confirmed the GATE 2027 CS syllabus is identical, which closes the JRN-03 check for this release (FOUNDATION_AUDIT, Q-42 implementation note).
- **Scope (Q-42):** General Aptitude is excluded. Chapter importance stays uniform (`IMP_BASIS_UNIFORM`), because D-05's inputs are not ingested.
- **L1 and L2 questions (Q-44):** the source rules above apply to PYQs only. L1 and L2 questions come from MARS practice material (`practice_material`, labelled as such), as in the development fixture. New practice questions are written by the product owner, never AI-drafted (QS-05). An LU without L1 questions stays "questions coming soon" (Q-39).

## 2. Interim policies

| Item | Decision for the first release |
|---|---|
| D-16 `MAX_IMMEDIATE_RETRIES` | **0.** No immediate retry is offered. A < 35% primary quiz is evidence and clears nothing (CMP-03); if the day closes without a qualifying attempt, the required assessment becomes debt (DEBT-01). |
| D-21 learning depth | `overview` \| `working` \| `deep` (the LOG-01 example scale). It is recorded on the session and feeds no calculation. |
| Perceived difficulty (LOG-01) | `easy` \| `medium` \| `hard`. Recorded only; self-report never changes model state (PRODUCT_PRINCIPLES, CONF-02). |
| Day of an attempt | The local date on which the server receives the submission. A quiz is issued for a target on the day it was built and **belongs to that day**. If it is submitted on a later day (Q-34), its responses are still evidence (dated the submission day) and the submission is always accepted. What it resolves depends on its target: **a primary quiz** resolves no required assessment, because its target belongs to a closed day (DEBT-01), and it does not count as the new day's primary quiz ([D-26](D-26_INTERIM_QUIZ_SELECTION.md) §2); **a debt-clearing quiz** still clears the debt item it was issued for if that item is still outstanding (DEBT-03, DEBT-05), and otherwise clears nothing and is never redirected to another item (A-15). The same holds on any day for a quiz whose **stored target is missing or invalid** (malformed, or not a target its kind can be issued for): the submission is accepted and is evidence only, and every debt item and the lock stay exactly as they were. |
| Timezone | Captured at registration from the browser and validated as an IANA zone. Changing it is not supported in the first release, so local dates never move backwards. |
| Unsubmitted quizzes | Answers stay in the browser until submission. Only a submission creates an attempt and responses. A quiz that is never submitted creates no evidence and no attempt; explicit abandonment (CMP-05) is not offered yet. |
| One attempt per quiz | A quiz is submitted at most once. |

## 3. Scope

**In:** sign-in, one active GATE CSE journey (MODE-02), learning log with curated LUs suggested from the student's free text and confirmed by the student, by keyword match with an optional Gemini layer behind a flag ([D-25](D-25_LEARNING_UNIT_CATALOG.md), Q-41), day ledger and revision debt with the lock (DEBT-01…09), primary and debt-clearing quizzes ([D-26](D-26_INTERIM_QUIZ_SELECTION.md)), scoring, the D-23 evidence pipeline, readiness snapshots, a dashboard with the next action, a post-quiz summary.

**Out (deferred, not approximated):** GDL and inactive-LU evidence (D-07), baseline (D-20), Topic Focus, extension and post-log quizzes, retries (above), recovery interventions (REC-01…04; the summary says "not cleared yet"), prerequisite evaluation (PRQ), the mock-test recommendation (D-06), re-entry and manual revision UI (D-24), notifications (D-08), syllabus-change ingestion, difficulty calibration (D-13), AI structuring beyond LU suggestions (Q-41), journey ending or switching (D-11), multiple journeys (D-17), the full reason-code policy (Q-32).
