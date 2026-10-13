# D-04 — Exam Readiness Model

> **Status:** Accepted (design). Component weights are provisional until calibrated against mock and exam outcomes.
> **Amended 2026-09-26:** `model_version_change` trigger (decision C, audit Q-08). New PYQ/catalog data takes effect at the next assessment, with reason codes (decision D, audit Q-09).
> **Amended 2026-10-10:** a catalog with an active chapter but no active topic is rejected before calculation (audit Q-15). Such catalogs are also blocked at syllabus activation and catalog mutation, and the readiness check remains as a defensive guard (audit Q-19).
> **Amended 2026-10-10 (audit Q-27, raised during Milestone 1D):**
> - Invariant 4 no longer promises that correctness moves every displayed value monotonically. The formulas are unchanged.
> - Four cases are documented explicitly: exam-equivalent weights in X (§3.1, §3.2), chapter component averages (§3.4), an all-wrong attempt on a newly covered topic whose LU carries evidence from another topic (§5), and coverage as evidence availability (§3.4).
> - Examples 1–2 use unrounded intermediates.
> **Amended 2026-10-11:** the implemented interpretations of evidence eligibility, baseline and exam-equivalent weights, topic sharing, removed topics and first-snapshot requirements are ratified in §3.7. No formula changes.
> **Rules served:** RDY-01…09 (C-01 resolved), KN-03, LOG-04, EXIT-02, SYL-02, BASE-04, DASH-01, POST-01.
> **Depends on:** [D-01](D-01_RETENTION_MODEL.md) (D), [D-03](D-03_MASTERY_MODEL.md) (level, M), [D-05](D-05_CHAPTER_IMPORTANCE.md) (chapter importance I_c, topic weights ω_t).
> **Date:** 2026-09-26

---

## Context

Readiness must:
- be a weighted composite, not a naive average,
- report primarily by official chapter, with visible components and a main weakness,
- weight by importance,
- change **only** after assessment evidence or an official syllabus-model change, and **never** decrease merely because time passes (C-01),
- never rise from logging.

## Decision

**Readiness is a pure function of evidence, catalog and parameters. It has no clock input.**

```
q_t          = Σ_k w_k · comp_k(t)                   per covered syllabus topic   (uncovered: q_t = 0)
Readiness_c  = Σ_t ω_t · q_t / Σ_t ω_t                per chapter  (= Coverage_c × Quality_c)
Readiness    = Σ_c I_c · Readiness_c                  overall      (Σ_c I_c = 1)
```

Snapshots are produced only on three triggers: `assessment` (touched chapters only), `syllabus_change` (all chapters) and `model_version_change` (all chapters, recomputed from stored immutable evidence).

Why this shape:
- **Coverage × Quality** is interpretable: "You've demonstrated 80% of this chapter, and within that your quality is 77% → 61%."
- It is conservative, because unassessed material contributes zero.
- Removing time from the formula makes C-01 hold **by construction** rather than by a rule that could be bypassed.
- Recency still matters: component windows are count-based (the newest evidence replaces the oldest), and delayed reviews measure lower recall.

Rejected alternatives:
- **Time-decayed readiness.** Excluded by C-01.
- **Naive averages.** Excluded by RDY-01.
- **Probabilistic pass-likelihood models.** Need outcome data MARS does not have yet (§14).

---

## 1. Inputs

| Input | Source |
|---|---|
| Active syllabus: chapters c, topics t, topic weights ω_t, chapter importance I_c. Precondition: every active chapter has ≥ 1 active topic (§5) | Exam Catalog, D-05 |
| Per LU: D, W_cum (D-01), level (D-03), mapped topics, status (`active` / `exited` / `inactive`) | Derived state |
| Responses mapped to each topic: correctness, level, source type, first-time flag, baseline flag, order | Assessment facts |
| Bank availability per topic: has official PYQs? has any L3/L4 questions? | Question Bank |
| Trigger: `assessment` (with its attempt) or `syllabus_change` | Event |
| Previous snapshot | ReadinessSnapshot |

**Not inputs:** the clock, learning logs, confidence, self-reported study data, AI output.

## 2. Outputs

An immutable **ReadinessSnapshot** containing:
- overall readiness, and per chapter: readiness, Coverage, Retention, Mastery, Quiz accuracy, PYQ Performance, Exam-level performance, main weakness,
- per topic: q_t and components (drill-down evidence),
- importance values used, input evidence references, parameter and model versions, trigger, touched chapters,
- reason codes (§9).

## 3. Formulation

### 3.1 Evidence sufficiency factor

```
φ(n) = min(1, n / N_FULL)          N_FULL = 3
```

**Full credit requires at least 3 answers' worth of evidence.** One correct answer gives 33% credit, not 100%. Accuracy components use the equivalent form `Σ w·c / max(Σ w, N_FULL)` (= accuracy × φ(Σ w)). Retention uses correct evidence only (§3.2), so a wrong answer never raises R.

**Windows with unequal weights (Q-27).** For a fixed set of responses, adding a wrong answer never raises an accuracy component, and adding a correct one never lowers it. The A, P and X windows, however, are count-based, and their responses can carry different weights: in X, official PYQ 1.0 vs exam-equivalent 0.8; in A and P, baseline 0.5. When a new response evicts an older response of a different weight, the component can move against the new answer's correctness:
- A **correct** exam-equivalent answer can **lower** X. Window `[✓1.0, ✗1.0 ×5]` gives 1/6 ≈ 0.167. Adding `✓0.8` evicts the `✓1.0` and gives 0.8/5.8 ≈ 0.138.
- A **wrong** exam-equivalent answer can **raise** X. Window `[✗1.0, ✓1.0, ✗1.0 ×4]` gives 1/6. Adding `✗0.8` evicts the first `✗1.0` and gives 1/5.8 ≈ 0.172.

This follows from the specified weights and windows. Both are kept unchanged.

### 3.2 Topic components (for a covered topic t)

A topic is **covered** if it has ≥ 1 answered assessment response mapped to it, including baseline responses (C-04). Logged-but-unassessed topics are not covered.

| Component | Definition | Window / weights |
|---|---|---|
| **R_t** Retention | If LUs mapped to t have retention evidence: the **simple mean** over those LUs of `R_eff = D × min(1, C_cum / N_FULL)`, where `C_cum` is the LU's cumulative correct-weighted evidence (Σ w·c from D-01). Otherwise (baseline-only topic): `Σ v·c / max(Σ v, N_FULL)` over baseline responses. | Exited LUs use their frozen values (EXIT-02). The credit factor uses **correct** evidence only, so wrong answers can never raise R. The simple mean stops evidence volume from shifting weight between LUs. |
| **M_t** Mastery | Mean `M` (D-03) over LUs mapped to t **that have evidence** | Unassessed LUs are excluded, so logging can never move readiness. |
| **A_t** Quiz accuracy | Weighted accuracy × φ(weight) | Last 10 responses on t, all levels and sources (baseline 0.5). |
| **P_t** PYQ Performance | Weighted accuracy × φ(weight) | Last 6 **first-time official-PYQ** responses only. |
| **X_t** Exam-level performance | Weighted accuracy × φ(weight) | Last 6 first-time L3/L4 responses, PYQ 1.0 and exam-equivalent 0.8 (D-03). Because the weights differ, a correct exam-equivalent answer can lower X and a wrong one can raise it (§3.1, Q-27). |

If a component has no evidence yet, it is **0** (conservative).

### 3.3 Topic quality and weight redistribution

```
Base weights:  w_R = 0.30, w_M = 0.25, w_P = 0.20, w_X = 0.15, w_A = 0.10
```

**Structural unavailability** (a bank property, not a student property):
- The topic has **no official PYQs** in the bank → w_P moves to w_X.
- The topic has **no L3/L4 questions at all** → w_P + w_X are redistributed to R, M and A in proportion to their weights.

"No evidence yet" ≠ "unavailable". Missing evidence scores 0. Missing content redistributes weight.

```
q_t = w_R·R_t + w_M·M_t + w_P·P_t + w_X·X_t + w_A·A_t      ∈ [0,1]
```

### 3.4 Chapter

```
Readiness_c = Σ_{t∈c} ω_t · q_t / Σ_{t∈c} ω_t              (uncovered topics: q_t = 0)
Coverage_c  = Σ_{covered t} ω_t / Σ_{t∈c} ω_t
Component_c = ω-weighted mean of that component over covered topics  (displayed)
Main weakness_c = argmax over covered t of ω_t · (1 − q_t)   (tie → lower q_t, then syllabus order)
```

With uniform weights, `Readiness_c = Coverage_c × Quality_c`. Displayed components are explanatory aggregates of the same inputs.

**Coverage measures evidence availability, not correctness (Q-27).** A topic becomes covered as soon as it has an answered response, right or wrong. Coverage therefore rises after an incorrect attempt that adds a topic's first answered response. It never decreases except on `syllabus_change` (invariant 6), and it carries no correctness guarantee.

**Component averages follow the covered set (Q-27).** `Component_c` is an ω-weighted mean over **covered** topics only. When the covered set changes, the mean is taken over a different set of topics and can move in either direction, whatever the answers' correctness. For example, if a covered topic has A = 1.0 and a newly covered topic has A = 0.333, Quiz accuracy for the chapter falls, while `Readiness_c` rises because the new topic no longer contributes 0. The averaging formula is unchanged.

Baseline-only topics are covered and use baseline evidence at half weight (§3.2). As LU evidence arrives, it replaces baseline values (R_t switches to LU-based) and outweighs them in the windows (BASE-02).

### 3.5 Overall

```
Readiness = Σ_c I_c · Readiness_c         (active chapters; Σ I_c = 1; uncovered chapters contribute 0)
```

If no chapter is covered, the overall readiness is **"not yet assessed"**, not 0%. A chapter with Coverage 0 is shown as "not yet assessed", but counts as 0 in the overall number.

### 3.6 Update protocol (C-01 by construction)

| Trigger | Recomputed | Unchanged |
|---|---|---|
| `assessment` (quiz, retry, extension incl. abandoned-with-answers, debt-clearing, baseline) | **Touched chapters**: chapters containing (a) topics of answered questions, or (b) topics mapped to any LU whose state this attempt changed | All other chapters keep their previous displayed values exactly |
| `syllabus_change` (SYL-02) | All chapters. Importance is recomputed (D-05). | — |
| `model_version_change` (decision C) | All chapters. All derived state (D-01, D-03, D-04) is **recomputed from stored immutable evidence** under the new model/parameter version. | — |
| New PYQ data or other question-bank/importance-input updates (decision D) | **Nothing immediately.** The updated importance and bank availability are used from the student's **next** `assessment` snapshot: the overall aggregate uses the current importance, and touched chapters use current bank availability. | Everything, until the next assessment |
| Learning logged, day closed, time passing | **Nothing** | Everything |

Recomputing under a new model version is a **derived-value recomputation**, not a time effect: it uses the same immutable evidence and no clock. Every snapshot records its parameter/model version, and so does every chapter entry.

When an `assessment` snapshot uses importance or bank availability that differs from the previous snapshot, the resulting change must carry `RDY_IMPORTANCE_UPDATED` or `RDY_BANK_AVAILABILITY_CHANGED` (decision D).

### 3.7 Ratified interpretations (2026-10-11)

These rules were implemented and tested in Milestone 1D but stated only implicitly above. They are now normative. None changes a formula.

**Evidence eligibility per component.**

| Component | Responses that count | Weight per response |
|---|---|---|
| Coverage | Any answered response mapped to the topic: first-time or repeat, any level, any source, baseline included | — |
| A_t | The last 10 answered responses on the topic, including repeats, all levels and sources | baseline 0.5, otherwise 1 |
| P_t | The last 6 **first-time** official-PYQ responses | baseline 0.5, otherwise 1 |
| X_t | The last 6 **first-time** L3/L4 responses that D-03 §3.1 makes eligible | D-03 `v` with m = 1: PYQ 1.0, exam-equivalent 0.8, × 0.5 for baseline at L3. Baseline L4, practice, and trusted questions not marked exam-equivalent are excluded (D-03 §3.1). |
| R_t | LUs mapped to the topic with D defined. When none has D: the topic's baseline responses (§3.2) | — |
| M_t | LUs mapped to the topic that have **any** applied evidence: D-01 W_cum > 0, or any D-03 event (a baseline-only or repeats-only event included) | — |

**Topic sharing.**
- A response mapped to several topics counts at **full weight in each** topic's Coverage, A_t, P_t and X_t. There is no 1/n split at topic level, because the 1/m split is an LU-level rule (D-01, D-03).
- A topic listed twice in one response counts once.
- An LU mapped to several topics contributes its full R and M to each. Chapters remain weighted means, so nothing is double-summed in the overall number (C-15).

**Removed topics (SYL-02).** Topic ids that are not active in the catalog are ignored. This applies to responses, LU mappings and touched-chapter detection. A response whose topics are all removed contributes nothing, and an error is never raised for it.

**First snapshot and structure.**
- With no previous snapshot, an `assessment` snapshot computes its touched chapters. Untouched chapters without evidence are "not yet assessed". An untouched chapter that already has evidence is rejected, because its value was never displayed and a non-touching assessment cannot introduce it.
- An `assessment` trigger whose chapter or topic structure differs from the previous snapshot is rejected: a structure change needs `syllabus_change`.
- `syllabus_change` and `model_version_change` recompute every chapter.

## 4. Normalization

All components, q_t, Readiness_c and overall readiness are in [0,1] and displayed as whole percentages. `Σ w_k = 1` after redistribution. `Σ_c I_c = 1` and ω_t are normalized within each chapter (D-05).

## 5. Boundary conditions

| Case | Result |
|---|---|
| Brand-new journey, no baseline | "Not yet assessed" everywhere. |
| Every covered topic perfect with full evidence, full coverage | Readiness = 1.0 (achievable). |
| One correct answer on a new topic | q_t ≤ 0.333 (φ = 1/3). Readiness rises only modestly. |
| Answered but all wrong on a new topic, whose LUs have no evidence | Covered with q_t = 0. Readiness is unchanged. Coverage rises (evidence availability, not correctness), and quality falls to match. |
| Answered but all wrong on a new topic, whose LU already carries evidence from **another** topic | Covered. R_t and M_t are LU-based (§3.2), so the topic inherits that LU's retention and mastery: q_t > 0, and `Readiness_c` can **rise** although every answer was wrong (Q-27). Example: an LU spans topics a and b with D = 1, C_cum = 3, level 2 of 4. After a wrong first answer on b, D = 0.6 and b is covered with R_b = 0.6 and M_b = 0.5. Chapter readiness with ω = 0.5/0.5 goes from 0.5 × q_a(before) to 0.5 × q_a(after) + 0.5 × q_b, a net increase. This is the specified formula's result. It is documented, not hidden. |
| A correct exam-equivalent answer, or a wrong one | Can lower or raise X respectively through window eviction with unequal weights (§3.1, Q-27). |
| A topic becomes covered | Coverage rises. Chapter component averages can fall or rise because the covered set changed (§3.4, Q-27). |
| Exited LU | Frozen D and level 4 contribute unchanged. |
| LU mapped to topics in two chapters | Contributes to both. Each chapter is still a weighted mean, so nothing is double-summed in the overall number (C-15). |
| Topic removed by syllabus change | Excluded, and ω renormalized. Its history is kept (SYL-02). |
| Active chapter with no active SyllabusTopic (e.g. all its topics removed) | **Invalid catalog** (DOMAIN_MODEL Chapter invariant, audit Q-15, Q-19). It should never get here: SYL-01 rejects activating such a syllabus and rejects mutations that would create one. As a **defensive guard**, readiness validates the catalog before any calculation and rejects it with `CATALOG_CHAPTER_WITHOUT_TOPICS`. No new snapshot is produced. The chapter is never silently omitted, no topic weights are invented, and `Σ_{t∈c} ω_t = 0` is never divided by. The catalog stays unusable for readiness until corrected. |

## 6. Minimum-data behavior

The φ factor and zero-for-missing give a monotone, conservative ramp: nothing is shown until any evidence exists, partial credit appears with small evidence, and full credit needs ≥ 3 answers per component. There are no uncertainty indicators (RDY-05). The conservatism lives in the numbers.

## 7. Evolution over repeated assessments

- Coverage grows as assessed topics accumulate (it never shrinks except on a syllabus change).
- A, P and X track the latest 10/6/6 responses. Improvement shows quickly, and old mistakes age out by being replaced, not by time.
- R follows D-01's D. M follows D-03 levels, including regression.
- As L3/L4 evidence accumulates, the exam-oriented components (P + X = 35%) become the main differentiator between "remembers basics" and "exam-ready".

## 8. Missed assessments

A missed assessment changes **nothing displayed**. There is no snapshot. The next assessment of an affected chapter measures whatever was forgotten (lower p → lower D and accuracy), and only then does readiness move. The dashboard shows each chapter's "last assessed" date and surfaces due reviews through the next-action card (DESIGN_PRINCIPLES §4).

## 9. Reason codes

| Code | Template |
|---|---|
| `RDY_UPDATED_FROM_QUIZ` | "Updated from today's quiz ({chapters})." |
| `RDY_CHAPTER_UP` / `RDY_CHAPTER_DOWN` | "{chapter}: {old}% → {new}% — {top component change}." |
| `RDY_COVERAGE_GAINED` | "You've now demonstrated {topic} — coverage {old}→{new}%." |
| `RDY_MAIN_WEAKNESS` | "Main weakness: {topic} ({component} {value}%)." |
| `RDY_NEEDS_MORE_EVIDENCE` | "{topic}: {k} more answers for full credit." |
| `RDY_NEW_LU_ASSESSED` | "You've started proving {lu}; it counts in full after a few more answers." Used when newly assessed material lowers a topic average. |
| `RDY_PYQ_UNAVAILABLE` | Internal: weight moved from PYQ to exam-level (no official PYQs for this topic). |
| `RDY_EXAM_LEVEL_UNAVAILABLE` | Internal: exam-level weight redistributed (content gap). |
| `RDY_SYLLABUS_CHANGE` | "The official syllabus changed ({added}, {removed}) — readiness recalculated." |
| `RDY_NOT_YET_ASSESSED` | "Take a quiz to see your readiness here." |
| `RDY_MODEL_VERSION_RECOMPUTE` | "Readiness recalculated from your existing results under an updated model (version {old} → {new})." |
| `RDY_IMPORTANCE_UPDATED` | "Updated exam weighting (new past-paper data) is now reflected: {chapters}." |
| `RDY_BANK_AVAILABILITY_CHANGED` | "New exam-level questions are available for {topic}; its readiness now includes them." |

## 10. Worked examples

**Example 1: chapter readiness with visible components.** Chapter *Transport Layer*, four topics (ω from D-05). Component values already include φ.

| Topic | ω | R | M | P | X | A | q_t | ω(1−q) |
|---|---|---|---|---|---|---|---|---|
| TCP basics | 0.30 | 0.90 | 0.75 | 0.80 | 0.80 | 0.90 | 0.828 | 0.052 |
| Congestion control | 0.30 | 0.70 | 0.50 | 0.50 | 0.55 | 0.70 | 0.588 | **0.124** |
| UDP | 0.20 | 0.95 | 1.00 | 0.90 | 0.90 | 0.95 | 0.945 | 0.011 |
| Socket API | 0.20 | — | — | — | — | — | 0 (uncovered) | — |

Example: q(TCP) = 0.3·0.90 + 0.25·0.75 + 0.2·0.80 + 0.15·0.80 + 0.1·0.90 = **0.8275** (shown as 0.828). q(Congestion) = **0.5875** (shown as 0.588). The table shows q rounded to three decimals; calculations use the unrounded values.

Displayed:

> **Transport Layer — 61%**
> Coverage 80% · Retention 84% · Mastery 72% · PYQ Performance 71% · Exam-level 73% · Quiz accuracy 84%
> Main weakness: **Congestion control**

Check: Readiness = (0.3·0.8275 + 0.3·0.5875 + 0.2·0.945)/1.0 = **0.6135**, and Coverage × Quality = 0.80 × 0.766875 = 0.6135.

**Example 2: overall readiness, and what an assessment changes.**

| Chapter | I_c (D-05) | Readiness_c |
|---|---|---|
| Transport Layer | 0.25 | 0.614 |
| Network Layer | 0.35 | 0.620 |
| Security | 0.15 | 0.400 |
| Application Layer | 0.25 | not yet assessed (0) |

Overall = 0.25·0.614 + 0.35·0.620 + 0.15·0.400 + 0 = **0.430 → 43%**. The naive mean of the four chapter scores would be 40.8%, and the mean of assessed chapters only would be 54.5% (overstated).

- **30 days pass without a quiz:** no snapshot. **43%** is still displayed, and the chapter cards show "last assessed 30 days ago".
- **Next day's quiz touches only Congestion control:** its components improve (R 0.70→0.80, P 0.50→0.65, X 0.55→0.65, A 0.70→0.78) and q rises to 0.6705. Transport Layer becomes 0.3·0.8275 + 0.3·0.6705 + 0.2·0.945 = **0.6384**, calculated from unrounded q values. (An earlier version showed 0.639, from q(TCP) rounded to 0.828.) Network and Security are **unchanged** (not touched). Overall = 0.25·0.6384 + 0.35·0.620 + 0.15·0.400 = 0.4366 → **44%**.

**Example 3: weight redistribution for content gaps.** Topic components R 0.80, M 0.50, X 0.60, A 0.80.
- No official PYQs exist for the topic: w_X = 0.15 + 0.20 = 0.35 → q = 0.3·0.8 + 0.25·0.5 + 0.35·0.6 + 0.1·0.8 = **0.655**.
- No exam-level questions at all: weights become R 0.4615, M 0.3846, A 0.1538 → q = **0.685**.
- In contrast, if official PYQs exist but the student hasn't answered any: P = 0 and q = 0.3·0.8 + 0.25·0.5 + 0 + 0.15·0.6 + 0.1·0.8 = **0.535**. Missing evidence costs the student. Missing content does not.

**Example 4: official syllabus change.** "Socket API" is removed from Transport Layer. ω renormalizes to 0.375 / 0.375 / 0.25. Readiness = 0.6135 / 0.80 = **0.767**, and overall = **0.469** (using Example 2's pre-quiz values). This is displayed with `RDY_SYLLABUS_CHANGE`: "Socket API was removed from the official syllabus — Transport Layer readiness recalculated."

**Example 5: minimum data.** A new topic with one correct official PYQ at L3: P_t = X_t = A_t = 1/max(1, 3) = 0.333. R_t = D × min(1, C_cum/3) = 1.0 × 0.333. M_t = 0 (L3 needs 3 answers). q_t = 0.3·0.333 + 0 + 0.2·0.333 + 0.15·0.333 + 0.1·0.333 = **0.250**, not 1.0.

## 11. Failure modes

| Failure mode | Mitigation |
|---|---|
| Stale readiness after long absence (the accepted C-01 trade-off) | "Last assessed" dates per chapter. Due reviews in the next action. Debt and nudges push assessment. |
| Coverage padded with cheap answers | Coverage alone scores nothing, because q_t reflects quality. All-wrong coverage adds 0, unless the topic's LUs already carry evidence from other topics: then the topic shows that LU-based retention and mastery (§5, Q-27). |
| Chapters with sparse PYQs showing volatile P | φ and windows. Weight moves to X only when PYQs are structurally absent. |
| Topic/LU mapping errors | Validated mappings. Replay after correction (the correction itself is not a trigger; the next assessment picks it up). |
| Weights mis-specified for a given exam | A single versioned weight set. Calibrate against mock/exam outcomes (§14). |
| A perfect quiz on brand-new material lowers a topic average (see invariant 4) | Honest (new material starts with partial credit), but can feel discouraging. The post-quiz summary leads with what was retained and uses `RDY_NEW_LU_ASSESSED`. |
| Model/parameter change silently alters readiness | Only via the explicit `model_version_change` trigger, with `RDY_MODEL_VERSION_RECOMPUTE`. |
| Catalog update (new PYQs) shifts the overall number at the next assessment | Carries `RDY_IMPORTANCE_UPDATED` / `RDY_BANK_AVAILABILITY_CHANGED` (decision D). |

## 12. Invariants

1. Readiness is computed without a clock. The same evidence, catalog and parameters give identical snapshots.
2. Snapshots exist only for triggers `assessment`, `syllabus_change` and `model_version_change`. Learning logs, time passing and question-bank updates never produce or alter a snapshot.
3. An `assessment` snapshot changes only touched chapters. Untouched chapter values are bit-identical to the previous snapshot.
4. **No blanket correctness monotonicity (Q-27).** Individual assessment correctness does not guarantee monotonic changes in all displayed readiness metrics. Coverage may increase whenever qualifying evidence is added, irrespective of correctness. Component averages and aggregate readiness may change in either direction when the covered-topic set, evidence-source weights or aggregation denominators change. All outputs must stay within their specified bounds (§4, invariant 5) and must be calculated by their documented formulas. No cross-snapshot monotonicity is guaranteed unless a specific invariant establishes it (e.g. invariant 6 for coverage; D-01 invariant 3 for D; D-03 invariant 2 for mastery levels).
   Explanation requirement, kept from the earlier invariant: when an LU's **first** evidence enters a topic's R/M averages with partial credit and lowers one of them, the change carries `RDY_NEW_LU_ASSESSED`.
5. `0 ≤ Readiness_c ≤ Coverage_c ≤ 1`.
6. Coverage never decreases except on `syllabus_change`.
7. PYQ Performance uses only official PYQ responses.
8. Uncovered topics contribute 0. An evidence-free journey shows "not yet assessed".
9. No uncertainty or confidence indicator is exposed (RDY-05).
10. A snapshot is never produced from a catalog in which an active chapter has no active topic. Such a catalog is rejected (`CATALOG_CHAPTER_WITHOUT_TOPICS`) before any value is computed, and no new snapshot is produced. This is a defensive guard behind activation and mutation validation (audit Q-15, Q-19).

## 13. Parameters

| Parameter | Value | Rationale |
|---|---|---|
| `w_R` Retention | 0.30 | MARS's core claim, and the densest evidence (measured on every review). |
| `w_M` Mastery | 0.25 | Depth of demonstrated capability. Partly overlaps with the exam-level components. |
| `w_P` PYQ Performance | 0.20 | The strongest exam-specific signal (sourcing hierarchy), so larger than X. |
| `w_X` Exam-level | 0.15 | Exam-level evidence including exam-equivalent questions. Together, P + X = 0.35 is the largest single family, as the most direct predictor of exam outcome. |
| `w_A` Quiz accuracy | 0.10 | Broad but least exam-specific (mostly L1–L2). It mainly adds stability. |
| `N_FULL` | 3 | The same "three answers" bar as D-03's exam-level N_MIN. The smallest sample that isn't a single-question fluke. |
| Windows A / P / X | 10 / 6 / 6 responses | Recent (about 2–4 sessions per topic) yet stable. Count-based, so time alone never matters. |

## 14. Calibration (future)

Once students report mock or exam results, fit the component weights (constrained: non-negative, summing to 1, w_P ≥ w_X) so that readiness predicts the actual score fraction. A new weight set is a new parameter version and applies per §3.6.

## 15. What must NOT be delegated to an LLM

- Any component, q_t, chapter or overall value
- Coverage decisions, choosing the main weakness, deciding touched chapters, or deciding weight redistribution
- Deciding when a snapshot is taken
- Interpreting "readiness" into a pass probability or rank

An LLM may phrase the chapter summary *from* the computed values and reason codes. It may not add claims (e.g. "you will pass").
