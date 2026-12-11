# D-03 — Mastery Progression and Level-4 Exit

> **Status:** Accepted (design). Parameter values are provisional until calibrated.
> **Amended 2026-09-26:** at most +1 level per assessment event, with no level skipping (decision B; tightened to one level per local day by Q-45, 2026-12-08). No exit without qualifying L3/L4 evidence, and content gaps are flagged (decision F).
> **Amended 2026-10-07:** regression fires only on evidence of decline within the event, and is evaluated before advancement. A regressing event never advances (audit Q-10).
> **Amended 2026-10-10:** retention-gate regression emits its own reason code, `MAS_RETENTION_GATE_REGRESSED`. Diagnostic only, with no behavior change (audit Q-16).
> **Amended 2026-10-11:**
> - A student-confirmed re-entry after exit starts a fresh mastery cycle from the initial state (§5, "No evidence") at the new anchor. The Day-21 minimum and L4 clearance apply again (audit Q-29, [D-23](D-23_EVIDENCE_PIPELINE_AND_CYCLES.md) §3). The exit decided here is applied to the schedule on the same event (finding F1, D-23 §2).
> - Interpretations of the implemented model, ratified (§3.1, §3.4): baseline L4 responses are not eligible evidence at all; trusted questions not marked exam-equivalent are not eligible at L3/L4; and when several windows qualify for window regression in one event, the lowest level j is reported.
> **Amended 2026-12-08** (approved by the product owner):
> - **Rule A4 is removed (audit Q-43).** L3 and L4 no longer need correct answers on two distinct days. The advancement cap (one level per local day since Q-45), the `level + 1` question cap, N_MIN, θ, the retention gate, A5, A6 and the exit conditions E1–E4 are unchanged. On the 1/3/7/21 ladder a student can reach L1–L4 on Days 1, 3, 7 and 21 and exit on Day 21 (§3.3, §3.5, §10, §12, §13).
> - **Interim level rule (audit Q-38).** Until `L4_DIFFICULTY_CUTOFF` is decided, an official PYQ's level comes from its official marks: 1 mark → L3, 2 marks → L4 (§4, §13).
> - **At most one level per local day (audit Q-45).** Replaces decision B's "one level per assessment event": an LU advances at most once per local day, so a primary and a backlog quiz on the same day cannot raise it twice. Regression is unchanged (§1, §3.3, §5, §6, §7, §9, §10, §11, §12).
> **Rules served:** DIF-03, DIF-04 (C-06 resolved), MAS-01…04, EXIT-01…03, BASE-02/03, STR-01, CMP-04.
> **Depends on:** [D-01](D-01_RETENTION_MODEL.md) (demonstrated retention D, the retention gate). **Consumed by:** [D-02](D-02_ADAPTIVE_INTERVAL.md) (exit confirmation), [D-04](D-04_READINESS_MODEL.md) (mastery component), and quiz selection (target level).
> **Date:** 2026-09-26

---

## Context

Each LU progresses through four levels of demonstrated capability:

| Level | Name | Eligible question sources |
|---|---|---|
| L1 | Conceptual | Trusted databases, practice material |
| L2 | Problem-based | Trusted databases, practice material |
| L3 | PYQ | **Official PYQs**. Trusted **exam-equivalent** questions only when official PYQs are insufficient (C-06). |
| L4 | Tough exam-level PYQ | Same as L3, at high difficulty |

Product constraints:
- Progression depends on retention **and** demonstrated performance.
- One difficult correct answer is never enough.
- Exit requires the Day-21 minimum **and** clearing L4 after it.
- 35% is completion, not mastery.
- Official PYQs are the strongest exam-specific signal, and non-PYQs are never represented as PYQs.

## Decision

A **per-level evidence window** with a **smoothed accuracy threshold**, **minimum weighted evidence**, a **retention gate**, and **hysteresis** for regression. (A distinct-days requirement at exam level was removed on 2026-12-08, audit Q-43.)

Why this shape:
- It is fully explainable. "You've shown Level 3 on 3 PYQs with 80% (adjusted) accuracy."
- It is testable with small fixtures and needs no fitted parameters.
- Alternatives (item-response-theory ability estimates, Bayesian knowledge tracing) need calibrated item parameters MARS does not yet have, and are hard to explain. Revisit after calibration (§14).

---

## 1. Inputs

| Input | Description |
|---|---|
| Responses mapped to the LU | Question level ℓ(q) ∈ {1..4}, correctness c, source type (`official_pyq` / `trusted` / `practice`), `exam_equivalent` flag, local date, attempt kind (baseline?), mapping multiplicity m, and whether this is the student's **first** response to that question |
| D | Demonstrated retention (D-01) |
| Cycle anchor date (Day 0) | RevisionSchedule |
| Last advancement date | The local date of the LU's most recent level advancement in this cycle, or none (MasteryState; Q-45). Re-entry resets it to none. |
| LU status | `active` / `exited` / `inactive` |
| Bank availability | The highest level for which the bank has *any* eligible question for this LU (`ℓ_avail`), and the count of unseen official PYQs per level |

## 2. Outputs

- `level ∈ {0,1,2,3,4}` (0 = nothing demonstrated yet). The level is the stored state: "level ℓ attained" ⇔ `ℓ ≤ level`.
- `l4_cleared` (= level 4 attained) and `l4_cleared_at`
- `exit_eligible` / exit event
- Mastery score for readiness: `M = level / max(1, ℓ_avail)` (§3.6)
- **Target level** for selection: `min(level + 1, 4)`, and occasionally `level` for consolidation (selection policy)
- Reason codes (§9)

## 3. Formulation

### 3.1 Evidence weight per response

```
v = (1/m) × s(ℓ, source) × (baseline ? BASELINE_EVIDENCE_WEIGHT : 1)

s(ℓ ∈ {1,2}, any eligible source)        = 1.0
s(ℓ ∈ {3,4}, official_pyq)               = 1.0
s(ℓ ∈ {3,4}, trusted exam_equivalent)    = SRC_EXAM_EQUIV = 0.8
s(ℓ ∈ {3,4}, practice)                   = not eligible (produces no L3/L4 evidence)
```

- **Only the student's first response to a given question counts** as mastery evidence. Remembering a specific answer is not mastery. Repeats still count for retention (D-01).
- Baseline evidence counts at half weight and **never** toward L4 (BASE-03).
- **Eligibility, ratified 2026-10-11** (the implemented reading of this table):
  - A **baseline response at L4 is not eligible evidence at all** (v undefined). It never enters the L4 window, so A5 holds structurally. It also never counts as L4 evidence for E3, for regression or for A6.
  - A **trusted question not marked exam-equivalent** is not eligible at L3/L4, exactly like practice material. At L1/L2 every trusted or practice question is eligible, and the exam-equivalent flag is irrelevant there.
  - Only `trusted` questions can carry the exam-equivalent flag, and an official PYQ is always L3 or L4 (§4). Inputs that violate either are rejected.
  - An ineligible response produces no mastery evidence. It still counts for retention (D-01) when it is answered.

### 3.2 When exam-equivalent questions may be used (the C-06 insufficiency rule)

For LU u and level ℓ ∈ {3,4}, official PYQs are **insufficient** when:

```
unseen_official_pyqs(u, ℓ) < slots the selector wants for (u, ℓ) in this quiz
```

Only then may trusted exam-equivalent questions fill the remaining slots. Provenance is stored per response and is always shown to the student ("Exam-level practice question", never "PYQ").

### 3.3 Level attainment

For each level ℓ, take the **window**: the most recent `N_WINDOW = 6` first-time responses at level ℓ for the LU.

```
V_ℓ   = Σ v                          (weighted evidence in window)
acc_ℓ = (Σ v·c + 1) / (V_ℓ + 2)      (Laplace-smoothed accuracy: one phantom right, one phantom wrong)
```

Level ℓ is **attained** when all of these hold:

| # | Criterion | Purpose |
|---|---|---|
| A1 | `V_ℓ ≥ N_MIN[ℓ]`, where N_MIN = [2, 2, 3, 3] for L1..L4 | Enough evidence |
| A2 | `acc_ℓ ≥ θ = 0.70` | Proficient performance at that level |
| A3 | `D ≥ θ = 0.70` | Retention gate: progression depends on retention |
| A4 | *Removed (Q-43, 2026-12-08).* It required correct L3/L4 answers on ≥ 2 distinct local days. The reviews on Days 1, 3 and 7 already show durability, and E2 still requires an L4 success on or after Day 21. | — |
| A5 | ℓ = 4 ⇒ window excludes baseline responses | BASE-03 |
| A6 | Attainment is evaluated only on an event that contains a **correct** first-time response at level ℓ | Incorrect answers can never raise a level |

**Advancement is at most +1 per local day (decision B, tightened by Q-45):**

```
qualified    = { ℓ > L : ℓ meets A1–A6 on this event }
advanced_today = last advancement date = this event's local date
L_adv        = (qualified non-empty and not advanced_today) ? L + 1 : L
```

Advancement is evaluated only **after** regression (§3.4), and only if regression did not fire in this event (Q-10).

- **The day is the event's local date,** the day of the attempt (D-27 §2). Several events on one local day, such as a primary and a debt-clearing quiz, advance the LU at most once in total. Only advancement is capped; regression is still evaluated on every event (§3.4), and a regression does not reset the day's cap.
- **Withheld evidence stays in the windows.** On a later day the LU advances only through an event that itself meets A1–A6, including A6 (a correct first-time response at that level in that event).
- On the 1/3/7/21 ladder each review falls on a different day, so the fastest path (§7) is unchanged.

There is no level skipping. Evidence that meets the criteria of a level above `L + 1` justifies exactly one step. The student reaches the higher level over subsequent events on later days, each of which must itself meet A1–A6 (including A6: a correct first-time response at that level in that event).

### 3.4 Regression (hysteresis)

After each event, for the current level `L ≥ 1`, **before** advancement (§3.3):

```
if ∃ j ≤ L such that this event adds ≥ 1 incorrect first-time response at level j,
        and V_j ≥ N_MIN[j] and acc_j < θ_REGRESS (0.50):       L' = max(j − 1, L − 1)    → MAS_REGRESSED
elif D decreased in this event (D' < D) and D' < θ_REGRESS:    L' = L − 1                → MAS_RETENTION_GATE_REGRESSED
clear attained[k] for all k > L'
if L' < L: skip advancement for this event
```

Windows and D are evaluated after the event's evidence is applied (Q-10).

- **Regression needs evidence of decline in this event.** Window regression at level j needs a new incorrect first-time response at level j. A window that stays below 0.50 from earlier events does not fire again on its own. Retention-gate regression needs D to fall in this event, so an event that raises D (even to a value still below 0.50) never regresses. By D-01 invariant 3, an all-correct event never lowers D. An all-correct event therefore never regresses.
- **Order:** regression is evaluated first. If it fires, there is no advancement in the same event, even if a higher level meets A1–A6.
- **Reason codes (Q-16, diagnostic only):**
  - The window branch emits `MAS_REGRESSED` (with j).
  - The retention-gate branch emits `MAS_RETENTION_GATE_REGRESSED` (with D').
  - The branches are exclusive (`if` / `elif`), so a regressing event emits exactly one of the two. When both conditions hold, the window branch takes precedence.
  - `MAS_RETENTION_GATE` remains the **attainment-blocked** code (A3). It is never emitted for a level drop.
  - The codes do not change any computed value.
  - **Lowest failing level reported (ratified 2026-10-11).** When several windows j ≤ L meet the window-branch condition in one event, `MAS_REGRESSED` reports the **lowest** such j. The resulting level is L − 1 whichever j is reported.
- There is a gap between attaining (≥ 0.70) and losing (< 0.50) a level. This prevents flapping on noise.
- Regression is at most **one level per event**. Repeated evidence continues it (MAS-03).
- Exited LUs never regress automatically. Manual-revision evidence can regress them (EXIT-03).

### 3.5 L4 clearance and exit

`l4_cleared ⇔ attained[4]`. It needs ≥ 3 weighted first-time L4 responses, smoothed accuracy ≥ 0.70, D ≥ 0.70, and no baseline evidence. **A single correct L4 answer can never clear.** (Correct answers on ≥ 2 distinct days are no longer required, Q-43.)

**Exit** (EXIT-01) is evaluated after every evidence event. The LU exits when **all** hold:

| # | Condition |
|---|---|
| E1 | `l4_cleared` after this event |
| E2 | Event local date ≥ anchor + 21 (the Day-21 minimum) |
| E3 | This event contains ≥ 1 first-time L4 response for the LU, with **event** weighted accuracy `Σv·c / Σv ≥ θ` at L4: a successful L4 clearance **after** Day 21 |
| E4 | The LU is `active` (mapped to the active syllabus) |

After exit: no automatic resurfacing, D-01 state frozen, and mastery frozen at L4 (EXIT-02). The exit is applied to the RevisionSchedule on the **same event**: it becomes exited with no due date ([D-23](D-23_EVIDENCE_PIPELINE_AND_CYCLES.md) §2, finding F1).

**Re-entry (audit Q-29).** If the student confirms re-entry (A-07, EXIT-03), mastery restarts from the initial state: level 0, empty windows, no L4 date. The new cycle's anchor is the confirmation date, so E2 and the whole L4 clearance (A1–A6) must be met again in the new cycle ([D-23](D-23_EVIDENCE_PIPELINE_AND_CYCLES.md) §3). First-time status (A-13) stays per student × question, so questions answered in an earlier cycle are not mastery evidence again.

### 3.6 Mastery score (for D-04)

```
M = level / max(1, ℓ_avail)        (capped at 1)
```

`ℓ_avail` is the highest level for which the bank has any eligible question for the LU. If a topic has no exam-level questions at all, the student is not penalized for a content gap they cannot close. The gap is reported as a content issue instead (§11).

## 4. Normalization

- `v ∈ (0, 1]`. `acc_ℓ, D, θ ∈ [0,1]`. `M ∈ [0,1]`.
- Question levels are assigned at ingestion by deterministic rules (source metadata: official PYQ → L3, or L4 if its normalized difficulty ≥ `L4_DIFFICULTY_CUTOFF`). AI can only propose level refinements for review.
- **Interim rule (Q-38), until `L4_DIFFICULTY_CUTOFF` is decided:** an official PYQ worth 1 mark is L3 and one worth 2 marks is L4. Its points equal its marks. Its duration follows the level (audit Q-49: L3 120 s, L4 180 s), which replaced Q-38's 120 s per mark.

## 5. Boundary conditions

| Case | Behavior |
|---|---|
| No evidence | Level 0, M = 0, shown as "not yet demonstrated". |
| Criteria for several levels met in one event | Advance exactly one level (decision B). |
| A second event on the same local day meets A1–A6 for the next level | No advancement: the LU already advanced today (Q-45). The evidence stays in the window. |
| D undefined (no retention evidence yet) | A3 fails. No attainment until D exists. |
| Exactly θ = 0.70 | Passes (≥). Exactly 0.50 does not regress (<). |
| One event meets both regression (§3.4) and advancement (§3.3) criteria | Regression wins: down one level, no advancement in that event (Q-10). |
| All-correct event while a lower window is still < 0.50, or while D rises but stays < 0.50 | No regression. No new incorrect response at that level, and D did not decrease (Q-10). |
| LU has no L3/L4 questions at all | Max level = 2, `ℓ_avail = 2`, M can still reach 1. **No exit possible**: exit requires qualifying L4 evidence, and the requirement is never lowered or bypassed. Flagged as a content gap (`MAS_CONTENT_GAP_NO_EXAM_LEVEL`). PYQs are never fabricated to close it (decision F). |
| Quiz score ≥ 35% but level criteria not met | Qualifies for debt purposes. Mastery unchanged (CMP-04). |
| Re-entry confirmed after exit | Level 0 with empty windows at the new anchor. No exit before the new Day 21 (D-23 §3). |
| Several windows meet the regression condition in one event | One level down. `MAS_REGRESSED` reports the lowest such level (ratified 2026-10-11). |

## 6. Minimum-data behavior

Nothing is inferred without evidence. Before N_MIN is reached at a level, the smoothed accuracy is shown as "building evidence" (e.g. "2 of 3 exam-level answers needed"). Baseline evidence (half weight) can contribute toward L1–L3 early, one level per local day (Q-45), but never toward L4.

## 7. Evolution over repeated assessments

A typical path follows the retention ladder. L1/L2 are usually attained in the Day 1–3 reviews, L3 around Days 7–17, and L4 at or after Day 21 (Example 1). The fastest path on the 1/3/7/21 calibration ladder is L1, L2, L3 and L4 on Days 1, 3, 7 and 21, with exit on Day 21 (Q-43). Strong students advance at most one level per local day (Q-45) and never skip. Weak students stay at their level (the selector keeps targeting `level + 1` with adjusted difficulty, and REC-03 escalates after repeated failure).

## 8. Missed assessments

Missed assessments produce no evidence and never change mastery. Time alone never lowers a level (C-01). Delay can matter only through the retention gate: a late review with poor recall lowers D (D-01), which can block attainment or, if D falls below 0.50 in that event, regress one level (§3.4).

## 9. Reason codes

| Code | Template |
|---|---|
| `MAS_LEVEL_ATTAINED` | "Level {ℓ} reached on {lu}: {n} answers, {acc}% adjusted accuracy." |
| `MAS_ADVANCEMENT_CAPPED` | "Your results meet Level {ℓ}; levels advance one step per day — now Level {L'}." {L'} is L + 1, or L when the LU already advanced today (Q-45). |
| `MAS_NEEDS_MORE_EVIDENCE` | "{k} more Level-{ℓ} answers needed." |
| `MAS_NEEDS_SECOND_DAY` | *Retired with A4 (Q-43).* Never emitted. |
| `MAS_RETENTION_GATE` | "Retention ({D}%) must reach 70% before moving up." Attainment blocked by A3. No level change. |
| `MAS_REGRESSED` | "Recent Level-{j} results dropped below 50% — back to Level {L'}." Emitted only by the §3.4 window branch. |
| `MAS_RETENTION_GATE_REGRESSED` | "Retention fell to {D'}% (below 50%) — back to Level {L'}." Emitted only by the §3.4 retention-gate branch (Q-16). |
| `MAS_EXAM_EQUIVALENT_USED` | "Not enough unseen official PYQs — exam-level practice questions were used (not PYQs)." |
| `MAS_L4_CLEARED` | "Level 4 cleared." |
| `MAS_EXIT_WAITING_DAY21` | "Level 4 cleared — one successful exam-level check on or after Day 21 will lock this in." |
| `MAS_EXITED` | "Locked in. MARS won't quiz you on this again unless you choose to." |
| `MAS_CONTENT_GAP_NO_EXAM_LEVEL` | Internal/ops: no L3/L4 questions exist for this LU. |

## 10. Worked examples

Assume D ≥ 0.70 throughout unless stated. Weights v = 1 unless noted.

**Example 1: normal path to exit** (anchor Day 0, all PYQs official).

| Day | New first-time evidence | Window status after the event | Level |
|---|---|---|---|
| 1 | L1: 3/3 correct. L2: 1/1 correct. | L1: V=3, acc=(3+1)/5=**0.80** ✓. L2: V=1 < 2. | **L1** |
| 3 | L2: 2/3 correct | L2: V=4, acc=(3+1)/6=0.667 ✗ | L1 |
| 7 | L2: 2/2 correct. L3: 1/1 correct. | L2: V=6, acc=(5+1)/8=**0.75** ✓. L3: V=1 < 3. | **L2** |
| 17 | L3: 2/2 correct. L4: 1/1 correct. | L3: V=3, acc=0.80 ✓ | **L3** |
| 32 | L4: 2/2 correct | L4: V=3, acc=(3+1)/5=0.80 ✓ → **L4 cleared**. E2: 32 ≥ 21 ✓. E3: event L4 accuracy 2/2 ✓. | **L4 → EXIT** |

**Example 2: one lucky answer, or one lucky session, never clears.**
- Day 5, one L4 PYQ correct: V = 1 < 3, acc = 2/3 = 0.667 → not cleared.
- Day 5, three L4 PYQs all correct in one session by an L3 student: V = 3, acc = 0.80 → L4 cleared (A4 removed, Q-43), but no exit: Day 5 < Day 21 (E2).
- Days 5 and 9, 2 of 3 correct: acc = (2+1)/5 = **0.60** < 0.70 → not cleared. With 4 of 5 correct: acc = 5/7 = **0.714** ✓.
- If cleared on Day 9: no exit yet (E2). D-02 constraint C6 schedules the next review on Day 21. Exit happens then if an L4 check succeeds (E3).

**Example 3: PYQ scarcity (C-06).** The LU has only one unseen official L4 PYQ.

| Evidence | V | Weighted correct | acc | Days | Cleared? |
|---|---|---|---|---|---|
| Day 14: PYQ ✓ (1.0) + exam-equivalent ✓ (0.8). Day 22: 2 exam-equivalent ✓ (0.8 each). | 3.4 | 3.4 | (3.4+1)/5.4 = **0.815** | 2 | ✓ → exit on Day 22 (E2, E3 ✓) |
| Only 3 exam-equivalent ✓ on two days | 2.4 | 2.4 | 0.773 | 2 | ✗ (V < 3). A 4th is needed. |
| 4 exam-equivalent ✓ on two days | 3.2 | 3.2 | **0.808** | 2 | ✓ |

The PYQ Performance metric (D-04) counts **only** the one official PYQ. Since Q-43 the Days column no longer affects clearance; V and acc decide it.

**Example 4: regression with hysteresis** (L3 student, L3 window of 6, newest last).
- `[1,1,1,0,0,0]`: acc = (3+1)/8 = **0.50** → not < 0.50, stays L3.
- `[1,1,0,0,0,0]`, reached by an event that added incorrect L3 responses: acc = (2+1)/8 = **0.375** < 0.50 → **L2** (one level).
- Another bad event at L2 next week can take it to L1. It never drops two levels in one event.
- **A stale window does not fire again (Q-10).** An L3 student's event adds incorrect L2 responses and leaves the L2 window at 0.375 → L' = max(1, 2) = **L2**. The next event adds only correct L3 responses. The L2 window (j = 2 ≤ L) is still below 0.50, but this event added no incorrect L2 response. No regression: the student stays at L2, and this event may advance them to L3 if L3 meets A1–A6.
- **D rising stays safe (Q-10).** An L1 LU with D = 0.29 gets one correct answer on a question mapped to two LUs (w = 0.5): D' = (2·0.29 + 0.5)/2.5 ≈ 0.43. D' < 0.50, but D increased, so no retention-gate regression.

**Example 6: regression before advancement (Q-10).** An L2 student. L2 window `[1,1,0,0]` (acc = 3/6 = 0.50, holding). L3 has 2 correct responses from Day 5. On Day 9 one event adds 1 incorrect L2 response and 1 correct L3 response.
- Regression first: L2 window `[1,1,0,0,0]`, acc = 3/7 = 0.43 < 0.50, and this event added an incorrect L2 response → **L1**.
- L3 now meets A1–A6 (V = 3, acc = 0.80), but regression fired, so there is no advancement. The level after the event is **L1**.

**Example 7: two quizzes on one day (Q-45).** An L2 LU with 2 correct first-time L3 responses from Day 3. On Day 7 the primary quiz adds 1 correct L3 response: L3 meets A1–A6 (V = 3, acc = 0.80) → **L3**. A debt-clearing quiz later on Day 7 adds 3 correct first-time L4 responses: L4 meets A1–A6, but the LU already advanced on Day 7, so it stays **L3**. On its next review (Day 21) an event with a correct first-time L4 response can advance it to L4, and exit if E1–E4 hold.

**Example 5: 35% ≠ mastery.** A quiz at 40% qualifies and clears debt. For the LU, L2 evidence of 2/5 correct gives acc = 3/7 = 0.43, which is below 0.50. If the LU was at L2, this regresses it to L1, even though the quiz "counted".

## 11. Failure modes

| Failure mode | Mitigation |
|---|---|
| Question level mislabeled (e.g. an easy PYQ tagged L4) | Deterministic level rules from source metadata. Global difficulty calibration (DIF-02). Relabeling triggers replay. |
| PYQ pool exhausted for an LU | Exam-equivalent fallback (§3.2), with more evidence required through weights. |
| No exam-level questions at all | The LU cannot exit, and M is normalized by `ℓ_avail`. Surfaced as a content gap for question-bank work. The exit requirement is never lowered (decision F). |
| Memorized repeat questions | Only first responses count. |
| Old exam-level successes | The window is count-based, but exit needs a fresh post-Day-21 success (E3). |
| Flapping around thresholds | Hysteresis gap of 0.20. One level of regression per event; at most one advancement per local day (Q-45). |
| Guessing on L3/L4 multiple choice | N_MIN and smoothing. The distinct-days rule was removed (Q-43); exit still needs a post-Day-21 L4 success (E2, E3). |

## 12. Invariants

1. `level ∈ {0..4}`. It changes only on evidence events (never time, logging, confidence or AI).
2. A correct response never lowers the level. An incorrect response never raises it (A6).
3. L4 is never cleared with `V_4 < 3` or with baseline evidence. (The two-distinct-days condition was removed, Q-43.)
4. No exit before Day 21. Every exit has an L4 success event dated on or after Day 21.
5. Exited LUs are never automatically resurfaced or regressed.
6. At most one level of regression per event.
6a. At most one level of **advancement** per local day, across all of the day's events (Q-45). No level is skipped (`level' ≤ level + 1`).
6b. No exit without qualifying L4 evidence. An LU without L3/L4 questions never exits.
6c. Regression fires only on an event that adds an incorrect first-time response at the regressing window's level, or that lowers D to below 0.50. An all-correct event never regresses (Q-10).
6d. Regression is evaluated before advancement. An event that regresses never also advances (`level' < level ⇒ no advancement in that event`) (Q-10).
7. Non-PYQ responses never contribute to PYQ-specific metrics and are never labeled PYQ.
8. Only first responses to a question count toward mastery.
9. Deterministic replay gives identical levels and exit dates.

## 13. Parameters

| Parameter | Value | Rationale |
|---|---|---|
| `θ` (attain) | 0.70 | A common "proficient" bar, well above the 35% completion floor. One uniform bar is simplest to explain. Higher levels are harder in absolute terms because their questions are harder. |
| `θ_REGRESS` | 0.50 | Hysteresis gap of 0.20. Below 50% at a level is clear evidence of loss. |
| `N_WINDOW` | 6 | About 2–3 sessions of level evidence. Recent enough to reflect the current state, and large enough to smooth noise. |
| `N_MIN` | [2, 2, 3, 3] | Two answers for basics. Three for exam level, so one lucky answer or pair cannot pass (with smoothing, 3/3 gives 0.80 and 2/3 gives 0.60). |
| Distinct days (L3, L4) | *Removed (Q-43)* | Was 2. The Day 1/3/7 reviews and the post-Day-21 exit check (E2, E3) cover durability. |
| `SRC_EXAM_EQUIV` | 0.8 | Preserves the strict ordering "official PYQ > exam-equivalent" while allowing progression when PYQs are scarce. One PYQ ≈ 1.25 exam-equivalent questions: 4 exam-equivalent answers replace 3 PYQs. |
| `BASELINE_EVIDENCE_WEIGHT` | 0.5 | Baseline precedes the learning. Two baseline answers equal one post-learning answer, so it is recalibrated quickly (BASE-02). |
| `L4_DIFFICULTY_CUTOFF` | TBD with question-bank ingestion (D-10) | Depends on each source's difficulty scale. Interim: official marks decide (1 mark → L3, 2 marks → L4), Q-38. |

## 14. What must NOT be delegated to an LLM

- Deciding correctness, evidence weights, levels, attainment, regression, L4 clearance or exit
- Deciding that official PYQs are "insufficient"
- Labeling a question as an official PYQ, or labeling its level (AI may propose level refinements for human or deterministic review only)
- Treating an AI-generated question as exam-equivalent (AI-generated questions are excluded in V1, QS-05)

An LLM may phrase the reason codes.
