# MARS — Functional Specification (V1)

> Status: Authoritative. This document defines **what the system does**. Rules carry stable IDs (e.g. `DEBT-03`) so code, tests and ADRs can reference them.
> Assumptions are marked **[A-nn]**, deferred decisions **[D-nn]**, and resolved contradictions **[C-nn]**. All three are catalogued in [FOUNDATION_AUDIT](FOUNDATION_AUDIT.md).
> Named parameters (e.g. `DEBT_LOCK_THRESHOLD`) are deterministic, versioned configuration. Values marked *TBD* must be set by an ADR before the rule is implemented.

---

## 0. Terminology

| Term | Meaning |
|---|---|
| **Exam journey** | A student's preparation for one exam with one attempt date. V1: at most one *active* journey. |
| **Syllabus topic** | An official unit of the syllabus inside a chapter. It is the finest *official* granularity. [A-04] |
| **Chapter** | An official syllabus grouping. It is the primary student-facing reporting unit. |
| **Learning Unit (LU)** | MARS's canonical, internally owned unit of learned knowledge. It maps to ≥ 1 syllabus topic (Exam Prep) or to none (GDL). |
| **Learning session** | One logged learning event from the intake form. |
| **Primary quiz** | The day's main assessment, either Recommended or Topic Focus. Governed by the time ceiling and the completion rules. |
| **Extension quiz** | An opt-in, separate assessment offered after, or instead of lengthening, the primary quiz. |
| **Submitted attempt** | An attempt the student finished (all presented questions answered or explicitly submitted). It produces evidence. |
| **Qualifying attempt** | A submitted attempt with score ≥ `QUALIFYING_SCORE` (35%). Only qualifying attempts clear revision debt. [C-02] |
| **Evidence** | Scored responses from submitted attempts, plus the answered responses of abandoned extension attempts (EXT-04). It is the only input that can change retention, mastery or displayed readiness. |
| **Active retention cycle** | The period in which an LU is automatically scheduled for assessment. |
| **Exited** | An LU that has met the exit conditions (§6.4). It is never automatically resurfaced. |
| **Day *n*** | *n* local calendar days after the LU's cycle anchor date (Day 0). [A-01] |

---

## 1. Modes

**MODE-01** V1 has two learning modes: **Exam Prep** and **General Daily Learning (GDL)**.

**MODE-02** A student has at most one active exam journey. Starting a second journey requires ending or archiving the first. *(Journey lifecycle details: [D-11].)*

**MODE-03** Exam Prep is strictly syllabus-bound. Every Exam Prep LU maps to ≥ 1 syllabus topic of the active syllabus.

**MODE-04** Learning that does not map to the active syllabus is detected, and MARS **proposes** moving it to GDL. The student approves, or picks one of the AI-identified syllabus topics instead (§3). Out-of-syllabus learning is never forced into Exam Prep.

**MODE-05** "Focus Mode" means two different things. They are distinct concepts [C-03]:
- **Topic Focus** (Exam Prep): the student chooses to concentrate today's primary quiz on a specific topic (§5.6).
- **GDL Focus Level**: `Off` (default) | `Light` | `Focused` | `Intensive`. This sets how strictly GDL learning is scheduled (§10).

---

## 2. Exam journey setup

**JRN-01** To start a journey, the student selects an **exam** and an **attempt date**.

**JRN-02** MARS strongly recommends an optional **baseline assessment** (§8). The student may skip it and start logging immediately.

**JRN-03** Exam data (syllabus, chapters, topics, official structure, sections, marks and question patterns where officially available) comes from the **official exam authority**. MARS never invents syllabus content. AI may help parse official documents into structure, and the result is validated before it becomes active (see [AI_BOUNDARIES](AI_BOUNDARIES.md)).

---

## 3. Learning intake

**LOG-01** Learning is logged through a structured form:

| Field | Required | Notes |
|---|---|---|
| Syllabus topic(s) | Yes (Exam Prep) | The student picks from the official syllabus. AI may suggest. |
| What was learned | No | Free text, extra context only. Never empty when given (Q-48). |
| Source | No | e.g. book, video, class. Not asked in the first release's form (Q-48). |
| Perceived difficulty | Yes | Self-report. |
| Learning depth | Yes | Self-report (e.g. overview / working / deep). Exact scale [D-21]. |
| Confidence | No | A prediction signal only (§3.1). |
| Notes / tags | No | |
| Time spent | No | Never required. It is not a knowledge signal. |

**LOG-02** After submission, the AI **proposes** a structuring: which existing LUs the session reinforces, which new LUs it creates, the LU→syllabus-topic mappings, and candidate prerequisite relationships. Deterministic validation accepts or rejects each proposal (see [AI_BOUNDARIES](AI_BOUNDARIES.md)).

**LOG-03** The student does not design the knowledge structure. If the mapping is ambiguous, MARS shows a **bounded choice** among AI-identified topics and the student picks from that list. The student cannot create arbitrary LUs or relationships.

**LOG-04** Logging learning **never** changes displayed readiness (overall or chapter). It may change internal scheduling and assessment priority. For example, a newly logged LU enters the active retention cycle with its Day-0 anchor.

**LOG-05** While the revision-debt lock is active (§7), new **Exam Prep** logging is blocked. GDL logging stays available.

**LOG-06** The student may take a quiz immediately after logging (§5.8).

### 3.1 Confidence

**CONF-01** Confidence is optional and treated as a **prediction**, not truth.

**CONF-02** When confidence and demonstrated performance diverge, demonstrated performance determines the model state. Confidence never changes retention or mastery values.

**CONF-03** A confidence mismatch is an input to adaptive scheduling and quiz selection. MARS may:
- explain the mismatch in plain language,
- recommend targeted review,
- select questions above the student's stated confidence level.

> Example: "Your confidence was high, but your demonstrated retention is currently lower. We recommend brushing up on TCP congestion control before your next attempt."

---

## 4. Knowledge structure

**KN-01** A Learning Unit is **not** a syllabus chapter. One LU may map to multiple syllabus topics, including topics in several chapters.

**KN-02** MARS owns the canonical knowledge structure. LU granularity is adaptive. MARS may merge or split LUs based on syllabus structure, conceptual dependency, exam relevance and independent testability. Merges and splits are versioned and preserve evidence lineage.

**KN-03** Student-facing reporting aggregates by **official chapter**. It never exposes hundreds of LU-level scores as primary information. LU detail can appear as drill-down evidence.

**KN-04** V1 knowledge relationships are **prerequisite** relationships. Each carries a criticality: `critical` or `non-critical`. Richer relationship types are future work.

### 4.1 Prerequisite handling

**PRQ-01** When learning is logged or a quiz is planned, MARS checks the target LU's prerequisites against current evidence.

**PRQ-02** If a prerequisite is **missing or weak** (no evidence, or retention/mastery below `PREREQ_WEAK_THRESHOLD` *TBD*):
- `critical` → **strongly recommend** learning or reviewing it first,
- `non-critical` → **warn** and let the student continue.

In both cases MARS explains **why** the prerequisite matters.

**PRQ-03** Prerequisite recommendations **never block** the student. The only hard gate in V1 is the revision-debt lock (§7). [C-13]

**PRQ-04** If existing evidence shows the prerequisite is well understood, MARS does **not** test it just because it is a prerequisite.

**PRQ-05** An exited LU is not automatically resurfaced for prerequisite reasons (§6.4). Its last known state is used for the check.

---

## 5. Assessment and quizzes

### 5.1 Question sourcing

**QS-01** Source hierarchy, strongest signal first:
1. Official PYQs,
2. Trusted question databases,
3. Practice material (where appropriate).

**QS-02** Every question carries its source type. Official PYQs are **always visibly distinguishable** from other questions. The PYQ label is set only from verified source metadata, never by AI.

**QS-03** MARS **never fabricates a PYQ**.

**QS-04** Question scarcity is handled by, in order: direct-topic questions → closely related concepts → a **smaller high-quality quiz**. MARS never lowers quality to hit a count.

**QS-05** AI-generated questions are **not** the fallback strategy. They are excluded from Exam Prep quizzes in V1. [A-09]

**QS-06** V1 questions are automatically and deterministically scorable (e.g. single/multiple choice, numeric answer). [A-03]

### 5.2 Difficulty and levels

**DIF-01** Difficulty authority: source-provided difficulty (primary) → AI analysis (validation/refinement, as a proposal) → student performance (calibration).

**DIF-02** Global question difficulty is calibrated only from **aggregate** performance across students, with a minimum sample `DIFFICULTY_CALIBRATION_MIN_N` (*TBD*, [D-13]). One student's performance never redefines global difficulty. It only affects that student's own model.

**DIF-03** Every question has a **mastery level**:

| Level | Name | Question type |
|---|---|---|
| L1 | Conceptual | Concept checks |
| L2 | Problem-based | Application / problem solving |
| L3 | PYQ | Official PYQs at standard difficulty |
| L4 | Tough exam-level PYQ | Official PYQs at high difficulty |

**DIF-04** L3 and L4 are preferentially served by official PYQs. When official PYQs for an LU at a level are insufficient (definition: [DR D-03](DECISION_RECORDS/D-03_MASTERY_MODEL.md)), **trusted exam-equivalent** questions may provide L3/L4 assessment evidence. Provenance always distinguishes official PYQs from exam-equivalent questions. Official PYQs carry the strongest exam-specific weight. Exam-equivalent questions never count toward the *PYQ Performance* metric and are never represented as PYQs. [C-06, resolved]

### 5.3 Adaptive quiz selection

**QZ-01** Quiz selection is deterministic, given its inputs and parameter version. It combines: question bank, retention state, knowledge graph, exam weightage, mastery, recent performance, question difficulty, question diversity and time budget.

**QZ-02** Selection pipeline (conceptual order):

```
candidate questions
→ syllabus filtering (active syllabus only; exited LUs excluded)
→ evidence availability (what we need to learn about)
→ retention priority (due / overdue / at-risk LUs)
→ exam importance (chapter/topic weightage)
→ mastery gaps (target the next level)
→ difficulty fit
→ diversity (concept, type, source; avoid near-duplicates)
→ time estimation (fit the budget)
→ final quiz
```

**QZ-03** Question count is fully adaptive. There is no fixed number.

**QZ-04** Selection must be explainable: every selected question records *why* it was chosen (e.g. "due Day-7 review", "L3 progression", "confidence mismatch").

### 5.4 Time budget

**TIME-01** Most primary quizzes should take under 15 minutes (`TARGET_DURATION_MIN = 15`).

**TIME-02** A primary quiz's estimated duration never exceeds `MAX_PRIMARY_DURATION_MIN = 20`. [C-05]

**TIME-03** If useful assessment would exceed 20 minutes, MARS asks whether the student has time for more:
- **Yes** → the primary quiz is built within 20 minutes and an **extension quiz** is offered for the rest.
- **No** → MARS prioritizes the highest-value assessment within 20 minutes. The rest is carried forward.

**TIME-04** The student can request more at any time ("I have more time"). This produces an extension quiz.

**TIME-05** Duration is estimated per question from question metadata and history (model [D-15]).

### 5.5 Extension quizzes

**EXT-01** Extension quizzes are adaptive and separate from the primary quiz.

**EXT-02** A **submitted** extension attempt counts as evidence.

**EXT-03** An extension may repeat a topic from the same day's primary quiz only if it targets a different concept, difficulty or question type.

**EXT-04** An **abandoned** extension has no penalty and no debt consequence. Its **answered** responses count fully as assessment evidence. Unanswered questions produce no evidence. An extension counts as abandoned when the student explicitly leaves it or when the local day closes, whichever comes first. [C-16, resolved; A-12]

**EXT-05** If the primary quiz was not completed, the normal debt rules apply (§7). An extension attempt never substitutes for an uncompleted primary quiz.

### 5.6 Topic Focus (Exam Prep)

**FOC-01** The student can switch the day's primary quiz from **Recommended** to **Topic Focus** on a chosen topic or chapter.

**FOC-02** Topic Focus changes what is concentrated on. It does not bypass the retention algorithm:
- selection still runs through the deterministic pipeline, weighted toward the focus topic,
- due items that are not assessed stay due and carry forward, and their delay affects scheduling normally,
- items whose further deferral would exceed `MAX_OVERDUE_TOLERANCE_DAYS` (*TBD*) may be included within the time budget. [C-11]

**FOC-03** A qualifying Topic Focus quiz counts as the day's primary quiz for debt purposes.

### 5.7 Completion and scoring

**CMP-01** Score = points earned / points possible for the attempt. No negative marking is applied when judging qualification. [A-02]

**CMP-02** A submitted attempt with score ≥ `QUALIFYING_SCORE = 35%` is **qualifying**. It:
- counts as completed,
- clears the required assessment or debt item it was issued for, if any (DEBT-03, §7),
- contributes evidence.

**CMP-03** A submitted attempt with score < 35%:
- is **not** completed and clears no debt,
- **still contributes evidence**, because poor performance is real evidence [C-02],
- triggers low-score recovery (§5.9).

**CMP-04** 35% is a completion threshold, **not** mastery. Nothing in the UI suggests otherwise.

**CMP-05** In an **abandoned** attempt of any kind (primary, retry, debt-clearing, extension), the **answered** responses are valid assessment evidence. Unanswered questions produce none. The abandoned attempt is **not completed**: it never qualifies, and the required assessment or debt item it was issued for stays unresolved (decision E, audit Q-05).

### 5.8 Cadence

**CAD-01** The normal cadence is **one primary quiz per day**.

**CAD-02** Allowed exceptions: an immediate retry after a < 35% attempt (§5.9), extension quizzes (§5.5), debt-clearing quizzes (§7, [A-05]), and the optional post-log quiz.

**CAD-03** A post-log quiz taken on Day 0 is valid evidence and may qualify, but it does **not** replace the Day-1 review. Retention needs an interval. [C-17] It is optional practice: skipping it never creates required-quiz debt (DEBT-01, audit Q-33).

### 5.9 Low-score recovery

**REC-01** After a < 35% attempt, MARS may apply any combination of:
- rescheduling the affected LUs sooner,
- targeted reinforcement questions,
- a prerequisite review recommendation,
- a change of question types,
- a targeted learning recommendation (optionally with source suggestions),
- other adaptive interventions justified by repeated evidence.

**REC-02** An **immediate retry** is allowed as an exception. It uses different questions where the bank allows. A qualifying retry clears the debt item. The retry limit is `MAX_IMMEDIATE_RETRIES` (*TBD*, [D-16]).

**REC-03** Repeated poor performance on the same LUs despite repeated logged learning (`REPEATED_FAILURE_COUNT` *TBD*) must escalate the intervention. For example: switch to prerequisites, lower the level, change the question type, or recommend a different source. MARS does not repeat the same experience.

**REC-04** Intervention selection is deterministic. AI may phrase explanations and suggest sources. It does not choose the intervention.

---

## 6. Retention and mastery

### 6.1 Retention estimate

**RET-01** Each LU in scope has a **RetentionState**: a deterministic estimate of current recall, derived only from evidence and elapsed time. Model: [DR D-01](DECISION_RECORDS/D-01_RETENTION_MODEL.md).

**RET-02** Retention inputs: prior retention, response correctness, question difficulty and level, response history, time since last assessment, mastery, confidence mismatch, revision delay and other *validated* performance signals. Self-reported study time is **not** an input.

### 6.2 Scheduling

**SCH-01** The baseline revision ladder is **Day 1 → Day 3 → Day 7 → Day 21** from the LU's cycle anchor (Day 0 = the date of the logged learning that started the cycle).

**SCH-02** The next review interval blends two components:

```
next_interval = 0.30 × raw_interval + 0.70 × adaptive_interval
```

- `raw_interval`: the fixed forgetting-curve ladder. It is affected by actual delay, since intervals are computed from the actual last assessment date and not the planned one.
- `adaptive_interval`: evidence-based (the RET-02 signals). Model: [DR D-02](DECISION_RECORDS/D-02_ADAPTIVE_INTERVAL.md).
- The weights (0.30 / 0.70) are named parameters.

**SCH-03** Missed scheduled assessments are **rescheduled**, never dropped. Delay feeds the raw component.

**SCH-04** A gap of up to ~3 days without assessment is tolerated. Beyond that MARS escalates nudges, and revision debt applies (§7).

**SCH-05** An LU cannot leave the active retention cycle before **Day 21** (§6.4).

**SCH-06** Scheduling decisions are deterministic, versioned and explainable ("Next review Tue 14 Oct: Day-7 step, adjusted earlier due to 58% accuracy on L2").

**SCH-07** **Calibration mode** (a ParameterSet property, on in V1): during each of an LU's cycles (the first, and every cycle started by a confirmed re-entry, EXIT-04), D1/D3/D7/D21 are hard reference **ceilings**. Adaptive scheduling may bring a review earlier, but never past the next uncovered checkpoint. Calibration mode ends only through a new parameter/model version, never per student. Day 21 remains the Level-4 exit minimum in all modes (decision A, [DR D-02](DECISION_RECORDS/D-02_ADAPTIVE_INTERVAL.md) C5a).

### 6.3 Mastery

**MAS-01** Each LU has a **MasteryState** with a current level L0–L4 (L0 = no demonstrated level yet).

**MAS-02** Level progression is based on retention and demonstrated performance at the current level. It needs sufficient evidence, never one lucky answer. It advances **at most one level per local day**, across all of that day's assessments, with no skipping (decision B, tightened by audit Q-45). Model: [DR D-03](DECISION_RECORDS/D-03_MASTERY_MODEL.md).

**MAS-03** Mastery may **regress** when evidence shows performance has dropped. Regression needs evidence of decline **in that assessment event**: a new incorrect answer at the affected level, or demonstrated retention falling below 50%. A correct answer never lowers the level. Regression is evaluated before advancement, and an event that regresses never also advances ([DR D-03](DECISION_RECORDS/D-03_MASTERY_MODEL.md) §3.4, audit Q-10).

**MAS-04** Clearing L4 needs repeated success at L4 as defined by `L4_CLEARANCE_CRITERIA` ([DR D-03](DECISION_RECORDS/D-03_MASTERY_MODEL.md) §3.5: ≥ 3 weighted first-time L4 answers, smoothed accuracy ≥ 0.70, no baseline evidence; the two-distinct-days condition was removed by audit Q-43). **One correct difficult answer is never sufficient.**

### 6.4 Exit from the retention queue

**EXIT-01** An LU exits the automatic retention queue only when **all** of these hold:
1. ≥ 21 days have passed since the cycle anchor (Day 21 reached),
2. L4 clearance (MAS-04) is achieved with evidence dated **on or after Day 21**,
3. the LU is in the active syllabus.

**EXIT-02** Once exited (the exit applies on the same assessment event that meets EXIT-01: the LU has no next review from that moment, [DR D-23](DECISION_RECORDS/D-23_EVIDENCE_PIPELINE_AND_CYCLES.md) §2):
- MARS **completely stops** automatically resurfacing it. There are no hidden maintenance quizzes, and it is not resurfaced for prerequisite checks or strong-topic sampling,
- the student can still revise it **manually**,
- its retention value is held at its exit value for readiness purposes. No automatic decay is applied. [C-07]
- re-logging or reinforcing learning on it does **not** start a new cycle or re-activate its schedule. Only a confirmed re-entry does (EXIT-04, audit Q-31).

**EXIT-03** Evidence from manual revision of an exited LU updates its state. It never re-activates the LU by itself. If it shows a material weakness **of that LU**, MARS **recommends** re-entering the cycle and the student confirms. [A-07]
- A material weakness is a weakness of an individual LU, not merely a low score on the whole assessment.
- The recommendation is guidance, not authorization. The student may also confirm re-entry for an exited LU **without** a recommendation (EXIT-04).
- The threshold for "material" and the trigger policy for showing the recommendation are **deferred** ([D-24]). Until then MARS computes no recommendation. (Audit Q-30.)

**EXIT-04** A confirmed re-entry starts a **fresh cycle** anchored on the confirmation date (Day 0):
- the revision ladder restarts at Day 1, and calibration ceilings apply again (SCH-07),
- mastery restarts at L0, and EXIT-01 (Day 21 and L4 clearance) must be met again in the new cycle,
- demonstrated retention and the memory estimate are **kept**. Re-entry is not evidence and never rewrites history.

Re-entry happens only through this explicit, student-confirmed transition. It needs no prior recommendation (Q-30), and re-logged learning never triggers it (Q-31). Model: [DR D-23](DECISION_RECORDS/D-23_EVIDENCE_PIPELINE_AND_CYCLES.md) §3–§4 (audit Q-29, Q-30, Q-31).

### 6.5 Strong topics

**STR-01** Consistently strong LUs get progressively lower assessment priority, within the Day-21 minimum and the L4 exit requirement.

**STR-02** A strong LU may be assessed **earlier** than scheduled only with meaningful evidence: a prerequisite dependency, unexpected performance evidence on related LUs, or an important exam-related change.

**STR-03** STR-02 applies only to LUs in the active cycle. It never applies to exited LUs. [C-14]

---

## 7. Revision debt

**DEBT-01** One **debt item** represents one **unfinished required assessment**. A *required assessment* is the primary quiz required on a day when Exam Prep assessment is due. If the local day closes without a qualifying attempt for it, the required assessment becomes a debt item. [A-05, resolved]
- A day is one on which assessment is due when at least one active Exam Prep LU is **due or overdue**. This is determined from the schedules as they stood at the **start** of the local day, before that day's assessments move their due dates.
- New Exam Prep learning counts from its first review (Day 1, SCH-01). A newly logged LU that is not yet due or overdue does **not**, by itself, make the Day-0 primary quiz required, and it creates no debt merely because it was logged that day. The optional post-log check (CAD-03) is practice: it cannot create required-quiz debt solely because of the new learning log, and as a post-log attempt it never resolves or unlocks anything (DEBT-05).
- The same rule applies to debt creation, the lock (DEBT-04/05) and which attempts resolve a required assessment (DEBT-03). (Audit Q-33.)

**DEBT-02** The due LUs of an unfinished assessment are **not lost**. They carry forward into later quiz selection with delay applied (SCH-03).

**DEBT-03** A qualifying attempt (≥ 35%) clears the **relevant** item:
- a primary quiz, or its immediate retry, clears that day's required assessment, so it never becomes debt,
- a **debt-clearing quiz** is issued for a specific outstanding debt item (the oldest by default) and clears that item.

A submitted attempt below 35% provides evidence but clears nothing.

**DEBT-04** **Lock:** three unresolved debt items trigger the lock. When the outstanding count reaches `DEBT_LOCK_THRESHOLD = 3` (on the increment that makes it ≥ 3), new Exam Prep learning logging is locked.

**DEBT-05** **Unlock:** completing one qualifying quiz of an unlock-capable kind (below) while locked unlocks logging, even if the count is still ≥ 3. The lock re-engages on the next increment while the count is ≥ 3. [C-10]
- Only a qualifying attempt that **resolves a required assessment or a debt item** unlocks. The unlock-capable kinds are primary (Recommended), primary Topic Focus, retry and debt-clearing.
- Extension, baseline, post-log, manual-revision and GDL attempts **never** unlock, whatever their score. Their answered responses still count as evidence.
- A qualifying primary quiz that resolves **today's** required assessment unlocks without reducing the outstanding count, since it clears no existing debt item. A qualifying debt-clearing quiz both unlocks and reduces the count by one. (Audit Q-13.)

**DEBT-06** While debt > 0, MARS offers optional **debt-clearing quizzes**. They are valid assessments (primary-type, built from the carried-forward LUs of the targeted item, re-prioritized for current state) and let debt move toward zero. [A-05, resolved]

**DEBT-07** Notifications nudge progressively toward clearing debt. The tone is positive pressure, never shaming (channels and cadence [D-08]).

**DEBT-08** The lock affects only new Exam Prep logging. Quizzes, the dashboard, manual revision and GDL are always available.

**DEBT-09** GDL never creates Exam Prep debt and never triggers the Exam Prep lock.

---

## 8. Baseline assessment

**BASE-01** Optional and strongly recommended at journey start. It spans the syllabus weighted by chapter importance, within a time budget (*TBD*, [D-20]; it may exceed 20 min only with the student's explicit consent).

**BASE-02** Baseline results are **initial evidence**, not permanent truth. They seed Retention/Mastery estimates at reduced weight (`BASELINE_EVIDENCE_WEIGHT` *TBD*) and are recalibrated as quiz evidence accumulates.

**BASE-03** The baseline does **not** start retention cycles, set Day-0 anchors or count toward Day-21/L4 exit. [C-12]

**BASE-04** The baseline produces the first ReadinessSnapshot.

**BASE-05** The baseline never creates debt, and skipping it has no penalty.

---

## 9. Exam readiness

**RDY-01** Exam Readiness is a deterministic, weighted composite. It is **not** a naive average.

**RDY-02** Hierarchy: **Exam Readiness → Chapter Readiness → Evidence → Knowledge Connections**.

**RDY-03** **Chapter Readiness** is the primary reporting unit. Each chapter shows its score and visible components:

| Component | Definition |
|---|---|
| Coverage | Share of the chapter's syllabus topics (importance-weighted) with **submitted assessment evidence**. Logged-but-unassessed topics do not count. [C-04] |
| Retention | Current retention of assessed LUs mapped to the chapter |
| Mastery | Level attainment of mapped LUs |
| Quiz accuracy | Recent accuracy on the chapter's questions |
| PYQ Performance | Accuracy on **official PYQs only** |
| Exam-level performance | Performance at L3–L4 |

It also shows the **main weakness** (the lowest-contributing topic or LU, named in syllabus terms). Component weights and formula: [DR D-04](DECISION_RECORDS/D-04_READINESS_MODEL.md).

**RDY-04** **Overall readiness** = the importance-weighted aggregate of chapter readiness. Recency enters through evidence (count-based windows, and delayed assessments measuring lower recall), never through the passage of time alone. Model: [DR D-04](DECISION_RECORDS/D-04_READINESS_MODEL.md).

**RDY-05** **Chapter importance** (model: [DR D-05](DECISION_RECORDS/D-05_CHAPTER_IMPORTANCE.md)):
- `official_share`: from the official exam structure/weightage. It is available only when every active chapter gets an unambiguous official share (chapter-level, section-level or a deterministic mix). Partial official data is treated as unavailable, never as zeros for unlisted chapters. The same applies to topics within a chapter (D-05 §3.1, §3.5, audit Q-11),
- `pyq_share`: from the historical PYQ distribution,
- if PYQ data is sufficient (`PYQ_SUFFICIENCY`: ≥ `PYQ_MIN_YEARS` = 3 **distinct** qualifying exam years. A year qualifies with ≥ 1 paper whose mapping is ≥ `MAPPING_MIN` = 0.80. Several papers in one year count once; [DR D-05](DECISION_RECORDS/D-05_CHAPTER_IMPORTANCE.md) §3.2, audit Q-18): `importance = mean(official_share, pyq_share)`,
- otherwise: `importance = official_share`,
- uncertainty stays internal. **No confidence or uncertainty indicator is shown to the student in V1.**

**RDY-06** **Update rule** [C-01, resolved]:
- Displayed readiness (overall and chapter) changes **only** on three triggers:
  - new assessment evidence (quiz, retry, extension, debt-clearing, baseline, including answered responses of abandoned attempts),
  - an official syllabus change (SYL-02, [C-08]),
  - a **model/parameter version change**, which recomputes readiness from stored immutable evidence. This is a derived-value recomputation, not a time effect (decision C).
- New PYQ data enriches the question bank and importance inputs but does **not** by itself change displayed readiness. It first takes effect at the student's next assessment, with an explicit reason code (decision D).
- It does **not** decrease merely because time passes. Internal retention and scheduling decay independently and are never displayed as readiness changes.
- Logging learning never changes displayed readiness.
- An assessment recomputes only the chapters its responses touch. All other chapters keep their displayed values (D-04).
- Every change is explained with reason codes.

**RDY-07** Every readiness value is stored as an immutable **ReadinessSnapshot** that records its trigger and inputs.

**RDY-08** MARS recommends when the student is ready to attempt **full mock tests** (`MOCK_READINESS_THRESHOLD` *TBD*, [D-06]). MARS does not host mock tests in V1.

**RDY-09** Readiness covers only the active exam journey and the active syllabus. GDL never affects readiness.

---

## 10. General Daily Learning

**GDL-01** Out-of-syllabus learning is placed in GDL only with student approval (MODE-04).

**GDL-02** Default (`Focus Level = Off`): quizzes are optional, there are no mandatory retention rules, no debt, and no lock.

**GDL-03** The student may set a GDL Focus Level (`Light` | `Focused` | `Intensive`). This applies the same deterministic retention engine at increasing strictness (scheduling adherence, reminder intensity). Parameter presets: [D-07].

**GDL-04** GDL has no exam readiness, no PYQ levels and no Exam Prep debt.

**GDL-05** GDL question sourcing follows QS-01…QS-04. Where no suitable questions exist, MARS says so instead of generating low-quality questions. The final sourcing strategy is [D-07].

**GDL-06** GDL is deliberately minimal in V1. Do not extend it without a product decision.

---

## 11. Official syllabus updates

**SYL-01** When the official authority publishes a syllabus change, it is ingested and validated. The new syllabus becomes active and the previous one is retained as history. Every active chapter must have at least one active syllabus topic in that version:
- Activation of a syllabus version that violates this is **rejected**.
- A catalog mutation that would make an active syllabus violate it is **rejected**.
- Readiness keeps a defensive check. If invalid data reaches it anyway, the calculation is rejected with `CATALOG_CHAPTER_WITHOUT_TOPICS` and no new readiness snapshot is produced. The chapter is never omitted, and no weights are invented (audit Q-15, Q-19).

**SYL-02** New topics become active. Removed topics stop contributing to readiness and to the active retention queue. Historical evidence is **kept**, not deleted.

**SYL-03** LUs mapped only to removed topics become inactive for Exam Prep. MARS may propose moving them to GDL.

**SYL-04** V1 keeps a simple *active version* pointer per exam. There is no complex version diffing or migration. [D-19]

---

## 12. Post-quiz summary

**POST-01** After every submitted primary or extension attempt, MARS shows:
- quiz score, with a qualifying / not-yet-qualifying status,
- **what was retained** (topics and LUs answered well),
- retention score and its change,
- mastery level(s) and any change,
- updated exam readiness and chapter readiness (with the reason),
- strengths and weaknesses,
- the next revision date(s),
- the next topic to learn for conceptual connectivity (from the knowledge graph),
- overall progress,
- the mock-test readiness recommendation (RDY-08),
- the next action (tomorrow's quiz, debt-clearing, retry, or targeted review).

**POST-02** Messaging follows positive pressure: celebrate, then point forward. Example: *"Congrats — you've retained 82% with this quiz today. Come back tomorrow to improve."*

---

## 13. Dashboard

**DASH-01** The dashboard shows, in priority order:
1. the **next recommended action**, the most prominent element,
2. overall exam readiness,
3. chapter readiness,
4. retention and mastery,
5. the evidence behind those values (drill-down),
6. knowledge connections (prerequisites, next-to-learn),
7. revision state and debt, shown when relevant and always when locked.

**DASH-01a** (Q-47; Q-56) A Progress section of the home page, after the dashboard and Log learning sections, shows the whole syllabus: the exam, days until the attempt, overall readiness, and for each chapter its readiness view and its topics and units with a status (coming soon, not started, in review, locked in). It reads stored state only and adds no scoring.

**DASH-02** The dashboard is not a metric wall. Each metric links to its evidence.

---

## 14. Notifications

**NOTIF-01** Nudges cover: the quiz due today, missed days (escalating after ~3 days), debt approaching the lock, lock active, and progress celebrations.

**NOTIF-02** Channels, frequency caps and quiet hours: [D-08].
