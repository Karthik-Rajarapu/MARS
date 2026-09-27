# D-05 — Chapter Importance and Topic Weighting

> **Status:** Accepted (design). Thresholds are provisional until tested against real exam catalogs (D-10).
> **Amended 2026-09-26:** new PYQ data never independently changes displayed readiness (decision D, audit Q-09).
> **Amended 2026-09-27:** official weightage must cover every active chapter (Q-11). Topic-level PYQ shares and new topics follow the chapter methodology (Q-12).
> **Rules served:** RDY-05, RDY-01, JRN-03, SYL-01/02, QS-02, AI_BOUNDARIES §3.
> **Consumed by:** [D-04](D-04_READINESS_MODEL.md) (I_c, ω_t) and quiz selection (exam importance).
> **Date:** 2026-09-26

---

## Context

Readiness must weight chapters by importance. The product fixes the two signals and how they combine:
1. **Official exam structure / weightage** from the exam authority,
2. **Historical PYQ distribution**.

When both exist and disagree, **average them**. When PYQ data is unavailable or weak, **official information is the baseline**. Uncertainty stays internal: nothing is shown to the student in V1.

This record makes "weak", "available" and "average" precise, and handles the realistic messy cases: section-level weightage only, new chapters, missing official weightage, and topics inside chapters.

## Decision

```
I_c = mean(official_share_c, pyq_share_c)     if both are available and PYQ data is sufficient
I_c = official_share_c                         if PYQ data is insufficient
I_c = floor(pyq_share_c)                       if no official weightage exists but PYQ data is sufficient
I_c = 1 / N                                    if neither signal exists
then normalize so that Σ_c I_c = 1 over active chapters
```

The same procedure, one level down, gives topic weights ω_t within each chapter.

Why:
- It is the literal product rule plus explicit, conservative fallbacks ordered **official > PYQ > uniform**.
- It is simple arithmetic on published data, so it is auditable by anyone with the syllabus and past papers.

---

## 1. Inputs

| Input | Notes |
|---|---|
| Official structure (active syllabus version) | Marks or question counts per chapter, **or** per section (with a chapter→section mapping), **or** none. Ranges allowed (e.g. "8–10 marks"). Always with a provenance reference. |
| PYQ papers | Per year: questions with marks and their **validated** chapter/topic mapping (AI may propose mappings; validation decides). Includes each paper's total marks and the mapped marks. |
| Chapter introduction info | The syllabus version in which a chapter first appeared (to detect chapters too new to have PYQ history) |
| Parameters | §13 |

## 2. Outputs

- `I_c` for every active chapter (Σ = 1)
- `ω_t` for every active topic within its chapter (Σ per chapter = 1)
- Internal only: `basis_c ∈ {official+pyq, official, pyq, uniform}`, the sufficiency record (years used, mapping fractions), and substitutions applied
- Reason codes (§9). They are internal and ops-facing. Students see importance only as ordering and emphasis (DESIGN_PRINCIPLES §2).

## 3. Formulation

### 3.1 Official share

```
chapter-level marks m_c available:   official_share_c = m_c / Σ m        (ranges → midpoint; question counts if marks absent)
section-level only (share S_k):      official_share_c = S_k / n_k        (equal split among the n_k chapters of section k)
none published:                      official unavailable
partial coverage:                    official unavailable (IMP_OFFICIAL_INCOMPLETE; flagged for catalog review)
```

Official weightage is usable **only when it covers every active chapter** (each at chapter level, or through a section with a share). Otherwise it is treated as unavailable (Q-11).

The equal split within a section is deliberate. Splitting by PYQ share would count the PYQ signal twice once it is averaged in below.

### 3.2 PYQ share

```
Years Y = the most recent PYQ_YEARS_WINDOW (10) papers with mapped_fraction_y ≥ MAPPING_MIN (0.80)
share_c,y     = mapped marks on c in year y / total mapped marks in year y     (multi-chapter questions split equally)
pyq_share_c   = mean over y ∈ Y of share_c,y                                    (each year counts equally)
PYQ sufficient ⇔ |Y| ≥ PYQ_MIN_YEARS (3)
```

- `mapped_fraction_y` = the share of year y's marks that map to the **current** syllabus. Papers dominated by removed or changed content are excluded, not guessed.
- Each year counts equally, so one unusually long paper cannot dominate.

### 3.3 Chapters too new for PYQ history

A chapter introduced fewer than `PYQ_MIN_YEARS` papers ago is **PYQ-unobservable**. Its absence from old papers says nothing about its importance. For such chapters (set N):

```
pyq_share_c := official_share_c                            for c ∈ N
pyq_share_c := pyq_share_c × (1 − Σ_{n∈N} official_share_n)    for observable chapters
```

Their PYQ share is neutral (equal to their official share), and observable chapters' PYQ shares are rescaled so the total remains 1. If official is also unavailable for a new chapter, it receives the uniform share `1/N_chapters` before normalization.

### 3.4 Combination

| Official | PYQ sufficient | `I_c` (before normalization) | basis |
|---|---|---|---|
| ✓ | ✓ | `(official_share_c + pyq_share_c) / 2` | official+pyq |
| ✓ | ✗ | `official_share_c` | official |
| ✗ | ✓ | `max(pyq_share_c, FLOOR)`, `FLOOR = 0.5 / N_chapters` | pyq |
| ✗ | ✗ | `1 / N_chapters` | uniform |

Then normalize: `I_c ← I_c / Σ I`.

- **The floor applies only to a PYQ-only basis.** A chapter in the official syllabus can be examined even if it never appeared in past papers. Without an official weightage to vouch for it, it gets at least half an equal share.
- When official data exists, averaging already guarantees a non-zero weight for officially weighted chapters.

### 3.5 Topic weights ω_t (within chapter)

The same table is applied to the topics of each chapter, with:
- official topic weightage (rarely published),
- PYQ topic shares computed with the **chapter methodology** (Q-12): over the qualifying years Y of §3.2 in which the chapter has mapped marks, `share_t,y = mapped marks on t / mapped marks on the chapter in year y` (multi-topic questions split equally), and `pyq_share_t = mean over those years`. Sufficiency is `≥ PYQ_TOPIC_MIN_QUESTIONS (10)` mapped PYQ questions in the chapter across the window (topics are much sparser than chapters),
- the §3.3 new-item rule applied to topics: a topic introduced fewer than `PYQ_MIN_YEARS` papers ago gets a neutral PYQ share equal to its official topic share, or the uniform topic share if none exists (Q-12),
- the uniform fallback `1/n_topics`, and the same floor rule for a PYQ-only basis.

### 3.6 When importance is recomputed

Importance is a catalog-level value. It is recomputed whenever its inputs change: a new syllabus or official structure, or new PYQ data. How it reaches **displayed** readiness depends on the cause:

| Cause | Effect on displayed readiness |
|---|---|
| New syllabus / official structure activated | A `syllabus_change` readiness trigger (D-04 §3.6). Explained. |
| New PYQ data ingested (decision D) | **None by itself.** It enriches the question bank and importance inputs. The updated importance is first used at the student's next `assessment` snapshot, with `RDY_IMPORTANCE_UPDATED`. |

Nothing about a student's own activity changes importance.

## 4. Normalization

- All shares are fractions in [0,1].
- Marks are preferred over question counts, because marks are what the exam rewards.
- `Σ_c I_c = 1` over **active** chapters, and `Σ_{t∈c} ω_t = 1` per chapter.
- Removed chapters and topics are excluded before normalization.

## 5. Boundary conditions

| Case | Behavior |
|---|---|
| Single-chapter exam | I = 1. |
| Official gives 0 marks to a listed chapter | Respected (0 if PYQ insufficient, otherwise pyq/2). Flagged for catalog review. |
| Official ranges | Midpoint. |
| Official weightage covers only some chapters | Treated as unavailable (Q-11). |
| All PYQ years fail the mapping threshold | PYQ insufficient → official. |
| Exactly 3 qualifying years | Sufficient (≥). |
| No PYQ at all for a chapter in a sufficient dataset | pyq_share = 0. With official: I = official/2. Without official: the floor applies. |
| Official and PYQ strongly disagree (20% vs 5%) | Averaged: 12.5%. No other adjudication (product rule). |

## 6. Minimum-data behavior

A brand-new exam with no PYQs and no official weightage gets uniform chapter weights. Each additional piece of official data or PYQ history moves the basis up the order uniform → pyq → official → official+pyq. The basis is stored internally so behavior can be audited, and it is never shown as uncertainty.

## 7. Evolution over time

Importance is static between catalog updates. Each new PYQ year slides the 10-year window (and may promote a PYQ-insufficient exam to sufficient at year 3). The student sees the effect only from their next assessment (§3.6). A new syllabus version recomputes everything for the active chapters.

## 8. Missed assessments

Not applicable. Importance does not depend on student behavior.

## 9. Reason codes (internal / ops)

`IMP_BASIS_OFFICIAL_PYQ`, `IMP_OFFICIAL_INCOMPLETE`, `IMP_BASIS_OFFICIAL_ONLY_PYQ_INSUFFICIENT` (years used, mapping fractions), `IMP_BASIS_PYQ_ONLY_FLOOR_APPLIED`, `IMP_BASIS_UNIFORM`, `IMP_SECTION_EQUAL_SPLIT`, `IMP_NEW_CHAPTER_NEUTRAL_PYQ`, `IMP_RANGE_MIDPOINT`, `IMP_YEAR_EXCLUDED_LOW_MAPPING`, `IMP_ZERO_OFFICIAL_FLAGGED`, `IMP_RECOMPUTED_EXAM_MODEL_CHANGE`.

For students, the explanation is only relative ("Network Layer carries the most weight in your exam").

## 10. Worked examples

**Example 1: both signals, sufficient PYQ.** Official marks share: [0.30, 0.30, 0.20, 0.20]. PYQ marks by chapter for 3 papers (each 100 mapped marks): [40, 20, 25, 15], [35, 25, 20, 20], [45, 15, 30, 10].
- pyq_share = [0.40, 0.20, 0.25, 0.15]
- I = mean → **[0.35, 0.25, 0.225, 0.175]** (sums to 1)

**Example 2: PYQ insufficient.** Only 2 papers qualify (a third maps only 70% to the current syllabus and is excluded). → I = official = **[0.30, 0.30, 0.20, 0.20]**, basis `official`.

**Example 3: no official weightage, PYQ sufficient, with floor.** 5 chapters, pyq_share = [0.40, 0.30, 0.20, 0.10, 0.00]. FLOOR = 0.5/5 = 0.10 → [0.40, 0.30, 0.20, 0.10, 0.10] → normalized **[0.364, 0.273, 0.182, 0.091, 0.091]**. The never-asked chapter still counts.

**Example 4: section-level official weightage.** Section A = 60% (Ch1, Ch2), Section B = 40% (Ch3). official_share = [0.30, 0.30, 0.40] (equal split within A). With sufficient pyq_share = [0.50, 0.20, 0.30]: I = **[0.40, 0.25, 0.35]**.

**Example 5: a new chapter.** Official = [0.25, 0.25, 0.25, 0.25]. Ch4 was added last year (PYQ-unobservable). The observable chapters' pyq_share = [0.50, 0.30, 0.20].
- pyq_share → [0.375, 0.225, 0.15, 0.25] (Ch4 neutral at its official 0.25, the others scaled by 0.75)
- I = **[0.3125, 0.2375, 0.20, 0.25]**. Ch4 keeps its full official weight instead of being halved by missing history.

## 11. Failure modes

| Failure mode | Mitigation |
|---|---|
| Wrong PYQ → chapter mappings (often AI-proposed) | Mapping is a validated proposal with provenance. Mapping fractions are audited. Corrections are an exam-model change. |
| Old papers from a restructured exam | Mapping threshold (0.80) and 10-year window. Excluded years are recorded. |
| Official weightage misread from documents | Catalog activation is a controlled, reviewable step (AI_BOUNDARIES §2). Provenance is required. |
| Exams with very few questions per paper (noisy shares) | The 3-year minimum. Equal-year averaging. Officially weighted chapters are protected by averaging. |
| Chapters starved by a PYQ-only basis | The floor. |
| Silent readiness shifts from catalog updates | Recompute only on explicit exam-model triggers, with explanations. |

## 12. Invariants

1. `I_c ≥ 0` and `Σ_c I_c = 1` over active chapters. `Σ ω_t = 1` within each chapter.
2. With basis official+pyq, `I_c` (before normalization) lies between official_share_c and pyq_share_c.
3. With an official basis, importance equals the official share exactly.
4. With a PYQ-only basis, every active chapter has `I_c ≥ FLOOR / Σ(before normalization)`, which is strictly positive.
5. Importance depends only on catalog data and parameters, never on any student's activity.
6. Removed chapters and topics have no importance and contribute nothing.
7. Deterministic: the same catalog and parameters give identical importance.
8. Importance uncertainty and basis are never shown to students (RDY-05).

## 13. Parameters

| Parameter | Value | Rationale |
|---|---|---|
| Combination | mean (0.5 / 0.5) | Product-fixed ("average them"). |
| `PYQ_MIN_YEARS` | 3 | The smallest number of papers that smooths single-year swings. With fewer, one paper would dominate the PYQ signal. |
| `PYQ_YEARS_WINDOW` | 10 | Typical depth of PYQ collections. Recent enough to reflect the current exam pattern. |
| `MAPPING_MIN` | 0.80 | A paper is used only if ≥ 80% of its marks map to the current syllabus, so the distribution describes the exam the student will actually take. |
| `FLOOR` | 0.5 / N | Half an equal share. It keeps officially listed but historically unasked material visible without letting it rival frequently tested chapters. |
| `PYQ_TOPIC_MIN_QUESTIONS` | 10 | Topic-level shares need more raw data than chapter shares. Ten questions over the window is the minimum for a non-trivial distribution. |

## 14. What must NOT be delegated to an LLM

- Computing shares, sufficiency, floors, substitutions or normalization
- Deciding which PYQ years qualify
- Reading official weightage into the catalog without validation (AI may *propose* a parsed structure, and activation is a controlled step)
- Accepting PYQ-to-chapter mappings without validation
- Adjusting importance by "judgment" (e.g. "this chapter feels important this year")
