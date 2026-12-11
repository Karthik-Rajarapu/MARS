# MARS — Foundation Audit

> Date: 2026-09-26. Scope: the initial population of the MARS documentation foundation.
> Purpose: record the repository state before this work, how the product definition was interpreted, every contradiction found and how it was resolved, all assumptions, all deferred decisions, and a traceability check.
> Resolutions marked ✅ were confirmed by the product owner on 2026-09-26 (§7). Deterministic models for D-01…D-05 are in [DECISION_RECORDS](DECISION_RECORDS/) (§5a).

---

## 1. Starting state

- The repository contained empty placeholder files only: `CLAUDE.md` and eight `docs/*.md` files, all 0 bytes.
- There was no application code, dependency manifest, stack decision or version control (not a git repository).
- **Consequence:** no existing decision constrained the technology stack. None was selected.

## 2. Resolution policy

When the product definition was ambiguous or self-conflicting, the resolution chosen was the one that:
1. never overstates the student's knowledge,
2. never unnecessarily blocks the student,
3. invents the least new behavior,
4. keeps deterministic decisions deterministic.

---

## 3. Contradictions and ambiguities resolved

| ID | Tension | Resolution | Where |
|---|---|---|---|
| **C-01** ✅ | "Readiness updates ONLY after completed quiz evidence" vs. readiness includes "recency/decay". | **Product decision:** displayed readiness does **not** decrease merely because time passes. It changes only after assessment evidence or an official syllabus-model change. Internal retention and scheduling decay independently. Recency enters readiness only through evidence (D-04). | RDY-04, RDY-06, D-04 |
| **C-02** | "<35% does NOT count as completed" vs. readiness updates only after "completed" evidence and "evidence over self-report". Ignoring failed attempts would hide real weakness. | Two concepts: a **submitted** attempt (always evidence) and a **qualifying** attempt (≥ 35%, clears debt). "Completed" in debt rules means qualifying. | Terminology, CMP-02/03 |
| **C-03** | "Focus Mode" names two different features: the Exam Prep topic focus and the GDL intensity. | Renamed internally to **Topic Focus** (Exam Prep) and **GDL Focus Level** (Off / Light / Focused / Intensive). | MODE-05 |
| **C-04** | Readiness includes "syllabus coverage", yet logging must not raise readiness. | Coverage = syllabus topics with **submitted assessment evidence**. Logged-only topics do not count. | RDY-03 |
| **C-05** | A "hard ceiling of 20 minutes" vs. extended quizzes. | The ceiling applies to the **primary** quiz. Longer assessment is a separate, opt-in **extension** attempt, which keeps completion semantics clean. | TIME-02/03, EXT-* |
| **C-06** ✅ | L3/L4 are defined as PYQ levels, but PYQs may be scarce and must never be fabricated. | **Product decision:** trusted non-PYQ exam-equivalent questions may provide L3/L4 evidence when official PYQs are insufficient. Provenance always distinguishes them, official PYQs remain the strongest signal, and a non-PYQ is never represented as a PYQ. Insufficiency rule and weights: D-03. | DIF-04, D-03 |
| **C-07** | Exited topics are never automatically resurfaced, yet readiness applies decay. Decay would erode readiness with no path to recover it. | An exited LU's retention is **frozen at its exit value** for readiness until new manual-revision evidence arrives. | EXIT-02 |
| **C-08** | A syllabus change alters readiness without quiz evidence. | Allowed as an explained **structural recomputation** (`syllabus_change` trigger). | RDY-06, SYL-02 |
| **C-09** | "One primary quiz per day" vs. "keep encouraging debt toward zero". | Debt-clearing quizzes (confirmed with A-05). | DEBT-06, CAD-02 |
| **C-10** | "Lock at 3 unfinished" vs. "one qualifying quiz unlocks", even if 3+ remain outstanding. | The lock is **event-based**: it engages on the increment that makes the count ≥ 3, releases on a qualifying quiz that resolves a required assessment or debt item (Q-13), and re-engages on the next increment while ≥ 3. | DEBT-04/05 |
| **C-11** | The user can "switch" to Topic Focus, but Focus Mode must "not bypass the retention algorithm". | A Topic Focus quiz replaces the day's primary quiz. Due items it does not assess stay due and carry forward with delay applied. Critically overdue items may be included. | FOC-01..03 |
| **C-12** | The baseline is "evidence", but the Day-21 cycle and exit presume logged learning. | The baseline seeds estimates at reduced weight. It does not start cycles, set anchors or count toward exit. | BASE-02/03 |
| **C-13** | A critical prerequisite should be "strongly recommended first" vs. "never unnecessarily block". | Prerequisites are **never blocking**. The only hard gate in V1 is the debt lock. | PRQ-03 |
| **C-14** | Strong topics may be tested early on prerequisite or exam-change evidence vs. exited topics are never resurfaced. | Early testing applies only to LUs **in the active cycle**. | STR-03, PRQ-05 |
| **C-15** | One LU maps to multiple chapters. Could its evidence be double-counted? | Evidence contributes to each mapped topic's chapter. Overall readiness is computed from chapter readiness weighted by chapter importance, so no LU-level summation occurs. Revisit if calibration shows distortion. | RDY-03/04 |
| **C-16** ✅ | "Extra-question performance counts as evidence" vs. "abandoning an extension has no consequence". | **Product decision:** answered responses from an abandoned extension count fully as evidence. Unanswered questions produce none. There is no penalty, and normal debt rules still apply if the primary was not completed. | EXT-04 |
| **C-17** | "Take a quiz after logging" vs. the Day-1 first review. | A post-log (Day-0) quiz is valid evidence and may qualify, but does **not** replace the Day-1 review. | CAD-03 |
| **C-18** | GDL may have quizzes, but has no PYQs and AI questions are not the fallback. There may be no question source at all. | GDL follows the normal sourcing hierarchy. When no suitable questions exist, MARS says so. The strategy is deferred (D-07). | GDL-05 |

---

## 4. Assumptions

| ID | Assumption | Rationale |
|---|---|---|
| A-01 | A "day" is the user's local calendar day. Day 0 is the date of the logged learning that anchors the cycle. | Required for the ladder, debt and cadence. |
| A-02 | Score = points earned / points possible. Negative marking is ignored when judging the 35% qualification. | Keeps completion simple and non-punitive. Exam-style marking can still inform readiness components. |
| A-03 | V1 questions are auto-scorable (objective). | Deterministic scoring. Subjective grading would need AI judgment of correctness, which crosses the AI boundary. |
| A-04 | **SyllabusTopic** is added as a supporting entity under Chapter. | The intake form asks for "syllabus topic(s)". LU mappings need an official unit finer than a chapter. |
| A-05 ✅ | **Product decision:** one debt item = one unfinished required assessment. Debt-clearing quizzes are valid. A qualifying score (≥ 35%) clears the relevant item. Below 35% gives evidence but clears nothing. Three unresolved items trigger the lock. | Confirmed 2026-09-26. The "relevant item" rule is in DEBT-03. |
| A-06 | The prerequisite graph is acyclic. | Needed for meaningful "learn X first" guidance. |
| A-07 | Weak manual revision of an exited LU leads MARS to *recommend* re-entry. The student confirms. *Refined by Q-30: the recommendation is guidance only, and confirmation without one is allowed.* | Respects "no automatic resurfacing" and student control, while evidence still updates state. |
| A-08 | Facts are append-only and derived state is recomputable by replay. | Supports explainability, parameter changes and audits. |
| A-09 | AI-generated questions are excluded from Exam Prep quizzes in V1. | "Not the core fallback" plus quality over quantity. The most conservative reading. |
| A-10 | LU *definitions* may be shared canonical structure. Per-student state is separate. | "MARS owns the canonical knowledge structure." The final choice is an implementation ADR. |
| A-11 | The starting architecture is a modular monolith with strict module boundaries. | Smallest shape that enforces the boundaries. It is not a stack choice. |
| A-12 | An extension counts as abandoned when the student leaves it or the local day closes. Its answered responses are applied at that point. | Needed to make C-16 deterministic. |
| A-13 | Only a student's **first** response to a given question counts as mastery (and PYQ/exam-level) evidence. Repeats count for retention only. | Remembering a specific answer is not mastery. Protects L4 clearance integrity (D-03). |
| A-14 | ~~A parameter-version change applies to a chapter's readiness at its next assessment.~~ **Superseded by decision C (Q-08):** a model/parameter version change triggers `model_version_change`, which recomputes readiness from stored immutable evidence. | — |
| A-15 | Every quiz states what it was issued for (a required assessment or a specific debt item). The core resolves exactly that target and never infers one (no "oldest first" logic in the core). | Makes DEBT-03's "relevant item" explicit and deterministic. |

---

## 5. Deferred decisions

| ID | Decision | Needed before |
|---|---|---|
| D-01 ✅ | Retention model → **designed**: [D-01_RETENTION_MODEL](DECISION_RECORDS/D-01_RETENTION_MODEL.md) | Retention engine implementation |
| D-02 ✅ | Adaptive interval → **designed**: [D-02_ADAPTIVE_INTERVAL](DECISION_RECORDS/D-02_ADAPTIVE_INTERVAL.md) | Scheduling implementation |
| D-03 ✅ | Mastery progression, L4 clearance, exit → **designed**: [D-03_MASTERY_MODEL](DECISION_RECORDS/D-03_MASTERY_MODEL.md) | Mastery implementation |
| D-04 ✅ | Readiness model → **designed**: [D-04_READINESS_MODEL](DECISION_RECORDS/D-04_READINESS_MODEL.md) | Readiness implementation |
| D-05 ✅ | Chapter importance and topic weights → **designed**: [D-05_CHAPTER_IMPORTANCE](DECISION_RECORDS/D-05_CHAPTER_IMPORTANCE.md) | Readiness implementation |
| D-06 | Mock-test readiness threshold | Post-quiz recommendation |
| D-07 | GDL Focus Level presets. GDL question sourcing. | GDL implementation |
| D-08 | Notification channels, cadence, caps, quiet hours | Notifications |
| D-09 ✅ | Technology stack, persistence, hosting → **decided**: [D-09_TECH_STACK](DECISION_RECORDS/D-09_TECH_STACK.md) (Fastify + React/Vite + PostgreSQL/Kysely, Cloud Run + Cloud SQL). The LLM provider is not chosen for any decision-making role. *An optional Gemini layer may suggest learning units when logging, behind a flag with a keyword fallback (Q-41).* | Any code |
| D-10 | Question bank acquisition, trusted-source list, licensing. *Interim (Q-40): real GATE CSE questions from two secondary compilations accepted by the product owner, one source per original paper named with its origin, the compilation's key used as given, single-answer MCQs without figures, non-commercial demo use; levels from official marks (Q-38) ([D-27](DECISION_RECORDS/D-27_FIRST_RELEASE_SCOPE.md) §1).* | Question Bank ingestion with real content |
| D-11 | Journey lifecycle: ending, switching, and behavior after the attempt date passes | Journey management |
| D-12 | Behavior when the attempt date falls before Day 21 for recently learned LUs | Scheduling near the exam |
| D-13 | `DIFFICULTY_CALIBRATION_MIN_N` and the calibration method | Difficulty calibration |
| D-14 | Learning-source recommendation scope and data | Recovery / recommendations |
| D-15 | Per-question time estimation model | Quiz Selection |
| D-16 | `MAX_IMMEDIATE_RETRIES`. *First release: 0, no retries ([D-27](DECISION_RECORDS/D-27_FIRST_RELEASE_SCOPE.md) §2).* | Low-score recovery |
| D-17 | Multiple concurrent exam journeys (post-V1) | V2 |
| D-18 | Authentication → **decided** (managed OIDC). Privacy, data retention, export and deletion → **open**: [D-18_AUTHENTICATION_AND_PRIVACY](DECISION_RECORDS/D-18_AUTHENTICATION_AND_PRIVACY.md) | Access by external users |
| D-19 | Syllabus versioning beyond a single active-version pointer | Only if V1 proves insufficient |
| D-20 | Baseline assessment time budget and composition | Baseline implementation |
| D-21 ✅ | Learning-depth scale values → **decided** for the first release: `overview` / `working` / `deep` ([D-27](DECISION_RECORDS/D-27_FIRST_RELEASE_SCOPE.md) §2) | Intake form |
| D-22 ✅ | Deterministic core language/runtime → **decided**: [D-22_CORE_LANGUAGE](DECISION_RECORDS/D-22_CORE_LANGUAGE.md) (TypeScript, Node 24, no runtime deps) | Core implementation |
| D-23 ✅ | Evidence application order, exit transition, scheduled interval and re-entry cycles → **decided**: [D-23_EVIDENCE_PIPELINE_AND_CYCLES](DECISION_RECORDS/D-23_EVIDENCE_PIPELINE_AND_CYCLES.md) (Q-28, Q-29, Q-30, Q-31) | Evidence pipeline implementation |
| D-24 | Re-entry recommendation policy: the threshold that makes an LU's weakness "material", and when the recommendation is shown (Q-30) | Re-entry recommendation feature |
| D-25 ✅ | Learning-unit source → **decided**: curated, versioned LU catalog with bounded student choice ([D-25_LEARNING_UNIT_CATALOG](DECISION_RECORDS/D-25_LEARNING_UNIT_CATALOG.md)) | Learning intake |
| D-26 ✅ | Interim quiz selection → **decided**: [D-26_INTERIM_QUIZ_SELECTION](DECISION_RECORDS/D-26_INTERIM_QUIZ_SELECTION.md) (`qs-2` since Q-50; was `qs-1`). The full QZ-02 model and D-15 remain open. | Quiz Selection |
| D-27 ✅ | First-release exam, content, interim policies and scope → **decided**: [D-27_FIRST_RELEASE_SCOPE](DECISION_RECORDS/D-27_FIRST_RELEASE_SCOPE.md) | First release |

`BASELINE_EVIDENCE_WEIGHT` (0.5) is now set in D-03. `READINESS_DECAY_RECOMPUTE` was removed by the C-01 decision. Remaining *TBD* parameters (`PREREQ_WEAK_THRESHOLD`, `REPEATED_FAILURE_COUNT`, `MAX_OVERDUE_TOLERANCE_DAYS`, `L4_DIFFICULTY_CUTOFF`) are listed in the parameter registry in [TECHNICAL_ARCHITECTURE](TECHNICAL_ARCHITECTURE.md) §3.

## 5a. Decision records

| Record | Model | Key parameters (provisional) |
|---|---|---|
| [D-01](DECISION_RECORDS/D-01_RETENTION_MODEL.md) | Half-life forgetting R(t) = 2^(−Δt/H) plus evidence-smoothed demonstrated retention D | R_TARGET 0.80, H0 ≈ 3.106 d (derived), G_MAX 3, G_MIN 0.5, K_PRIOR 2 |
| [D-02](DECISION_RECORDS/D-02_ADAPTIVE_INTERVAL.md) | I = round(0.3·ladder + 0.7·H·log2(1/R_TARGET)) plus ordered constraints | Ladder gaps [1,2,4,14], I_MAX 60, overconfidence target 0.85 |
| [D-03](DECISION_RECORDS/D-03_MASTERY_MODEL.md) | Per-level evidence windows, smoothed accuracy, retention gate, 2-day rule at exam level, hysteresis | θ 0.70, θ_REGRESS 0.50, N_MIN [2,2,3,3], exam-equivalent weight 0.8 |
| [D-04](DECISION_RECORDS/D-04_READINESS_MODEL.md) | Topic quality → chapter (Coverage × Quality) → importance-weighted overall. No clock input. | Weights R .30, M .25, P .20, X .15, A .10. N_FULL 3. |
| [D-22](DECISION_RECORDS/D-22_CORE_LANGUAGE.md) | Core language/runtime: TypeScript, Node 24, no runtime dependencies | — |
| [D-05](DECISION_RECORDS/D-05_CHAPTER_IMPORTANCE.md) | mean(official, PYQ), with fallbacks official → PYQ (floored) → uniform | PYQ_MIN_YEARS 3, window 10, MAPPING_MIN 0.80, FLOOR 0.5/N |
| [D-23](DECISION_RECORDS/D-23_EVIDENCE_PIPELINE_AND_CYCLES.md) | Per-LU event order D-01 → D-03 → D-02 with the exit applied on the same event. Persisted `I_sched`. Re-entry as a fresh cycle that keeps D and H. | — (no new parameters) |
| [D-09](DECISION_RECORDS/D-09_TECH_STACK.md) | Application stack and processing model: one transaction per command, per-student journey lock, day ledger, idempotency, replay verification | — |
| [D-18](DECISION_RECORDS/D-18_AUTHENTICATION_AND_PRIVACY.md) | Managed OIDC; privacy open | — |
| [D-25](DECISION_RECORDS/D-25_LEARNING_UNIT_CATALOG.md) | Curated, versioned LU catalog | — |
| [D-26](DECISION_RECORDS/D-26_INTERIM_QUIZ_SELECTION.md) | Deterministic interim selection: due LUs, next-level targeting, round-robin within 15 min and at most 16 questions (Q-50) | `qs-2` |
| [D-27](DECISION_RECORDS/D-27_FIRST_RELEASE_SCOPE.md) | GATE CSE subset, original practice questions, no retries, day-of-attempt and timezone rules, scope | `MAX_IMMEDIATE_RETRIES` 0 (first release) |

---

## 6. Traceability review (product definition → docs)

| Product rule | Captured in |
|---|---|
| MARS is not a content platform / tutor / flashcards / quiz generator / chatbot / timer | VISION §5 |
| One active exam journey. Official authority is truth. No invented syllabus. | MODE-02/03, JRN-03, AI_BOUNDARIES §3 |
| Out-of-syllabus learning → GDL with approval. GDL Focus Level. | MODE-04, GDL-* |
| Logging never raises readiness | LOG-04, RDY-06, DOMAIN invariant 1 |
| Intake fields. Time not required. Confidence optional and predictive. | LOG-01, CONF-* |
| LU ≠ chapter. n:m mapping. MARS owns structure. Bounded student choice. | KN-01..03, LOG-03 |
| Chapter-level reporting | KN-03, RDY-03, DESIGN §2 |
| Prerequisites: critical/non-critical, explain, never block, don't re-test strong | PRQ-01..05 |
| Deterministic retention. 30/70. Day 1/3/7/21. Missed → rescheduled. Min Day 21. | RET-*, SCH-01..06 |
| L1–L4. No exit on one answer. Exit after Day 21 + L4. No hidden maintenance. Manual revision. | DIF-03, MAS-*, EXIT-* |
| PYQ > trusted DB > practice. PYQs distinguishable. Never fabricate. Smaller quiz on scarcity. AI questions not the fallback. | QS-01..05 |
| Difficulty: source > AI > calibration. No single-student redefinition. | DIF-01/02 |
| Adaptive selection pipeline. Adaptive count. | QZ-01..04 |
| <15 min typical. 20 min ceiling. Ask for longer. "I have more time". | TIME-01..04 |
| Extension evidence. Repetition rules. Abandon semantics. | EXT-01..05 |
| Topic Focus preserves retention integrity | FOC-01..03 |
| 35% qualifying. Not mastery. | CMP-02..04 |
| Low-score recovery. Immediate retry. Escalation on repeated failure. | REC-01..04 |
| Debt accumulates. Lock at 3. One qualifying quiz (one that resolves a required assessment or debt item, Q-13) unlocks. Nudges toward zero. | DEBT-01..09 |
| Strong topics deprioritized. Early testing only on meaningful evidence. | STR-01..03 |
| ~3 days tolerable. Delay affects the raw component. | SCH-03/04 |
| Readiness composite, importance-weighted. Hierarchy. Visible components. Main weakness. | RDY-01..04 |
| Importance = mean(official, PYQ). Official baseline if PYQ weak. No uncertainty shown. | RDY-05 |
| Dashboard priorities | DASH-01/02 |
| Post-quiz content. Positive pressure. | POST-01/02, DESIGN §5 |
| Optional baseline. Strongly recommended. Recalibrated. Log immediately. | JRN-02, BASE-* |
| Syllabus updates. Keep history. No over-engineering. | SYL-01..04 |
| AI boundaries. Validate / provenance / reject / retry / version. | AI_BOUNDARIES §2–4, ARCH §6 |
| Twelve principles | PRODUCT_PRINCIPLES |

**Review result:** all product rules in the source definition are captured. No speculative features were added beyond those listed as assumptions (A-*) needed to make stated rules precise. All documents use the same terminology and rule IDs.

---

## 7. Questions for the product owner

### Resolved (2026-09-26)

| ID | Question | Decision |
|---|---|---|
| Q-01 | C-01: may readiness decay with time? | No. It changes only with assessment evidence or an official syllabus-model change. |
| Q-02 | C-06: may non-PYQ questions give L3/L4 evidence? | Yes, when official PYQs are insufficient. Provenance is always distinct, and PYQs remain the strongest signal. |
| Q-03 | C-16: do answers from an abandoned extension count? | Yes, fully. Unanswered questions give nothing, and there is no penalty. |
| Q-04 | A-05: debt-item definition? | One item per unfinished required assessment. Debt-clearing quizzes are valid. Lock at 3. |
| Q-05 | Do answered responses from an abandoned primary attempt count? | **Decision E:** yes, as evidence. The attempt stays unfinished, and its debt item stays unresolved (CMP-05). |
| Q-06 | Ladder checkpoints as hard ceilings? | **Decision A:** yes, as ceilings in calibration mode (a ParameterSet property, on in V1). They end only via a new model version, never per student (SCH-07, D-02 C5a). |
| Q-07 | Exit when no L3/L4 questions exist? | **Decision F:** no exit. Flagged as a content gap. The requirement is never lowered and PYQs are never fabricated (D-03). Exam-equivalent fallback as in C-06. |
| Q-08 | Readiness under a new model/parameter version? | **Decision C:** `model_version_change` trigger. Recomputed from stored immutable evidence (D-04 §3.6). |
| Q-09 | Does new PYQ data change displayed readiness? | **Decision D:** not by itself. It updates the bank and importance inputs, and takes effect at the next assessment with a reason code (D-05 §3.6). |
| — | Mastery skipping levels (raised during implementation planning) | **Decision B:** at most +1 level per assessment event. No skipping (D-03 §3.3). *Tightened to one level per local day by Q-45 (2026-12-08).* |
| — | Time units | **Decision G:** whole local calendar days. No fractional days in the core. Timezones stay outside the core (D-01 §4). |

### Resolved (2026-10-07; raised during implementation reconciliation, 2026-09-27)

| ID | Question | Decision |
|---|---|---|
| Q-10 | D-03 §3.4 regression could fire on an all-correct event, and its order relative to advancement was unspecified. | Window regression at level j fires only when **this event** adds an incorrect first-time response at level j (with V_j ≥ N_MIN[j] and acc_j < 0.50). Retention-gate regression fires only when D **decreases** in this event and D' < 0.50. Regression is evaluated before advancement, and an event that regresses never advances. Thresholds, the one-level cap and hysteresis are unchanged (D-03 §3.3–3.4, §12 inv. 6c/6d; MAS-03). |
| Q-11 | Official weightage covering only some chapters was undefined. | Official weightage is available only when every active chapter has exactly one unambiguous official share. Mixed chapter- and section-level publication is allowed when it resolves deterministically. Missing data is never a published zero. Otherwise it is unavailable (`IMP_OFFICIAL_INCOMPLETE`), flagged, and the existing fallbacks apply. The same completeness rule applies to topic weightage within a chapter (D-05 §3.1, §3.5; RDY-05). |
| Q-12 | Topic-level PYQ share and new-topic handling were unspecified. | Topic share = mean over qualifying years with chapter marks > 0 of (topic marks / chapter marks). Multi-topic questions split marks equally. SyllabusTopic records its first-appeared syllabus version. The too-new rule applies to topics: a new topic gets its official share, or 1/n when official topic weightage is unavailable, and observable topics are rescaled in proportion to fill the remainder. Floor and normalization are unchanged (D-05 §3.5; DOMAIN_MODEL). **Consistency pass 2026-10-10:** if new items exist and every observable item's PYQ share is 0, PYQ is treated as insufficient (`IMP_PYQ_NO_OBSERVABLE_HISTORY`), so new items keep their neutral share and weights sum to 1. The chapter-level §3.3 rescale uses the same proportional form. Chapter gains a first-appeared syllabus version. Zero-sum official figures mean official is unavailable. |
| Q-13 | Which attempt kinds unlock the debt lock was unspecified. | Only a qualifying attempt that resolves a required assessment or debt item unlocks: primary (Recommended), primary Topic Focus, retry, debt-clearing. Extension, baseline, post-log, manual-revision and GDL attempts never unlock. Today's primary can unlock without reducing the existing count (DEBT-05, USER_FLOWS F8). |

### Resolved (2026-10-10; raised during the documentation consistency pass)

| ID | Question | Decision |
|---|---|---|
| Q-14 | How is "fewer than `PYQ_MIN_YEARS` papers ago" counted for a new chapter or topic (D-05 §3.3)? | Count distinct qualifying exam years (papers in Y, meeting `MAPPING_MIN`) dated on or after the effective date of the item's first-appeared syllabus version. Earlier papers are excluded. Zero-mark years count. The item is neutral while the count < `PYQ_MIN_YEARS` (exactly 3 → observable). The count governs eligibility only; historical share formulas are unchanged. PYQ metadata carries the exam date (D-05 §3.3, §5, Ex. 8, inv. 12; DOMAIN_MODEL Question). *The clause "historical share formulas are unchanged" is amended by Q-17. "Papers in Y" is refined to distinct years by Q-18.* |
| Q-15 | What happens when an active chapter has no active topics (ω undefined, D-04 denominator 0)? | Catalog invariant: every active Chapter has ≥ 1 active SyllabusTopic in its syllabus version. A violating catalog is invalid for readiness until corrected and is rejected before calculation (`CATALOG_CHAPTER_WITHOUT_TOPICS`). It is never handled by omitting the chapter, inventing weights or dividing by zero (DOMAIN_MODEL Chapter; SYL-01; D-04 §1, §5, inv. 10; D-05 §5, inv. 13). |
| Q-16 | D-03 retention-gate regression had no reason code. | `MAS_RETENTION_GATE_REGRESSED` is emitted only by the retention-gate branch. `MAS_REGRESSED` is emitted only by the window branch. The branches are exclusive. `MAS_RETENTION_GATE` stays the attainment-blocked code. Diagnostic only; Q-10 behavior is unchanged (D-03 §3.4, §9). |
| Q-17 | Should a chapter's or topic's historical PYQ share count papers from before the item existed as zero-share years? (Raised by Q-14.) | **No.** An item's historical share uses only qualifying papers dated on or after the effective date of its first-appeared syllabus version. A paper on that date counts; one before it does not. The pre-introduction period is excluded, not counted as zero. After introduction, the existing formula and qualifying requirements are unchanged: a qualifying year with mapped chapter marks and zero topic marks still contributes a share of 0. Newness (Q-14) stays a separate calculation. Every PYQ paper keeps an exact calendar exam date. Because per-item windows differ, the existing §3.3 proportional rescale also applies when no item is new, so shares still sum to 1. When every item predates the window it changes nothing. The zero-history fallback covers the all-zero case without new items, with the same outcome as before. Floors, neutral substitution and normalization are unchanged (D-05 §3.2, §3.3, §3.5, §5, Ex. 8–9, inv. 10–11, 14; DOMAIN_MODEL Question). |
| Q-18 | Does `PYQ_MIN_YEARS` count paper records or years? D-05 §3.2 defined Y as "papers" but used it per year. | **Distinct calendar exam years.** A year qualifies through ≥ 1 paper with mapping ≥ `MAPPING_MIN`, judged per paper as before. Several qualifying papers in one year count once, and their marks are pooled in that year's share. The same unit applies to `PYQ_YEARS_WINDOW` and to newness. No new threshold (D-05 §3.2, §5, §13, inv. 15; RDY-05). |
| Q-19 | Should a syllabus with an empty active chapter be blockable before readiness? (Raised by Q-15.) | **Yes.** Syllabus activation is rejected when any active chapter has no active topic, and so is a catalog mutation that would cause this for an active syllabus. The readiness check stays as a defensive guard: if invalid data reaches it, the calculation is rejected with `CATALOG_CHAPTER_WITHOUT_TOPICS` and no new snapshot is produced (SYL-01; DOMAIN_MODEL Syllabus, Chapter; D-04 §5, inv. 10; D-05 §5). |
| Q-20 | D-01's spacing factor B needs `I_sched`, but an exited LU has no schedule. How is a successful manual revision computed? (Raised during Milestone 1A.) | **Neutral spacing factor B = 1.0.** The rest of the retention update applies unchanged: same-day evidence gives no growth, and a failed review shrinks H. No schedule is created or inferred. An active LU always supplies its `I_sched` (D-01 §3 Step 4, §5, Ex. 5). |
| Q-21 | D-02 C3 kept the stage unchanged for same-day non-first evidence, contradicting invariant 4 (`p < 0.35 ⇒ s' = 0`). (Raised during Milestone 1A.) | **A same-day non-first assessment never advances the stage, but a score below 0.35 still resets it to 0.** It then gets I = 1 (C4), and next_due = min(existing, tomorrow). At exactly 0.35 or above, the stage is unchanged. All other constraints are unchanged (D-02 C3, §5, inv. 4–5). |
| Q-22 | D-01 R(t) = 2^(−Δt/H) underflows to 0 in floating point for Δt/H above about 1074, violating `0 < R ≤ 1`. (Raised during Milestone 1A.) | **Numerical floor:** a result that underflows to exactly 0 is reported as the smallest positive double. All representable results are unchanged. Monotonicity and the bounds hold. No core calculation consumes R (D-01 §3 Step 5, §5, inv. 1). |

### Resolved (2026-10-10; raised during Milestone 1C implementation, approved by the product owner)

| ID | Question | Decision |
|---|---|---|
| Q-23 | Official figures may be published in different measures (marks, question counts, percentages). Which measure resolves a level? | **One measure per level, never combined:** marks if every needed figure has marks, otherwise question counts, otherwise percentages. If no single measure covers every needed figure, official weightage is unavailable (`IMP_OFFICIAL_INCOMPLETE`). Applies to chapter and topic levels (D-05 §3.1, §3.5, §5). |
| Q-24 | How is the total formed when chapter-level and section-level figures are mixed? | **Unsectioned chapters contribute their own figure; each section figure is counted exactly once.** A chapter with its own figure inside a section is covered by the section's figure and not added again. Section-to-chapter allocation is unchanged (D-05 §3.1, Ex. 6). |
| Q-25 | A section's chapters all have their own figures, but those figures do not add up to the section's figure. | **Official weightage is unavailable** (`IMP_OFFICIAL_INCOMPLETE`). The chapter figures are never renormalized to hide the inconsistency. Residuals within the D-22 tolerance (1e-9 × the section figure) are rounding and count as 0 (D-05 §3.1, §5, Ex. 6). |
| Q-26 | A chapter is listed in more than one section. | **Official weightage is unavailable** (`IMP_OFFICIAL_INCOMPLETE`), even if the chapter has its own figure, because its coverage would enter several section totals. Existing fallbacks apply (D-05 §3.1, §5, Ex. 6). |

### Resolved (2026-10-10; raised during Milestone 1D implementation, approved by the product owner)

| ID | Question | Decision |
|---|---|---|
| Q-27 | D-04 invariant 4 promised that all-correct attempts never lower, and all-wrong attempts never raise, any displayed value. The specified formulas contradict it in four places: (1) X mixes PYQ 1.0 and exam-equivalent 0.8 weights in a count-based window; (2) chapter component averages are taken over the covered set, which changes; (3) an all-wrong attempt on a newly covered topic inherits R/M from an LU shared with another topic and can raise readiness; (4) coverage rises after incorrect attempts. Example 2 also used rounded intermediates (0.639 vs. the exact 0.6384). | **Keep the formulas; amend invariant 4.** Correctness does not guarantee monotonic changes in all displayed metrics. Coverage measures evidence availability and may rise irrespective of correctness. Component averages and aggregate readiness may move either way when the covered set, source weights or denominators change. All outputs stay in bounds and follow their formulas. No cross-snapshot monotonicity holds unless a specific invariant states it. The `RDY_NEW_LU_ASSESSED` explanation requirement is kept. The four cases are documented with boundary rows. Examples 1–2 use unrounded intermediates (Transport 0.6384; overall still 44%). The TECHNICAL_ARCHITECTURE readiness signature has no clock input (D-04 §3.1, §3.2, §3.4, §5, §11, §12 inv. 4; TECHNICAL_ARCHITECTURE §3, §5). |

### Resolved (2026-10-11; post-milestone audit of commit `a61d0df`, approved by the product owner)

The post-milestone audit labeled these Q-A and Q-B.

| ID | Question | Decision |
|---|---|---|
| Q-28 (Q-A) | D-01's spacing factor needs `I_sched`, "the interval scheduled for this review". After C3, C6 or C7 move `next_due`, is `I_sched` the interval D-02 computed, or the distance to the moved due date? Callers reconstructed it from dates. | **Option B: the interval D-02 computed at the last assessment.** It is 1 at cycle creation. It is set to `I` (after C4, C5, C5a) by each first-of-day interval-computing assessment, and is unchanged by C2, C3, C6, C7 and missed reviews. It is persisted on the RevisionSchedule, absent exactly when `next_due` is absent, and read by D-01 from the schedule, never reconstructed. An early review caused by C3, C6 or C7 therefore has B < 1 ([D-23](DECISION_RECORDS/D-23_EVIDENCE_PIPELINE_AND_CYCLES.md) §1; D-01 §1; D-02 §2, §3.4, inv. 9, 14; DOMAIN_MODEL RevisionSchedule). |
| Q-29 (Q-B) | A-07/EXIT-03 let the student confirm re-entry after weak manual revision, but nothing defined what re-entry does. | **Option A: a fresh scheduling and mastery cycle that keeps D-01's memory estimates.** The new anchor is the confirmation date, with stage 0, Day 1 due, `I_sched` = 1 and cycle number + 1. Calibration ceilings, the Day-21 minimum and L4 clearance apply again from the new anchor. Mastery returns to the D-03 initial state. H, D, W_cum, C_cum and t_last are kept, with no backdating. Evidence before the new anchor is rejected. Re-entry is an explicit transition: assessment processing never re-activates an exited LU. A-13 stays per student × question ([D-23](DECISION_RECORDS/D-23_EVIDENCE_PIPELINE_AND_CYCLES.md) §3; EXIT-04; SCH-07; D-01 §5; D-02 §3.1, inv. 11; D-03 §3.5). |

### Resolved (2026-10-11; remaining post-milestone questions, approved by the product owner)

| ID | Question | Decision |
|---|---|---|
| Q-30 | What is the "material weakness" that triggers a re-entry recommendation, and may re-entry be confirmed without a recommendation? | A material weakness is a weakness of an **individual LU**, not merely a low score on the whole assessment. A recommendation is guidance, not authorization. A student may confirm re-entry for an exited LU without a recommendation. The D-23 §3 transition and its validation stay authoritative. The threshold and trigger policy are **deferred (D-24)**, and the core computes no recommendation ([D-23](DECISION_RECORDS/D-23_EVIDENCE_PIPELINE_AND_CYCLES.md) §4; EXIT-03, EXIT-04; USER_FLOWS F11). |
| Q-31 | Does re-logging or reinforcing an exited LU start a new cycle? | **No.** It neither starts a cycle nor re-activates the schedule. Only the explicit, student-confirmed re-entry transition starts a new cycle, with D-23 §3 semantics: new anchor, stage 0, fresh mastery, D-01 retention unchanged (D-23 §4; EXIT-02; DOMAIN_MODEL LearningSession and RevisionSchedule; USER_FLOWS F3, F11). |
| Q-33 | Does new learning logged on Day 0 make that day's primary quiz required, and so create debt? | **No.** Required assessments are determined from the schedules at the start of the local day, before that day's assessments move due dates. A newly logged LU that is not yet due or overdue does not, by itself, make the Day-0 primary required, and it creates no debt because it was logged. The post-log check is optional practice. The rule applies consistently to debt creation, locking and resolution. No threshold or debt transition changes (DEBT-01, CAD-03; DOMAIN_MODEL RevisionDebt; USER_FLOWS F3, F4). |

The existing core already behaved this way. Tests that enforce it: re-entry without any recommendation (`evidence.test.ts`), re-logging an exited LU (`interval.test.ts`, C7), and Day 0 not required plus a Day-0 close creating no debt (`debt.test.ts`, unit and cross-module).

### Resolved (2026-12-03; raised by the resumption audit, approved by the product owner)

| ID | Question | Decision |
|---|---|---|
| Q-34 | A quiz built before local midnight and submitted after it. (1) A late **primary** quiz was counted as the new day's primary quiz, so the new day's required review could not be taken and became debt. (2) A late **debt-clearing** quiz was submitted with no target, which the core rejects (a debt-clearing attempt must name its item, A-15): the submission failed with an internal error and its evidence was lost. D-27 §2 also said a late quiz resolves no debt item. | **A quiz belongs to the day it was built.** A late submission is always accepted and its answered responses are evidence. A late primary quiz resolves no required assessment (its day is closed) and does not count as the new day's primary quiz. A late debt-clearing quiz clears the debt item it was issued for if that item is still outstanding, exactly as on its own day (DEBT-03, DEBT-05); if the item is no longer outstanding, nothing is cleared and no other item is inferred (`target_not_outstanding`). A quiz whose stored target is missing or invalid (malformed, or not a target its kind can be issued for) is accepted on any day as evidence only: no debt item or lock changes, reported as `no_target` (or `not_qualifying` below 35%). No core rule, threshold or debt transition changes ([D-26](DECISION_RECORDS/D-26_INTERIM_QUIZ_SELECTION.md) §2, [D-27](DECISION_RECORDS/D-27_FIRST_RELEASE_SCOPE.md) §2 amended). |
| Q-35 | Project name and visual direction. | **Name:** MARS — Multi-Agent Reliability-Aware Spaced Repetition with Hybrid Performance-Temporal Scheduling for Long-Term Retention in Competitive Technical Examinations. The name does **not** authorize a multi-agent architecture: the deterministic core stays the foundation, and LLM-driven agents that take actions remain a non-goal (TECHNICAL_ARCHITECTURE §9). **Visual direction:** Mars-inspired red/orange/cosmic, approved for future design work and not yet designed ([PRODUCT_VISION](PRODUCT_VISION.md) §10, [DESIGN_PRINCIPLES](DESIGN_PRINCIPLES.md) §11). |

Q-34 is enforced in the application layer (`apps/api/src/services/engine.ts`, `commands.ts`); the core already behaved as decided for a debt item that is no longer outstanding (`core/test/debt.test.ts`). The core still rejects a debt-clearing attempt that names no item (A-15, unchanged): the application validates the stored target (`validTarget`) and, when there is none, leaves the debt state unchanged without calling the debt module, since such an attempt could clear or unlock nothing. Live processing and replay share this code. Tests: the five late-submission and invalid-target cases in `apps/api/test/debt.test.ts` ("the local day boundary").

### Resolved (2026-12-06; raised by P1-2, readiness components visible to students, approved by the product owner)

| ID | Question | Decision |
|---|---|---|
| Q-36 | RDY-03 and DESIGN §2 require every chapter to show its components. How is a component shown when it is **structurally unavailable**, that is, its weight is 0 because the bank has no official PYQs (P) or no exam-level L3/L4 questions (X) for the chapter's assessed topics (D-04 §3.3)? The core scores it 0, and with the first-release content (D-27: L1–L2 practice only) this holds for P and X in every chapter. | **Shown as no value, never as 0%.** A chapter's P (or X) is unavailable when **every covered topic** of the chapter has a weight of 0 for that component in the stored snapshot (`componentWeights`). The API then returns `null` for it, and the web shows the label **"No PYQs yet"** or **"No exam-level questions yet"** with no number. Showing 0% would display a number that implies more than it means (DESIGN §3): missing content would read as a weak student, although D-04 §3.3 separates "no evidence yet" from "unavailable" and redistributes the weight. A chapter that is not assessed shows "Not yet assessed" and no percentage (DESIGN §4, D-04 §3.5). `RDY_PYQ_UNAVAILABLE` and `RDY_EXAM_LEVEL_UNAVAILABLE` stay internal (D-04 §9) and are filtered from every client response. No formula, core rule or stored value changes; the decision is applied when the API reads the snapshot. |

Q-36 is enforced in `apps/api/src/services/readiness-view.ts` (used by the dashboard and the quiz result) and rendered by `apps/web/src/readiness.ts`. Tests: `apps/api/test/readiness-view.test.ts` and `apps/web/src/readiness.test.ts`.

### Resolved (2026-12-08; raised by the GATE CSE content orientation, approved by the product owner)

| ID | Question | Decision |
|---|---|---|
| Q-38 | D-03 §4 says question levels are assigned at ingestion by deterministic rules (official PYQ → L3, or L4 if its normalized difficulty ≥ `L4_DIFFICULTY_CUTOFF`), but the cutoff is *TBD* (D-10) and ingestion takes the level, points and duration as authored. What decides a PYQ's level, points and duration? | **Official marks decide all three.** A 1-mark official PYQ is **L3**; a 2-mark official PYQ is **L4**. Points = the official marks. Duration = **120 s per mark** (120 s for 1 mark, 240 s for 2). *(Duration superseded by Q-49 on 2026-12-09: L3 120 s, L4 180 s.)* This is the interim deterministic rule D-03 §4 asks for, in force until `L4_DIFFICULTY_CUTOFF` is decided; no author or AI chooses a PYQ's level. The duration stands in for D-15 in D-26's 15-minute budget (D-03 §4, §13; TECHNICAL_ARCHITECTURE §3). |
| Q-39 | Can a student log a learning unit that has no questions? Traced against the code: logging accepts any catalog LU and starts a cycle due on Day 1. At level 0 the quiz targets L1 only (D-26: t = min(level + 1, 4), candidates above t excluded), so an LU **without L1 questions** has nothing to serve. If it is the only LU due, the primary quiz cannot be built (`409 no_questions`), the day closes unresolved and becomes a debt item (DEBT-01). The LU is never assessed, so it stays due every later day and adds a debt item each day it is alone. Debt-clearing always targets the **oldest** item using only that item's due LUs, so that item can never be cleared and the whole backlog is stuck behind it; at 3 items the lock engages. Meanwhile the dashboard says the review quiz is ready. | **An LU is loggable only if its syllabus version has at least one L1 question for it.** Other LUs are shown with "questions coming soon" and cannot be selected. The check is per syllabus version, so it is fixed for a journey's pinned version. No core rule, threshold or debt transition changes ([D-25](DECISION_RECORDS/D-25_LEARNING_UNIT_CATALOG.md) §2 amended). |
| Q-40 | Interim D-10 for real GATE CSE content: which questions may be ingested, from where, and under what terms? | **Official GATE CSE papers only.** One question source of type `official_pyq` per paper, named for the paper (e.g. "GATE CSE 2025, Set 1"); the question number is kept in the question id. **Every answer key is checked against the official final answer key** before ingestion. **Single-answer MCQs only** (no MSQ, no NAT) and **no questions that need a figure**. Levels, points and durations follow Q-38. Use is a **non-commercial demonstration**. These rules apply to **PYQs only** (Q-44). The trusted-source list and general licensing remain D-10 ([D-27](DECISION_RECORDS/D-27_FIRST_RELEASE_SCOPE.md) §1 amended).<br>**Amended 2026-12-08 (product owner): sources for this release.** PYQs come from **two secondary compilations of real GATE CS questions**, accepted by the product owner in place of the official papers: the PrepWiser *Algorithms GATE CS PYQs* PDF (Algorithms, 2011–2026) and a *GATE Solved Paper CS: Computer Network* book (Computer Networks, 2003–2012). **Answers are the compilation's key, used exactly as given**; they are not checked against the official final answer key. One `official_pyq` source per original paper, whose **name states the origin so students see it**: "GATE CSE &lt;year&gt;, Set &lt;n&gt; (via PrepWiser)" (or "GATE CSE &lt;year&gt; (via PrepWiser)" for a year with one paper) and "GATE CSE &lt;year&gt; (via CN solved-paper book)"; its note names the compilation and says the key is the compilation's. Question ids are `gate-cse-2027.1.pyq.<year>[.s<set>].q<number>`; the CN book gives no original question number, so its ids use `b<book number>` instead, as the source note says. **Excluded:** questions whose key the content count flagged as likely wrong (CN 2012 b57, 2006 b20, 2008 b34); garbled or unreadable text; questions that need a figure; linked-answer and common-data pairs; questions outside the syllabus; questions that rely on dated conventions (CN 2005 b17, 2007 b30). Question text is retyped from the rendered pages in plain Unicode. Single-answer MCQs only, Q-38, non-commercial demonstration and PYQs only (Q-44) are unchanged. |
| Q-41 | D-25 has the student pick topics and then a curated LU. How should logging find the LU from what the student actually writes, and may AI help? | **Amends D-25.** The student types what they learned as free text, MARS **suggests** catalog LUs, and the **student confirms**; only confirmed LUs are logged. A deterministic **keyword matcher** is always available. An optional **Gemini suggestion layer** sits behind a flag, with a timeout and the keyword matcher as fallback; its output is a proposal, validated against the catalog. **When it is on, the student's free text is sent to Google.** Keywords live in a **separate file**, not in the syllabus fixture, so they do not change the fixture's content hash. Suggestions never decide anything: logging still never changes readiness (LOG-04) ([D-25](DECISION_RECORDS/D-25_LEARNING_UNIT_CATALOG.md) §2, [D-18](DECISION_RECORDS/D-18_AUTHENTICATION_AND_PRIVACY.md) §2, [D-27](DECISION_RECORDS/D-27_FIRST_RELEASE_SCOPE.md) §3 amended). |
| Q-42 | Scope of the GATE CSE syllabus and chapter importance for this content. | **General Aptitude is excluded.** Chapter importance stays **uniform** (`IMP_BASIS_UNIFORM`) because D-05's inputs (official weightage, mapped PYQ papers) are not ingested yet ([D-27](DECISION_RECORDS/D-27_FIRST_RELEASE_SCOPE.md) §1 amended). |
| Q-43 | D-03 rule A4 requires L3 and L4 to be earned on two distinct days. With one level per event and the `level + 1` question cap (D-26), a strong student on the 1/3/7/21 calibration ladder reaches L3 only on Day 21 and exits on Day 141 at the earliest (D-02 caps the next interval at 60 days). | **A4 is removed.** L3 and L4 no longer need correct answers on two distinct days. Unchanged: at most one level per event (decision B, since tightened to one per local day by Q-45), the `level + 1` cap, N_MIN = [2, 2, 3, 3], θ = 0.70, the retention gate, A5, A6, and the exit conditions E1–E4 (an event on or after Day 21 containing a successful first-time L4 response). On the 1/3/7/21 ladder a student reaches L1, L2, L3 and L4 on Days 1, 3, 7 and 21 and exits on Day 21 with 3 first-time L4 answers. **Rationale:** the reviews on Days 1, 3 and 7 already prove durability, which the two-day rule was protecting. One correct answer still never clears L4 (N_MIN 3) ([D-03](DECISION_RECORDS/D-03_MASTERY_MODEL.md) §3.3, §3.5, §12, §13; [D-23](DECISION_RECORDS/D-23_EVIDENCE_PIPELINE_AND_CYCLES.md) §3; MAS-04; TECHNICAL_ARCHITECTURE §3 amended). |
| Q-44 | Q-38 makes every official PYQ L3 or L4. Q-40 admits official GATE CSE papers only. Q-39 makes an LU loggable only with L1 questions. Read together, no LU would have L1 or L2 questions, so no LU would be loggable. Where do L1 and L2 questions come from? | **Q-40 applies to PYQs only.** L1 and L2 questions come from **MARS practice material** (`practice_material`, labelled as such, never as PYQs), as now (D-27 §1). **New practice questions are written by the product owner**, never AI-drafted (QS-05). An LU without such L1 questions stays **"questions coming soon"** (Q-39) ([D-27](DECISION_RECORDS/D-27_FIRST_RELEASE_SCOPE.md) §1, [D-25](DECISION_RECORDS/D-25_LEARNING_UNIT_CATALOG.md) §2 amended). |
| Q-45 | With A4 removed (Q-43), decision B caps advancement per **event**. A primary quiz and a debt-clearing quiz on the same day are two events, so an LU could gain two levels in one day, while Q-43's rationale assumes one review per day. | **A unit gains at most one mastery level per local day.** This replaces decision B's "one level per assessment event". The day is the event's local date (the attempt's day, D-27 §2). A later event on the same day that meets A1–A6 does not advance the LU; its evidence stays in the windows, and a later day's event may advance it if that event itself meets A1–A6 (including A6). No level skipping, regression (one level per event, evaluated first), N_MIN, θ and E1–E4 are unchanged. On the 1/3/7/21 ladder each review is on a different day, so Q-43's Day-21 path is unchanged ([D-03](DECISION_RECORDS/D-03_MASTERY_MODEL.md) §1, §3.3, §5, §12 inv. 6a; MAS-02; DOMAIN_MODEL MasteryState amended). |

These decisions were recorded before any code change. Q-43 is implemented in the core (engine 1.1.0, parameter set v2: `examLevelDistinctDays` and the A4 check removed; tests in `core/test/evidence.test.ts` and `core/test/mastery.test.ts` named "Q-43"). Q-45 is implemented in the core (engine 1.2.0): `MasteryState.lastAdvancedOn` is set on every level-up, reset by re-entry, and a qualifying event on that same local day emits `MAS_ADVANCEMENT_CAPPED` without advancing. Migration `003_mastery_last_advanced.sql` backfills stored LU states (`lastEventOn` at level ≥ 1, null at level 0); tests are named "Q-45" in the core and `apps/api/test/mastery-backfill.test.ts`. Q-39 is implemented in the API and web: the catalog derives `loggable` per LU from the version's questions (never stored), the syllabus view exposes it, the log command rejects a non-loggable LU with `422 unit_not_loggable` naming the unit and writes nothing, and the log picker greys it out with "questions coming soon"; tests are named "Q-39" in `apps/api/test/loggable.test.ts`, `apps/api/test/workflow.test.ts` and `apps/web/src/log-picker.test.ts`. Q-38 is checked at ingestion: `validateFixture` rejects an official PYQ whose points are not 1 or 2, whose level is not L3 for 1 point or L4 for 2 points, naming the question (its duration check was replaced by Q-49, below); tests are named "Q-38" in `apps/api/test/pyq-rule.test.ts`. Q-41 is implemented in the API and web: `POST /api/journey/log/suggest` runs a deterministic keyword matcher (`apps/api/src/services/suggest.ts`, behind a `UnitSuggester` interface so a Gemini suggester can wrap it as fallback) over the version's keyword file, or over unit titles and descriptions when a version has none; it returns up to 5 units, writes nothing and never logs the text; the log page offers the suggestions with the topic-then-LU picker as "Browse the syllabus instead", and logging uses the existing command unchanged. **The optional Gemini layer (2026-12-09)** is `apps/api/src/services/gemini-suggest.ts`: `SUGGEST_LLM=off|gemini` (default off), `GEMINI_API_KEY` (secret) and `GEMINI_MODEL` (no default) required when on, `SUGGEST_LLM_TIMEOUT_MS` (default 3000); the server refuses `gemini` when `NODE_ENV=production` (D-18 §2). It calls the Gemini REST `generateContent` endpoint with Node's `fetch` (no SDK), key in the `x-goog-api-key` header, temperature 0, thinking level `LOW` and a JSON response schema, sending only the student's text and the journey's units (id, title, chapter, topic). The answer is a proposal: unknown and duplicate ids and entries without a confidence in [0, 1] are dropped, the rest ordered by confidence and capped at 5; an empty result, malformed JSON, a blocked or truncated answer, an HTTP error, a network error or a timeout falls back to the keyword matcher. Only a fixed fallback reason code is logged, never the text, the model's output or the key. The response carries `source` (`gemini` or `keywords`) and Gemini suggestions have empty `matched`; when the source is `gemini` the log page shows "Suggestions by Google Gemini: your text is sent to Google." `npm run demo:server` passes the four settings through; `npm run suggest:eval -w apps/api [-- --runs N] [--delay-ms N]` (by hand, refused in CI) prints top-1 and top-3 per author group for the keyword matcher next to Gemini (min to max over N runs, since current models may ignore temperature), and per run how many cases Gemini answered without falling back; `--delay-ms` spaces calls out for free-tier rate limits. Tests are named "Q-41" in `apps/api/test/suggest.test.ts`, `apps/api/test/gemini-suggest.test.ts` (fake fetch, no network), `apps/api/test/log-suggest.api.test.ts`, `apps/web/src/log-suggest.test.ts` and `packages/contracts/test/contracts.test.ts`.

**GATE CSE 2027.1 syllabus version (2026-12-08).** `apps/api/reference/gate-cse/gate-cse-2027.1.json` holds the ten GATE CS sections as chapters (General Aptitude excluded, Q-42) and 51 topics, each worded as in the official document; the Section 1 sub-headings are not part of topic titles and are keywords instead. Its source: transcribed from the GATE 2026 CS syllabus (IIT Guwahati); the product owner confirmed the GATE 2027 CS syllabus is identical. **On that confirmation, the JRN-03 check of the syllabus against the official document is closed for this release** ([D-27](DECISION_RECORDS/D-27_FIRST_RELEASE_SCOPE.md) §1). It has 90 learning units: the 7 Algorithms and 4 Computer Networks units and all 55 practice questions of the development fixture carried over unchanged under prefixed ids, plus 79 units without questions, which stay "questions coming soon" (Q-39) until L1 questions are written (Q-44). It also holds **43 official PYQs** for Algorithms and Computer Networks (Q-38, Q-40 as amended): 22 worth 1 mark (L3) and 21 worth 2 marks (L4), from 25 `official_pyq` sources, one per original paper. The asymptotics exit unit has 5 of each; eight other units have 1-3 of each; greedy, routing and every other chapter have none. Spelling-only corrections to the printed text are recorded in each source's note. The PYQs are L3/L4, so the loggable units are unchanged (Q-39). Keywords for every unit live in `gate-cse-2027.1.keywords.json` (Q-41) and the Q-41 suggester reads them. `effectiveOn` is 2026-12-01: activation (SYL-04) does not depend on it, since the last ingested version becomes active, but it becomes each chapter's and topic's first-appeared date, so it must not be later than any journey start. The development fixture is unchanged and most tests still use it. The stage demo (`demo:server`, `demo:seed`, `demo:run`, DEPLOYMENT §8) runs on this version, and `apps/api/test/day21-exit-2027.test.ts` proves the Day-21 exit on it. Tests: `apps/api/test/gate-cse-2027.test.ts`.

**Replay of journeys stored before engine 1.1.0.** The replay verifier (`apps/api/src/services/replay.ts`) rebuilds a journey from its facts with the current engine and compares the result with stored state. A journey stored under engine 1.0.0 / parameter set v1 shows mismatches: its readiness snapshots record the old versions, and LU states can differ where A4 changed an outcome. The same holds for engine 1.1.0 data replayed under 1.2.0 wherever an LU advanced on a day before its last event, because the backfilled `lastAdvancedOn` is then later than the exact one. Mismatches persist until the D-04 §3.6 `model_version_change` step, which recomputes stored state from immutable evidence under the new version, is built. Until then, **demo databases must be fresh** (created and seeded under the current engine).

With the minimum content per LU under Q-38 and Q-43 (≥ 2 L1, ≥ 2 L2, ≥ 3 one-mark L3 PYQs, ≥ 3 two-mark L4 PYQs), D-26's 900 s budget fits all 3 L4 PYQs in the Day-21 quiz: 3 × 180 s under Q-49 (3 × 240 s before it). The asymptotics unit's 5 L4 PYQs fill it exactly (5 × 180 s = 900 s).

### Resolved (2026-12-09; raised by the first PYQ-bearing demo, approved by the product owner)

| ID | Question | Decision |
|---|---|---|
| Q-46 | Q-36 hides P and X when the bank has no such content. When the bank **does** have PYQs or exam-level questions for the chapter but the student has answered none yet, the core scores the missing evidence as 0 (D-04 §3.2) and the dashboard showed "PYQ Performance 0%" and "Exam-level performance 0%". That reads as "answered and got them all wrong" (DESIGN §3). | **Shown as no value, never as 0%** (extends Q-36). A chapter's P (or X) is **not answered yet** when the bank has that content (Q-36 does not apply) and the student has **no answered response** to that kind of question in the chapter's covered topics: for P, a response whose question is an official PYQ; for X, a response whose question is L3 or L4. This is worked out from stored facts (`quiz_response`: `answered`, `source`, `level`, `topic_ids`), not from a new formula. The API returns `"not_answered"` for it, distinct from `null` (Q-36, no content), and the web shows **"No PYQs answered yet"** / **"No exam-level questions answered yet"** with no number. After one answered PYQ (or L3/L4 question) the component is shown as the core's stored percentage. **Readiness itself is unchanged**: the core still scores missing evidence as 0 (D-04 §3.2), and the view copies the snapshot's values. Display only; no core change. |

Q-46 is enforced in `apps/api/src/services/readiness-view.ts` (`answeredTopics`, `chapterComponentsView`; the dashboard reads the stored responses in `commands.ts`) and rendered by `apps/web/src/readiness.ts`; the contract is `ChapterComponentsView` in `packages/contracts`. Tests: `apps/api/test/readiness-view.test.ts` (pure cases), `apps/api/test/readiness-not-answered.test.ts` (real PostgreSQL on GATE CSE 2027.1: not answered, then a percentage after an answered PYQ, stored values unchanged, replay) and `apps/web/src/readiness.test.ts`.

### Resolved (2026-12-09; Progress page, approved by the product owner)

| ID | Question | Decision |
|---|---|---|
| Q-47 | RDY-03 and DASH-01 describe chapter readiness but give no whole-syllabus view, and "subject" is not a defined term. | `GET /api/journey/progress` (read-only: no journey lock, no day catch-up, nothing written) and a `/progress` page. A **subject is a chapter** (the 10 chapters of GATE CSE 2027.1, Q-42). Readiness, coverage, main weakness and the Q-36/Q-46 labels are the dashboard's own view (one shared function). A unit's status comes from stored state only: **coming soon** (not loggable, Q-39), **not started** (loggable, never logged), **in review** (level and next review date), **locked in** (EXIT-01). A chapter is **started** when at least one of its units has stored state. A unit that belongs to several topics (C-15) is listed under each. Because stored state is read without catch-up, a review due today or earlier shows "due now" instead of a date. When the attempt date has passed the page shows only "Attempt date has passed" in place of the countdown; what happens next is undecided (D-11). No formula, threshold or core change. Tests: `apps/api/test/progress.test.ts`, `apps/web/src/progress.test.ts`. |

### Resolved (2026-12-11; log form, from the stage-demo walkthrough, approved by the product owner)

| ID | Question | Decision |
|---|---|---|
| Q-48 | LOG-01 requires "What was learned" and "Source". In the first release no AI structures the text: units and topics are chosen in the form (Q-41 suggestions or the syllabus picker), so neither field affects any state, and both slow down logging. | **Both are optional.** "What was learned" is extra context only; "Source" is removed from the web form. When sent, neither may be empty. A log needs only its topics, units, perceived difficulty and depth (the last two are still required, and the form pre-fills them). The log command stores a missing field as null (migration `004_learning_session_optional_text.sql`). Nothing in the core or the evidence reads either field, so no state, score or date changes (LOG-01 amended; `LogLearningBody` in `packages/contracts`). |

Q-48 is enforced by `LogLearningBody` (`packages/contracts/src/index.ts`) and the log command (`apps/api/src/services/commands.ts`). Tests are named "Q-48" in `packages/contracts/test/contracts.test.ts` and `apps/api/test/workflow.test.ts` (real PostgreSQL: a log with no text stores nulls, an empty string is refused, replay unaffected).

### Resolved (2026-12-09; question durations and quiz length, approved by the product owner)

| ID | Question | Decision |
|---|---|---|
| Q-49 | Q-38 times a PYQ at 120 s per mark (L3 120 s, L4 240 s), and practice questions carry authored durations (L1 60 s, L2 120 s). With D-26's 900 s budget, an L4 review fits only 3 PYQs and early reviews look longer than they are. What sets a question's duration? | **A question's duration is set by its level: L1 20 s, L2 40 s, L3 120 s, L4 180 s.** It replaces Q-38's "120 s × points" for PYQs. Q-38's marks-to-level rule (1 mark → L3, 2 marks → L4) and points = marks stay. Durations are **planning estimates** for the 15-minute budget (D-26 §3, TIME-01), standing in for D-15; they are not time limits and no per-question timer is shown. A syllabus version opts in with `syllabusVersion.questionDurationRule: "Q-49"`. Ingestion then rejects any question whose duration is not its level's. **A version holding official PYQs must declare it**, since Q-38's duration rule is retired. A version without PYQs that does not declare it (the development fixture, `gate-cse-dev-2026.1`) keeps its authored durations. **GATE CSE 2027.1 was revised in place** (its content hash changed). Ingestion rejects a version already loaded with different content, so a database that ingested 2027.1 before this change must be recreated. Demo and test databases are always fresh ([D-26](DECISION_RECORDS/D-26_INTERIM_QUIZ_SELECTION.md) §3, [D-27](DECISION_RECORDS/D-27_FIRST_RELEASE_SCOPE.md) §1, [D-03](DECISION_RECORDS/D-03_MASTERY_MODEL.md) §4 amended). |
| Q-50 | With Q-49's short L1/L2 durations, the 900 s budget alone allows a 45-question quiz of L1 questions. | **A quiz holds at most 16 questions** (`MAX_QUIZ_QUESTIONS`), in addition to the 900 s budget. Selection stops at whichever limit is reached first. The round-robin order is unchanged, so every due unit gets its first question before any unit gets a second. Selection policy `qs-1` → **`qs-2`** (stored per quiz). The core is unchanged ([D-26](DECISION_RECORDS/D-26_INTERIM_QUIZ_SELECTION.md) §3 amended; TECHNICAL_ARCHITECTURE §3, DOMAIN_MODEL Quiz). |

Q-49 is checked at ingestion by `validateFixture` (`apps/api/src/reference/ingest.ts`, `Q49_SECONDS_BY_LEVEL`). The error names the question and Q-49. Tests are named "Q-49" in `apps/api/test/pyq-rule.test.ts` and `apps/api/test/gate-cse-2027.test.ts`. Q-50 is `MAX_QUIZ_QUESTIONS` in `apps/api/src/services/selection.ts`, tested in `apps/api/test/selection.test.ts`.

On GATE CSE 2027.1, the asymptotics unit (3 L1, 2 L2, 5 L3, 5 L4) logged alone reviews as follows (`apps/api/test/day21-exit-2027.test.ts`). It still exits on Day 21.

| Review | Questions | Total |
|---|---|---|
| Day 1 | 3 L1 | 60 s |
| Day 3 | 2 L2 + 3 L1 | 140 s |
| Day 7 | 5 L3 + 2 L2 + 3 L1 | 740 s |
| Day 21 | 5 L4 | 900 s |

The stage demo's Day-1 quiz now stops at the 16-question cap. **Known consequence:** when many units are due at once, the cap or the budget can give a unit fewer questions than N_MIN for its target level, so an all-correct review cannot advance it that day (D-03 A1). For example, 11 units logged on Day 0 get a Day-1 quiz of 16 L1 questions: 5 units get 2 and 6 units get 1. This is recorded, not changed.

### Open

| ID | Type | Question | Current core behavior |
|---|---|---|---|
| Q-32 (Q-C, P2) | Gap (TECHNICAL_ARCHITECTURE §3.4) | Full reason-code emission policy: which codes each result must emit, on which events, and with which values. | Each module emits the codes its record lists (D-01…D-05 §9). The scoring and debt modules (CMP, DEBT) have no specified reason codes, so they report structured outcomes and transitions without codes. Deferred as P2. It does not block P0/P1 work. |
| Q-37 | Gap (D-04 §3.4, Q-36; waits for D-10) | Once official PYQs or exam-level questions exist, a chapter can mix covered topics where P (or X) is available with covered topics where it is not. The displayed chapter component is the ω-weighted mean over **all** covered topics (D-04 §3.4), so the zeros of topics without that content pull it down: missing content again reads as weakness, which D-04 §3.3 rules out for the score itself. | The chapter component averages those zeros in, and the API shows it as a number because at least one covered topic has the content (Q-36 returns `null` only when none does). Not reachable with the first-release content, where no topic has P or X. To be decided with PYQ content (D-10), before such content is ingested. Q-40 makes this reachable. |
The original wording of Q-10–Q-13 is preserved below for traceability.

| ID | Type | Issue | Proposed resolution (as raised; superseded by the decisions above) |
|---|---|---|---|
| Q-10 | **Contradiction** (D-03 internal) | §3.4 evaluates regression "after each event" over *all* windows j ≤ L and on D < 0.50. A stale failing window, or D rising but still below 0.50, therefore regresses the level on an **all-correct** event. This violates D-03 invariant 2 ("a correct response never lowers the level") and D-04 invariant 4. The order of advancement vs. regression within one event is also unspecified. | (a) Window regression at level j fires only when **this event** adds an incorrect first-time response at level j (the mirror image of A6). Retention-gate regression fires only when D **decreased** in this event and D' < 0.50. (b) Order: regression is evaluated first. If it fires, no advancement in the same event. The thresholds, one-level cap and hysteresis are unchanged. |
| Q-11 | Gap (D-05) | Official weightage covering only **some** chapters (neither complete chapter-level nor section-level) is undefined. | Official is "available" only if it covers every active chapter (chapter or section level). Otherwise it is treated as unavailable (`IMP_OFFICIAL_INCOMPLETE`) and flagged for catalog review. |
| Q-12 | Gap (D-05 §3.5) | Topic-level PYQ share computation, and whether §3.3 (neutral share for new items) applies to topics, are unspecified. | Topic share = mean over qualifying years in which the chapter has mapped marks of (topic marks / chapter marks), mirroring the chapter rule. §3.3 applies at topic level too. |
| Q-13 | Gap (DEBT-05) | "One qualifying quiz unlocks" does not say which attempt kinds count. | An attempt unlocks only if it qualifies **and** resolves a required assessment or debt item (primary, topic focus, retry, debt-clearing). Extensions, baseline and post-log quizzes never unlock (consistent with EXT-05). |

---

## 8. Post-milestone audit (2026-10-11, commit `a61d0df`)

The audit of Milestones 1A–1D confirmed the P0/P1 findings below. Each row records where its resolution is specified.

| Finding | Priority | Issue | Resolution |
|---|---|---|---|
| F1 | P0 | On the event where D-03 reports exit, D-02 could still return an active schedule with a future due date. | The core applies the events in a fixed order and performs the exit transition on the same event ([D-23](DECISION_RECORDS/D-23_EVIDENCE_PIPELINE_AND_CYCLES.md) §2, D-02 C1, inv. 13). |
| F2 | P1 | TECHNICAL_ARCHITECTURE and FUNCTIONAL_SPEC define Assessment scoring (CMP-01…05) and Revision Debt (DEBT-01…09, Q-13), but `core/src` had neither. | Implemented as pure core modules exactly as specified, with QUALIFYING_SCORE and DEBT_LOCK_THRESHOLD in the parameter set. QUALIFYING_SCORE is now a single parameter that D-02's raw ladder also reads. Interpretations are listed in §8.1. The one genuine gap, the Day-0 required assessment, was raised as Q-33 and is now resolved. |
| F3 | P1 | `LocalDate` is a compile-time brand only. Invalid strings such as `2026-13-45` or `abc` reached the calendar arithmetic and could put NaN into state. | Every calendar computation validates its input at runtime: `toDayNumber`, the shared conversion behind `daysBetween`, `addDays` and `minLocalDate`, rejects malformed and impossible dates with `InvalidInputError`. State validators and creators check every stored date, so an invalid date can no longer enter retention, mastery, schedule or pipeline state. |
| F7 | P1 | Derived results exposed only `parameterSetVersion`, although §3.3 requires the model/engine version too. | A central `ENGINE_VERSION` (1.0.0, `core/src/version.ts`) is now carried by every derived core result and snapshot, alongside `parameterSetVersion` (TECHNICAL_ARCHITECTURE §3.3). `RDY_MODEL_VERSION_RECOMPUTE` names both versions. A test pins the value. |
| F8 | P1 | No golden replay covered D-01 → D-03 → D-02 through exit. | Committed fixtures (`core/test/fixtures/replay-fixtures.ts`), with expectations derived by hand from the records: the perfect path to exit (including the F1 regression), a failed review with ladder reset, regression and recovery, and exit → frozen → weak manual revision → re-entry → second-cycle exit (Q-29). |
| F6 | P1 | Several implemented behaviors had ambiguous or incomplete normative text. | Ratified as written in the code and tests (§8.1). Nothing in that list changes behavior. |

### 8.1 Ratified implementation interpretations

| Record | Interpretation (now normative) |
|---|---|
| D-02 §3.4 | C3's `min(existing next_due, today + I)` uses I after C4, C5 and C5a. C6 applies after it. The table order C1–C8 names the constraints and is not an evaluation order that would apply the `min` first. |
| D-03 §3.1 | Baseline L4 responses are not eligible evidence (A5 holds structurally). Trusted questions not marked exam-equivalent are not eligible at L3/L4. Only trusted questions can be exam-equivalent, and an official PYQ is L3 or L4. |
| D-03 §3.4 | When several windows qualify for window regression in one event, `MAS_REGRESSED` reports the lowest level j. The level still drops by exactly one. |
| CMP-01…05 | Points possible covers every presented question, and an unanswered question earns 0. Earned points come from deterministic scoring (A-03) with no negative marking, so negative values are rejected (A-02). An abandoned attempt has a score but never qualifies. Low-score recovery (CMP-03) is flagged for submitted attempts only. |
| DEBT-01 | A day's required assessment exists when an active Exam Prep LU is due or overdue (next due ≤ the day). It is evaluated on the schedules as they stood at the **start** of the day, because the day's own reviews move due dates. GDL, exited and inactive LUs never count. New learning does not make Day 0 required (Q-33, resolved). |
| DEBT-03, A-15 | Allowed targets by kind: primary and topic-focus primary target only the day's required assessment, or nothing. A retry may target the day's required assessment or a debt item (USER_FLOWS F8). A debt-clearing quiz must target a debt item. Every other kind has no target, and an attempt that claims one is rejected (EXT-05). A target that is already resolved or no longer outstanding changes nothing and does not unlock. |
| DEBT-01/04 | Days close in order, one at a time, and an attempt applies only to the open day. Missing a closure is an input error, never a silently skipped debt item. |
| Q-32 | CMP and DEBT have no specified reason codes. Their results report structured outcomes and transitions: item created or cleared, lock engaged or released (the `DebtLockEngaged` and `DebtLockReleased` events). |
| D-04 §3.7 | Baseline weighs 0.5 in A and P. X uses D-03 weights with m = 1 and excludes baseline L4. Responses count fully in each mapped topic, an LU contributes fully to each mapped topic, and duplicate topic ids count once. A includes repeats, while P and X are first-time only. M counts LUs with any applied evidence. Removed topic ids are ignored. On a first snapshot, an untouched chapter with evidence is rejected, and an assessment trigger with a changed structure is rejected. |
