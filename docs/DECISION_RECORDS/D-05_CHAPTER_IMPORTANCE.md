# D-05 — Chapter Importance and Topic Weighting

> **Status:** Accepted (design). Thresholds are provisional until tested against real exam catalogs (D-10).
> **Amended 2026-09-26:** new PYQ data never independently changes displayed readiness (decision D, audit Q-09).
> **Amended 2026-10-07:** official weightage is available only with complete, unambiguous coverage. Mixed chapter/section publication is allowed (audit Q-11). Topic-level PYQ shares, multi-topic splitting and new-topic neutrality are defined (audit Q-12).
> **Amended 2026-10-10 (consistency pass):**
> - §3.3 new-item rescaling is proportional and exact at both levels. It uses the uniform neutral share when official is unavailable.
> - A degenerate case with no observable PYQ history falls back to "PYQ insufficient".
> - Zero-sum official figures make official unavailable.
> - The calculation order is stated (§3.5).
> - Inputs are named as first-appeared syllabus versions.
>
> **Amended 2026-10-10 (audit Q-14, Q-15):**
> - Newness is defined as fewer than `PYQ_MIN_YEARS` qualifying exam years since the item's first-appeared version took effect. Zero-mark years count, and the count is separate from the share denominators (§3.3).
> - An active chapter without active topics is an invalid catalog (§5).
>
> **Amended 2026-10-10 (audit Q-17, Q-18):**
> - Historical PYQ shares of a chapter or topic use only papers dated on or after its first-appeared version's effective date. Pre-introduction papers are excluded, not counted as zeros. This amends Q-14's "historical share formulas are unchanged".
> - The §3.3 rescale also normalizes when no item is new.
> - `PYQ_MIN_YEARS` and `PYQ_YEARS_WINDOW` count distinct qualifying exam years.
>
> **Amended 2026-10-10 (audit Q-23–Q-26, approved during Milestone 1C):** the official measure is chosen per level (marks, then question counts, then percentages), and units are never combined. Unsectioned chapters contribute their own figure, and each section figure counts exactly once. An unexplained section residual makes official weightage unavailable. A chapter in several sections makes it unavailable even when the chapter has its own figure (§3.1, §3.5, §5, Example 6).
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
| Official structure (active syllabus version) | Marks or question counts per chapter, **or** per section (with a chapter→section mapping), **or** a mix of both (§3.1), **or** none. Optional official weightage per topic. Ranges allowed (e.g. "8–10 marks"). Always with a provenance reference. |
| PYQ papers | Per year: questions with marks and their **validated** chapter/topic mapping (AI may propose mappings; validation decides). Includes each paper's **exact calendar exam date** (required, compared with syllabus effective dates: on the date counts, before it does not), total marks and the mapped marks. |
| Chapter first-appeared syllabus version | The syllabus version in which a chapter first appeared (Chapter attribute, DOMAIN_MODEL). Its effective date `E_i` starts the newness count (§3.3). |
| Topic first-appeared syllabus version | The syllabus version in which a SyllabusTopic first appeared (SyllabusTopic attribute, DOMAIN_MODEL). Its effective date `E_i` starts the newness count (§3.3, §3.5). |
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
```

The equal split within a section is deliberate. Splitting by PYQ share would count the PYQ signal twice once it is averaged in below.

**Completeness (Q-11).** Official weightage is **available** only when every active chapter receives exactly one unambiguous official share. Missing or unlisted data is never read as a published zero. (A chapter the authority explicitly lists with 0 marks *is* covered, see §5.)

**Measure (Q-23).** A level is resolved in exactly one measure. The figures needed are all chapter-level and section-level figures at chapter level, and all topic figures at topic level (§3.5).
- Use **marks** if every needed figure is published in marks.
- Otherwise use **question counts** if every needed figure has a question count.
- Otherwise use **percentages of the exam** if every needed figure has one.
- Units are never combined in one calculation. If no single measure covers every needed figure, official weightage is unavailable (`IMP_OFFICIAL_INCOMPLETE`).
- Ranges resolve to their midpoint within the chosen measure.

**Mixed publication.** Chapter-level and section-level figures may be combined when they resolve to one deterministic share per active chapter:
- A chapter with its own chapter-level figure takes it.
- **Total (Q-24).** `T` = the own figures of the chapters in no section, plus each section's figure counted **exactly once**. A chapter with its own figure inside a section is covered by that section's figure and is not counted again.
- Every remaining chapter belongs to exactly one section. That section's figure, minus the chapter-level figures of its chapters, is split equally among its remaining chapters (the equal-split rule above).
- `official_share_c = value_c / T`. With chapter-level figures only, this is `m_c / Σ m`. With section-level figures only, it is `S_k / n_k`.

Official weightage is **unavailable** for the whole exam (`IMP_OFFICIAL_INCOMPLETE`), and flagged for catalog review, when any active chapter cannot be given a share this way. The §3.4 fallbacks then apply unchanged. That happens when:
- no single measure covers every needed figure (Q-23);
- a chapter is in no section and has no figure of its own;
- **a chapter is listed in more than one section, even if it also has its own figure (Q-26).** Its coverage would enter several section totals, so it is ambiguous;
- a section remainder is negative (its chapters' own figures exceed the section's figure);
- **a section's chapters all have their own figures, but those figures do not account for the section's figure (Q-25).** The positive residual has no chapter to absorb it. The chapter figures are **never** renormalized to hide the inconsistency.

Residuals are compared within the D-22 numerical tolerance. A residual whose magnitude is at most `1e-9 ×` the section figure is floating-point rounding, not an unexplained difference, and is treated as 0.

If the published figures sum to **zero**, no share is defined (`m_c / Σ m` has a zero denominator). Official weightage is then unavailable and flagged (`IMP_ZERO_OFFICIAL_FLAGGED`). The same applies to official topic figures within a chapter (§3.5).

### 3.2 PYQ share

```
qualifying paper p   ⇔ mapped_fraction_p ≥ MAPPING_MIN (0.80)
qualifying year y    ⇔ calendar exam year y has ≥ 1 qualifying paper
Y                    = the most recent PYQ_YEARS_WINDOW (10) qualifying exam years      (a set of distinct years)
PYQ sufficient       ⇔ |Y| ≥ PYQ_MIN_YEARS (3)                                          (distinct years, Q-18)

For an item i (chapter here, topic in §3.5) whose first-appeared syllabus version took effect on E_i (Q-17):
P_i,y         = the qualifying papers of year y with exam date ≥ E_i
Y^i           = { y ∈ Y : P_i,y ≠ ∅ }                                            (post-introduction years)
share_c,y     = mapped marks on c in P_c,y / total mapped marks in P_c,y           (multi-chapter questions split equally)
pyq_share_c   = mean over y ∈ Y^c of share_c,y                                    (each year counts equally)
```

- `mapped_fraction_p` = the share of paper p's marks that map to the **current** syllabus. Papers dominated by removed or changed content are excluded, not guessed. Qualification is judged per paper. A non-qualifying paper contributes nothing, even in a qualifying year.
- **Distinct years (Q-18).** Several qualifying papers from the same calendar exam year count as **one** year for `PYQ_MIN_YEARS`, `PYQ_YEARS_WINDOW` and newness (§3.3). Their marks are pooled in that year's share.
- Each year counts equally, so one unusually long paper cannot dominate.
- **Post-introduction window (Q-17).** An item's historical share uses only papers dated on or after `E_i`. A paper on `E_i` counts; a paper before it does not. The pre-introduction period is **not** counted as zero-share history. After introduction, a qualifying year in which the item received no marks still contributes a share of 0.
- When every item predates the oldest year in Y, `Y^i = Y` and `P_i,y` = all qualifying papers of y, so the result is the same as the pre-Q-17 formula.

### 3.3 Chapters too new for PYQ history

**Newness (eligibility for neutral treatment, Q-14).** For an item i (a chapter here, a topic in §3.5), let `E_i` be the effective date of i's first-appeared syllabus version:

```
opp_i = |{ y ∈ Y : P_i,y ≠ ∅ }|      (§3.2: distinct qualifying exam years with ≥ 1 qualifying paper dated ≥ E_i)
i is PYQ-unobservable (i ∈ N)  ⇔  opp_i < PYQ_MIN_YEARS
```

- Papers dated before `E_i` are excluded. A paper dated exactly `E_i` counts. Non-qualifying papers (mapping below `MAPPING_MIN`) never count. Several qualifying papers in one year count once (Q-18).
- A qualifying year **counts even if i received zero marks in it**. Newness measures qualifying opportunities to be asked since introduction, not whether i was asked.
- At exactly `opp_i = PYQ_MIN_YEARS`, the item is observable (strict `<`).
- The count uses the same qualifying paper set Y as the historical shares, so newness and history are judged on the same evidence base.
- `opp_i` decides **only** membership in N. It is never a share denominator and never depends on marks. Historical PYQ shares have their own formulas: §3.2 over `Y^c` for chapters, and §3.5 over `Y_c^t` for topics. Both use the same post-introduction paper sets `P_i,y` (Q-17). In the topic formula, a post-introduction year in which the chapter has marks but the topic has none contributes a share of 0, and a year with no chapter marks is excluded.

An item in N is **PYQ-unobservable**. Its absence from old papers says nothing about its importance. For such chapters (set N), and for all observable chapters:

```
neutral_c     = official_share_c if official weightage is available, else 1 / N_chapters     for c ∈ N
pyq_share_c  := neutral_c                                                                  for c ∈ N
pyq_share_c  := (pyq_share_c / Σ_{observable} pyq_share) × max(0, 1 − Σ_{n∈N} neutral_n)   for observable chapters
```

Their PYQ share is neutral: their official share, or the uniform share `1/N_chapters` if official is unavailable. Observable chapters' PYQ shares are rescaled in proportion to fill the remainder, so after substitution the PYQ shares sum to **exactly 1**. When the new chapters had no marks in past papers, `Σ_{observable} pyq_share = 1`, and this equals the earlier factor `(1 − Σ official_share_n)` (Example 5 is unchanged).

The rescale also applies when **N is empty** (`Σ neutral = 0`). It then only normalizes the observable shares. That matters when items have different post-introduction windows (Q-17), because their means are taken over different years and need not sum to 1. When every item predates the window, the shares already sum to 1 and the rescale changes nothing.

**No observable history (degenerate case).** If every observable item's PYQ share is 0 (whether or not N is empty), there is no history to fill the remainder. Rescaling cannot reach 1, and normalization would inflate the new items above their neutral share. With N empty, the rescale would divide by zero. The fallback then gives the same weights as before Q-17, because flooring all-zero shares gives uniform, and averaging them with official gives official. In that case the PYQ signal carries no observable information. PYQ is treated as **insufficient** at that level (`IMP_PYQ_NO_OBSERVABLE_HISTORY`), and the §3.4 "PYQ ✗" rows apply: basis `official` if official is available, otherwise `uniform`. Each new item then keeps exactly its neutral share. The rule is stated once for both levels. In practice it arises mainly for topics.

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
- PYQ topic shares from the same mapped questions, with sufficiency `≥ PYQ_TOPIC_MIN_QUESTIONS (10)` mapped PYQ questions in the chapter across the window (topics are much sparser than chapters),
- the uniform fallback `1/n_topics`, and the same floor rule for a PYQ-only basis.

**Official topic share (Q-11).** Official topic weightage is available for a chapter only when **every** active topic of that chapter has an unambiguous official figure in one common measure, chosen as in §3.1 (marks, then question counts, then percentages; units never combined, Q-23). Then `official_share_t = figure_t / Σ figures`. A partial topic list is treated as unavailable for that chapter (`IMP_OFFICIAL_INCOMPLETE`) and never read as zeros for the unlisted topics.

**PYQ topic share (Q-12).**

```
P_t,y         = the qualifying papers of year y with exam date ≥ E_t          (§3.2, Q-17)
Y_c^t         = { y ∈ Y : P_t,y ≠ ∅ and mapped marks on chapter c in P_t,y > 0 }
marks_t,y     = Σ over questions on t in P_t,y of (the question's marks on c, per §3.2) / (number of its mapped topics in c)
share_t,y     = marks_t,y / mapped marks on c in P_t,y
pyq_share_t   = mean over y ∈ Y_c^t of share_t,y              (each year counts equally; 0 if Y_c^t is empty)
```

- A question mapped to several topics splits its marks **equally** across those topics. For a question that also spans chapters, the chapter split of §3.2 comes first, so within one paper set each chapter's topic shares sum to 1.
- Years in which the chapter has no mapped marks are excluded, never counted as zeros.
- **Post-introduction window (Q-17).** Papers before the topic's `E_t` are excluded, never counted as zero-share history. After introduction, a qualifying year with mapped chapter marks and zero marks for the topic contributes a share of 0.
- If `Y_c^t` is empty (the chapter had no mapped marks in any post-introduction year), `pyq_share_t = 0`, as for any item with no PYQ marks (§5). The §3.3 rescale and the degenerate-case rule then apply as usual.

**Topics too new for PYQ history (Q-12).** §3.3 applies to topics, using the topic's first-appeared syllabus version. A topic with `opp_t < PYQ_MIN_YEARS` (§3.3 newness rule) is PYQ-unobservable (set N_c):

```
neutral_t     = official_share_t if official topic weightage is available, else 1 / n_topics     for t ∈ N_c
pyq_share_t  := neutral_t                                                                      for t ∈ N_c
pyq_share_t  := (pyq_share_t / Σ_{observable} pyq_share) × max(0, 1 − Σ_{n∈N_c} neutral_n)    for observable t
```

The observable topics' historical shares are rescaled in proportion to fill the remainder, so the topic PYQ shares sum to exactly 1. As in §3.3, the rescale also applies when N_c is empty. If every observable topic's share is 0, the §3.3 degenerate-case rule applies: topic PYQ is treated as insufficient for that chapter (`IMP_PYQ_NO_OBSERVABLE_HISTORY`), and ω uses the official topic share if available, otherwise `1/n_topics`. In every other case the §3.4 combination, floor and normalization apply unchanged.

**Calculation order (chapters and topics alike):**
1. Official shares (§3.1 or above), including the completeness and zero-sum checks.
2. Historical PYQ shares (§3.2 or above), each over the item's post-introduction papers (Q-17), and sufficiency in distinct qualifying years (Q-18). Newness `opp_i` (§3.3) is computed separately.
3. New-item substitution and proportional rescale (§3.3), also when there are no new items. If the degenerate case applies, PYQ becomes insufficient.
4. Combination by basis (§3.4), with the floor only on a PYQ-only basis.
5. Final normalization `I ← I / Σ I`. Its denominator is always > 0: official shares sum to 1, PYQ shares sum to 1 after step 3, the floor is > 0, and uniform shares are > 0.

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
| Official weightage omits an active chapter (or topic) and no section covers it unambiguously | Official unavailable for that level (`IMP_OFFICIAL_INCOMPLETE`), flagged for catalog review. The omission is never treated as 0 (Q-11). |
| Mixed chapter- and section-level official data | Allowed when it resolves to one deterministic share per active chapter (§3.1). Otherwise unavailable. |
| Every figure has both marks and question counts | Marks are used (Q-23). |
| Some figure lacks marks, but every figure has a question count (or a percentage) | That common measure is used. Units are never combined (Q-23). |
| No single measure covers every needed figure (e.g. one chapter in marks, another only in percent) | Official unavailable (`IMP_OFFICIAL_INCOMPLETE`, Q-23). |
| A chapter with its own figure sits inside a section | It takes its own figure. The section's figure is counted once in `T`, and the chapter's figure is not added again (Q-24). |
| A section's chapters all have their own figures, which do not add up to the section's figure | Official unavailable (`IMP_OFFICIAL_INCOMPLETE`), never renormalized (Q-25). If they add up exactly (within 1e-9 × the section figure), official is available. |
| A chapter listed in two sections | Official unavailable (`IMP_OFFICIAL_INCOMPLETE`), even if the chapter has its own figure (Q-26). |
| A chapter has no mapped PYQ marks in some qualifying years | Those years are excluded from its topic shares (§3.5, Q-12). |
| Every observable item has PYQ share 0 (with or without new items) | PYQ treated as insufficient at that level (`IMP_PYQ_NO_OBSERVABLE_HISTORY`). Basis official, else uniform. New items keep exactly their neutral share (§3.3). |
| Published official figures sum to 0 | Official unavailable, flagged (`IMP_ZERO_OFFICIAL_FLAGGED`). No division by zero (§3.1). |
| All PYQ years fail the mapping threshold | PYQ insufficient → official. |
| Exactly 3 qualifying years | Sufficient (≥). Years are distinct calendar exam years (Q-18). |
| Several qualifying papers in one calendar exam year | One year for `PYQ_MIN_YEARS`, `PYQ_YEARS_WINDOW` and `opp_i`. Their marks are pooled in that year's share (§3.2, Q-18). Example: 3 qualifying papers, all in 2024, give 1 year, so PYQ is insufficient. |
| Paper dated before an item's `E_i` | Excluded from that item's historical share. Never counted as a zero-share year (§3.2, §3.5, Q-17). It still counts for items introduced earlier. |
| Qualifying post-introduction year with mapped chapter marks but zero topic marks | Contributes a topic share of 0 (§3.5, Q-17). |
| Observable topic whose chapter had no mapped marks in any post-introduction year | `pyq_share_t = 0` (§3.5). Rescale and the degenerate-case rule apply as usual. |
| Item has exactly `PYQ_MIN_YEARS` (3) qualifying years since `E_i` | Observable (`opp_i < 3` is false). With 2, it is new and neutral (§3.3, Q-14). |
| Item received zero marks in a qualifying year since `E_i` | The year still counts toward `opp_i` (§3.3, Q-14). |
| Paper dated before `E_i`, or not qualifying (mapping < `MAPPING_MIN`) | Does not count toward `opp_i` (§3.3, Q-14). |
| Active chapter with no active SyllabusTopic | Invalid catalog (DOMAIN_MODEL Chapter invariant). Topic weights are not computed for it, no `1/0` is evaluated, and the catalog is rejected for readiness until corrected (D-04 §5, Q-15). Activation and mutation of such a syllabus are rejected upstream (SYL-01, Q-19). |
| No PYQ at all for a chapter in a sufficient dataset | pyq_share = 0. With official: I = official/2. Without official: the floor applies. |
| Official and PYQ strongly disagree (20% vs 5%) | Averaged: 12.5%. No other adjudication (product rule). |

## 6. Minimum-data behavior

A brand-new exam with no PYQs and no official weightage gets uniform chapter weights. Each additional piece of official data or PYQ history moves the basis up the order uniform → pyq → official → official+pyq. The basis is stored internally so behavior can be audited, and it is never shown as uncertainty.

## 7. Evolution over time

Importance is static between catalog updates. Each new PYQ year slides the 10-year window (and may promote a PYQ-insufficient exam to sufficient at year 3). The student sees the effect only from their next assessment (§3.6). A new syllabus version recomputes everything for the active chapters.

## 8. Missed assessments

Not applicable. Importance does not depend on student behavior.

## 9. Reason codes (internal / ops)

`IMP_BASIS_OFFICIAL_PYQ`, `IMP_BASIS_OFFICIAL_ONLY_PYQ_INSUFFICIENT` (years used, mapping fractions), `IMP_BASIS_PYQ_ONLY_FLOOR_APPLIED`, `IMP_BASIS_UNIFORM`, `IMP_SECTION_EQUAL_SPLIT`, `IMP_NEW_CHAPTER_NEUTRAL_PYQ`, `IMP_NEW_TOPIC_NEUTRAL_PYQ`, `IMP_OFFICIAL_INCOMPLETE`, `IMP_PYQ_NO_OBSERVABLE_HISTORY`, `IMP_RANGE_MIDPOINT`, `IMP_YEAR_EXCLUDED_LOW_MAPPING`, `IMP_ZERO_OFFICIAL_FLAGGED`, `IMP_RECOMPUTED_EXAM_MODEL_CHANGE`.

For students, the explanation is only relative ("Network Layer carries the most weight in your exam").

## 10. Worked examples

**Example 1: both signals, sufficient PYQ.** Official marks share: [0.30, 0.30, 0.20, 0.20]. PYQ marks by chapter for 3 papers (each 100 mapped marks): [40, 20, 25, 15], [35, 25, 20, 20], [45, 15, 30, 10].
- pyq_share = [0.40, 0.20, 0.25, 0.15]
- I = mean → **[0.35, 0.25, 0.225, 0.175]** (sums to 1)

**Example 2: PYQ insufficient.** Only 2 papers qualify (a third maps only 70% to the current syllabus and is excluded). → I = official = **[0.30, 0.30, 0.20, 0.20]**, basis `official`.

**Example 3: no official weightage, PYQ sufficient, with floor.** 5 chapters, pyq_share = [0.40, 0.30, 0.20, 0.10, 0.00]. FLOOR = 0.5/5 = 0.10 → [0.40, 0.30, 0.20, 0.10, 0.10] → normalized **[0.364, 0.273, 0.182, 0.091, 0.091]**. The never-asked chapter still counts.

**Example 4: section-level official weightage.** Section A = 60% (Ch1, Ch2), Section B = 40% (Ch3). official_share = [0.30, 0.30, 0.40] (equal split within A). With sufficient pyq_share = [0.50, 0.20, 0.30]: I = **[0.40, 0.25, 0.35]**.

**Example 5: a new chapter.** Official = [0.25, 0.25, 0.25, 0.25]. Ch4's first-appeared syllabus version took effect last year, and one qualifying paper has been set since (opp = 1 < 3, PYQ-unobservable). The observable chapters' pyq_share = [0.50, 0.30, 0.20].
- pyq_share → [0.375, 0.225, 0.15, 0.25] (Ch4 neutral at its official 0.25, the others scaled by 0.75)
- I = **[0.3125, 0.2375, 0.20, 0.25]**. Ch4 keeps its full official weight instead of being halved by missing history.

**Example 6: incomplete vs. mixed official weightage (Q-11).** 5 chapters, sufficient pyq_share = [0.30, 0.25, 0.15, 0.20, 0.10]. The paper totals 100 marks.
- *Incomplete:* the authority lists only Ch1 = 30, Ch2 = 20 and Ch3 = 10 marks. Ch4 and Ch5 are in no section. Official is unavailable (`IMP_OFFICIAL_INCOMPLETE`, flagged), and Ch4/Ch5 are **not** read as 0. Basis `pyq`, FLOOR = 0.10 → I = **[0.30, 0.25, 0.15, 0.20, 0.10]**. If PYQ were also insufficient: uniform 0.20 each.
- *Mixed:* the same chapter figures, plus "Section B = 40 marks: Ch4, Ch5". Official = [0.30, 0.20, 0.10, 0.20, 0.20] (B split equally). Basis official+pyq → I = **[0.30, 0.225, 0.125, 0.20, 0.15]**.
- *Section figure counted once (Q-24):* 3 chapters. "Section A = 60 marks: Ch1, Ch2", Ch1 = 30 marks, and Ch3 (in no section) = 40 marks. `T` = 40 + 60 = **100**, not 130. Official = [0.30, 0.30, 0.40]: Ch2 takes A's remainder, 60 − 30.
- *Unexplained residual (Q-25):* if Section A instead listed only Ch1 (30 marks) while publishing 60 marks, the 30-mark residual has no chapter to go to. Official is unavailable, and Ch1's figure is not rescaled.
- *Two sections (Q-26):* if Ch1 were listed in both A and another section, official is unavailable, even though Ch1 has its own figure.

**Example 7: topic weights (Q-12).** A chapter with topics IP, Routing and NAT, all introduced before 2021 (so Q-17 excludes nothing). No official topic weightage. 12 mapped PYQ questions (sufficient).

| Year | Chapter marks | IP / Routing / NAT | share_t,y |
|---|---|---|---|
| 2021 | 20 | 10 / 10 / 0 | 0.50 / 0.50 / 0 |
| 2022 | 0 | — | excluded |
| 2023 | 10 | 2 / 5 / 3 (a 2-mark question on Routing + NAT splits 1 / 1) | 0.20 / 0.50 / 0.30 |
| 2024 | 10 | 5 / 5 / 0 | 0.50 / 0.50 / 0 |

- pyq_share = [0.40, 0.50, 0.10]. Basis `pyq`, FLOOR = 0.5/3 ≈ 0.167 → [0.40, 0.50, 0.167] → normalized ω ≈ **[0.375, 0.469, 0.156]**.
- *If NAT's first-appeared version took effect last year* (opp = 1 < 3, PYQ-unobservable) and IP/Routing's historical shares are [0.45, 0.55]: NAT gets neutral 1/3, and IP/Routing are rescaled to fill 2/3 → [0.30, 0.367, 0.333]. No value is below the floor, so ω = **[0.30, 0.367, 0.333]**.
- *Degenerate case:* NAT is new, and every mapped mark in the qualifying years fell on NAT, so IP and Routing have historical share 0. Rescaling would give [0, 0, 0.333], which sums to 0.333, not 1. Floor and normalization would then inflate NAT to 0.50, above its neutral share. Instead, PYQ is treated as insufficient (`IMP_PYQ_NO_OBSERVABLE_HISTORY`). With no official topic weightage, ω = uniform **[0.333, 0.333, 0.333]**, which sums to 1, and NAT keeps its neutral 1/3.

**Example 8: counting newness (Q-14).** Topic NAT's first-appeared syllabus version took effect on `E = 2022-06-01`. One paper per year.

| Paper (exam date) | mapped_fraction | NAT marks | Counts toward opp_NAT? |
|---|---|---|---|
| 2021-03 | 0.90 | — | No: before E (it still counts for the other topics' shares) |
| 2022-02 | 0.85 | — | No: before E |
| 2023-02 | 0.90 | 0 | **Yes**: qualifying, zero marks still count |
| 2024-02 | 0.70 | 2 | No: not qualifying (< `MAPPING_MIN`) |
| 2025-02 | 0.95 | 4 | **Yes** |

- opp_NAT = 2 < 3, so NAT is PYQ-unobservable and gets its neutral share.
- When a qualifying 2026 paper is added, opp_NAT = 3. NAT becomes observable (boundary: 3 is not < 3), and its historical share then follows §3.5 over `Y_c^NAT`, that is post-introduction qualifying years with chapter marks: 2023, 2025 and 2026.
  - 2023 contributes a share of **0**: a post-introduction zero is kept (Q-17).
  - 2021 and 2022 are **excluded**, not counted as zeros, because they predate E (Q-17).
  - 2024 is not a qualifying year, so it is not in Y.
- Newness (opp) and history (`Y_c^NAT`) are computed separately. Here they cover the same post-E years, but opp counts 2023 because it qualifies, while the share uses 2023 because the chapter had marks that year.

**Example 9: chapter post-introduction window (Q-17).** Four chapters with no official weightage. Y = 2020–2025, one paper per year. Ch4's first-appeared version took effect on 2022-01-01, so opp = 4 and Ch4 is observable. Ch1–Ch3 predate 2020.

| Year | Ch1 | Ch2 | Ch3 | Ch4 |
|---|---|---|---|---|
| 2020 | 0.50 | 0.30 | 0.20 | — (before E: excluded) |
| 2021 | 0.40 | 0.40 | 0.20 | — (before E: excluded) |
| 2022–2025 (each) | 0.30 | 0.30 | 0.20 | 0.20 |

- Means: Ch1 = 2.1/6 = 0.350, Ch2 = 1.9/6 ≈ 0.317, Ch3 = 1.2/6 = 0.200, and Ch4 = 0.8/4 = **0.200** (its four post-introduction years only). Sum ≈ 1.067.
- §3.3 rescale (N empty) → pyq_share = **[0.328, 0.297, 0.1875, 0.1875]**, sum 1. All are above FLOOR = 0.125, so I = pyq_share.
- Before Q-17, 2020–2021 would have counted as zeros for Ch4: 0.8/6 ≈ 0.133, understating a chapter that has been asked every year since it existed.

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

1. `I_c ≥ 0` and `Σ_c I_c = 1` over active chapters. `Σ ω_t = 1` within each chapter. Sums are compared within 1e-9 (D-22). Every normalization denominator is strictly positive.
2. With basis official+pyq, `I_c` (before normalization) lies between official_share_c and pyq_share_c.
3. With an official basis, importance equals the official share exactly.
4. With a PYQ-only basis, every active chapter has `I_c ≥ FLOOR / Σ(before normalization)`, which is strictly positive.
5. Importance depends only on catalog data and parameters, never on any student's activity.
6. Removed chapters and topics have no importance and contribute nothing.
7. Deterministic: the same catalog and parameters give identical importance.
8. Importance uncertainty and basis are never shown to students (RDY-05).
9. Official weightage is used only when it gives every active chapter (or every active topic of a chapter) exactly one unambiguous share. Missing official data is never treated as a published zero (Q-11).
10. Within one paper set, topic shares of a chapter sum to 1. Years without mapped chapter marks are excluded, and multi-topic questions split equally (Q-12). Across items with different post-introduction windows, the §3.3 rescale restores Σ = 1.
11. After the §3.3 substitution and rescale, which applies whether or not N is empty, PYQ shares at each level sum to exactly 1 (within 1e-9), or PYQ is treated as insufficient (degenerate case). A new item's PYQ share is its neutral share and is never inflated by the absence of observable history.
12. An item is PYQ-unobservable ⇔ `opp_i < PYQ_MIN_YEARS`. `opp_i` counts distinct qualifying years in Y with ≥ 1 qualifying paper dated on or after the effective date of the item's first-appeared syllabus version, including years in which the item scored zero marks. It never depends on the item's marks (Q-14, Q-18).
14. A paper dated before an item's `E_i` never contributes to that item's historical share, not even as a zero. After introduction, an eligible year with zero marks for the item contributes 0 (Q-17).
15. `PYQ_MIN_YEARS`, `PYQ_YEARS_WINDOW` and `opp_i` count **distinct calendar exam years**, never paper records (Q-18).
13. Importance and topic weights are computed only for a valid catalog. Every active chapter has ≥ 1 active SyllabusTopic, so `n_topics ≥ 1` and no topic-level denominator is 0 (Q-15).

## 13. Parameters

| Parameter | Value | Rationale |
|---|---|---|
| Combination | mean (0.5 / 0.5) | Product-fixed ("average them"). |
| `PYQ_MIN_YEARS` | 3 | Distinct qualifying exam years (Q-18). The smallest number of years that smooths single-year swings. With fewer, one year's paper(s) would dominate the PYQ signal. |
| `PYQ_YEARS_WINDOW` | 10 | Distinct qualifying exam years (Q-18). Typical depth of PYQ collections. Recent enough to reflect the current exam pattern. |
| `MAPPING_MIN` | 0.80 | A paper is used only if ≥ 80% of its marks map to the current syllabus, so the distribution describes the exam the student will actually take. |
| `FLOOR` | 0.5 / N | Half an equal share. It keeps officially listed but historically unasked material visible without letting it rival frequently tested chapters. |
| `PYQ_TOPIC_MIN_QUESTIONS` | 10 | Topic-level shares need more raw data than chapter shares. Ten questions over the window is the minimum for a non-trivial distribution. |

## 14. What must NOT be delegated to an LLM

- Computing shares, sufficiency, floors, substitutions or normalization
- Deciding which PYQ years qualify
- Reading official weightage into the catalog without validation (AI may *propose* a parsed structure, and activation is a controlled step)
- Accepting PYQ-to-chapter mappings without validation
- Adjusting importance by "judgment" (e.g. "this chapter feels important this year")
