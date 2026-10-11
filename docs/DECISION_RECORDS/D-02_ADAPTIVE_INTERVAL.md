# D-02 — Adaptive Revision Interval

> **Status:** Accepted (design). Parameter values are provisional until calibrated.
> **Amended 2026-09-26:** calibration-mode checkpoint ceilings (decision A, audit Q-06) and whole-day time (decision G).
> **Amended 2026-10-10:** a same-day non-first assessment never advances the stage, but a score below 0.35 still resets it to 0 (C3 aligned with invariant 4, audit Q-21).
> **Amended 2026-10-11 ([D-23](D-23_EVIDENCE_PIPELINE_AND_CYCLES.md)):**
> - The schedule persists `I_sched`: the interval I computed at the last first-of-day assessment, after C4, C5 and C5a. C3, C6 and C7 move `next_due` without changing it. D-01 reads it from the schedule (audit Q-28).
> - When D-03 reports exit on an event, C1 applies to that same event. The schedule becomes exited, with no due date and no `I_sched` (finding F1).
> - A student-confirmed re-entry starts a new cycle at the confirmation date. Calibration ceilings apply in **each** cycle, not only the first (audit Q-29).
> - Ratified interpretation: C3's "can only pull earlier" `min` with the existing due date uses the interval after C4, C5 and C5a, and C6 applies after it (§3.4).
> **Rules served:** SCH-01…06, CONF-03, REC-01, STR-01, EXIT-01, CAD-03, LOG-04, TIME/selection inputs.
> **Depends on:** [D-01](D-01_RETENTION_MODEL.md) (H, p), [D-03](D-03_MASTERY_MODEL.md) (L4 status for exit confirmation).
> **Date:** 2026-09-26

---

## Context

The product fixes two things:
- the **baseline ladder** Day 1 → Day 3 → Day 7 → Day 21,
- the blend **30% fixed/raw forgetting-curve schedule + 70% adaptive evidence-based schedule**.

This record defines both components, how they are blended, and the ordered constraints applied afterwards. It covers *when* an LU is next due. *Which* due LUs make it into today's quiz is the quiz-selection engine's job, which consumes this model's outputs (due date, overdue days, R(t)).

## Decision

```
I = round_half_up( 0.30 × I_raw + 0.70 × I_adapt )      then ordered constraints (§3.4)
```

- `I_raw`: the official ladder, driven by a stage machine and measured from the **actual** assessment date.
- `I_adapt`: the time until D-01's predicted recall falls to the target, given the updated half-life.

Why this shape:
- Both components are in the same unit (days), so the 30/70 blend is literal and explainable ("the fixed schedule says 14 days, your evidence says 8; we use 10").
- D-01's H0 and G_MAX are calibrated so that a nominal student gets `I_raw = I_adapt` for the first three steps. For that student, the blend reproduces Days 1, 3 and 7 exactly.
- Strong students drift later and weak students drift earlier, which is what the 70% adaptive share is for.

**Calibration mode (decision A).** While `CALIBRATION_MODE = true` (V1), the checkpoints D1/D3/D7/D21 are **hard reference ceilings** during each of an LU's cycles: the first cycle, and every cycle started by a confirmed re-entry ([D-23](D-23_EVIDENCE_PIPELINE_AND_CYCLES.md) §3). Adaptive scheduling may move a review earlier, but never past the **next uncovered checkpoint** (constraint C5a). A checkpoint is *covered* by any assessment of the LU on or after that checkpoint day. Calibration mode is a property of the versioned ParameterSet. It ends only when a future parameter/model version sets it to `false`, never through per-student evidence. Day 21 remains the minimum for Level-4 exit (D-03) in both modes.

Rejected alternatives:
- **Blending due *dates* rather than intervals.** Equivalent when both are measured from the same date, but less clear once delays happen.
- **Ceilings relative to the actual review date** (interval ≤ ladder gap). This avoids back-to-back reviews after a late one, but the checkpoints stop being fixed reference days (a nominal student would miss Day 21).
- **Ending calibration per student after enough evidence.** Rejected by decision A. Calibration is a model-version property.

---

## 1. Inputs

| Input | Source |
|---|---|
| `H'` (updated half-life), `p` (LU weighted accuracy this event) | D-01 |
| Ladder stage `s ∈ {0,1,2,3}`, cycle anchor date (Day 0), `I_sched`, status | RevisionSchedule |
| Whether D-03 reported exit for this event | D-03. The event order is fixed by [D-23](D-23_EVIDENCE_PIPELINE_AND_CYCLES.md) §2. |
| Assessment local date, user timezone | Injected clock |
| Flags: first assessment of this LU today? Same local day as the anchor (Day 0)? | Derived |
| Confidence (optional), normalized to [0,1]: mean per-question confidence for the LU in this attempt, else confidence on a learning log for this LU since its last assessment | LearningSession / QuizResponse |
| L4 attained (not yet exited)? | D-03 |
| Events outside assessments: re-logged learning on the LU, syllabus change, exit | Domain events |

## 2. Outputs

- `next_due` (local date), `I` (days), `I_raw`, `I_adapt`, the new stage `s'`
- `I_sched`, persisted on the schedule: set to `I` on a first-of-day interval-computing event, unchanged by C2, C3, C6 and C7, 1 for a new cycle, and none once the LU is exited or inactive (audit Q-28)
- Derived at any time `now` (not stored): `overdue_days = max(0, now − next_due)`, `R(now)` (D-01). Quiz selection uses these for priority.
- Reason codes (§9)

## 3. Formulation

### 3.1 Raw component: the ladder stage machine

```
GAPS = [1, 2, 4, 14]          # gaps between Day 0,1,3,7,21
LU created (Day 0):  s = 0, next_due = anchor + 1, I_sched = 1    (always Day 1)
Re-entry confirmed on c:  the same, with anchor = c               (D-23 §3)

on an assessment event (first of the local day for this LU, and not on Day 0):
    if p ≥ QUALIFYING_SCORE (0.35):  s' = min(s + 1, 3)    # step passed
    else:                            s' = 0                # ladder restarts
    I_raw = GAPS[s']                                       # measured from the ACTUAL assessment date
```

- For an on-time student, the raw ladder alone gives Days 1, 3, 7, 21. After Day 21 it repeats the last gap (14 days) until exit.
- Delay shifts the whole remaining ladder, because gaps are measured from the actual date. This is how the raw component "changes due to delay" (SCH-02).
- The raw component uses the 35% completion threshold as its pass/fail line. It is deliberately quality-agnostic above that line, because quality is the adaptive component's job.

### 3.2 Adaptive component

```
target  = R_TARGET_OVERCONF (0.85)  if overconfident  else  R_TARGET (0.80)
I_adapt = H' × log2(1 / target)
overconfident ⇔ confidence is present  AND  confidence − p ≥ CONF_GAP (0.25)
```

- `I_adapt` is the time until D-01's predicted recall decays to the target.
- Signals enter as follows:

| RET-02 signal | Where it enters |
|---|---|
| Prior retention | H (D-01) |
| Quiz accuracy | p → G → H |
| Question difficulty | Response weights (D-01) |
| Response history | H accumulates it |
| Time since assessment | B (D-01) |
| Revision delay | B (D-01) and raw re-anchoring |
| Confidence mismatch | Stricter target |
| Mastery | D-03 exit confirmation, and question *level* in selection |

- **Overconfidence** schedules to a stricter recall target, which shortens the interval by a factor of log2(1/0.85)/log2(1/0.80) = **0.728**.
- **Underconfidence** never lengthens intervals. Self-report can make MARS more careful, never less (principle 1).

### 3.3 Blend

```
I_blend = W_RAW × I_raw + W_ADAPT × I_adapt        W_RAW = 0.30, W_ADAPT = 0.70
I       = round_half_up(I_blend)
```

### 3.4 Ordered constraints (applied in this order)

| # | Constraint | Rule |
|---|---|---|
| C1 | **Exited** | An exited LU has no due date and no `I_sched`. Stop. This includes the event on which D-03 reports exit: the schedule becomes exited on that event, and the event date is its exit date (finding F1, [D-23](D-23_EVIDENCE_PIPELINE_AND_CYCLES.md) §2). |
| C2 | **Day-0 evidence** | Evidence on the anchor's local day (the post-log quiz) updates D-01, but `next_due` stays Day 1 and the stage is unchanged (CAD-03). |
| C3 | **Same-day additional evidence** | The stage never **advances** (at most one ladder step per local day). If `p ≥ 0.35` the stage is unchanged. If `p < 0.35` it resets to 0, as on any event (invariant 4, audit Q-21). Compute `I` with the resulting stage's gap and the new H'. C4 then gives `I = 1` for `p < 0.35`. `next_due = min(existing next_due, today + I)`, so same-day evidence can only pull a review earlier. Here `I` is the value after C4, C5 and C5a, and C6 applies after the `min` (ratified 2026-10-11). `I_sched` is unchanged (audit Q-28). |
| C4 | **Recovery** | If `p < 0.35`: `I = 1` (REC-01, "reschedule sooner"). |
| C5 | **Floor / ceiling** | `I = clamp(I, 1, I_MAX = 60)`. One primary quiz per day, and an active-cycle LU is observed at least every 60 days. |
| C5a | **Calibration checkpoint ceiling** (only when `CALIBRATION_MODE`) | Let `k` = the smallest checkpoint in `CHECKPOINT_DAYS` greater than today's day offset (today's assessment covers every checkpoint ≤ today's offset). If such a `k` exists: `I = min(I, anchor + k − today)`. This is always ≥ 1. After Day 21 is covered there are no more ceilings. |
| C6 | **Exit confirmation** | If D-03 reports L4 attained, the LU has not exited, `today < anchor + 21` and `next_due > anchor + 21`, then `next_due = anchor + 21`. The first review that can confirm exit is not postponed past Day 21. |
| C7 | **Re-logged learning** (non-assessment event) | `next_due = min(next_due, log_date + 1)` (LOG-04: learning may change internal scheduling). New learning is verified by evidence the next day. H, D and stage are unchanged. |
| C8 | **Syllabus removal** | LUs mapped only to removed topics become `inactive`, with no due date (SYL-03). |

Early assessment of strong LUs (STR-02) and prerequisite-driven checks are **selection** decisions. When they happen, the LU is simply assessed before its due date, and D-01's `B < 1` reduces the gain accordingly.

## 4. Normalization

All intervals are in **whole** local calendar days. The deterministic core never uses fractional days, and timezone mechanics live outside the core (decision G). `I_raw`, `I_adapt` and `I_blend` are real numbers. `I` is an integer in `[1, 60]`. Confidence scales (e.g. a 1–5 scale) map linearly to [0,1] (1 → 0, 5 → 1).

## 5. Boundary conditions

| Case | Result |
|---|---|
| Newly logged LU | Due Day 1, whatever the self-reported difficulty or confidence. |
| `p` exactly 0.35 | Step passes (≥). |
| `p` < 0.35 | Stage 0, `I = 1`. |
| `I_blend` = 0.5 or other tiny values | Floor → 1. |
| Perfect student, long H | Capped at 60 days until exit. |
| Calibration mode, any cycle | The next review is never later than the current cycle's next uncovered checkpoint (C5a). A re-entered cycle counts its checkpoints again from its new anchor (D-23 §3). |
| C3, C6 or C7 moved `next_due` | `I_sched` keeps the interval computed at the last first-of-day assessment. The following review is early relative to it, so D-01 gives B < 1 (audit Q-28, D-23 §1, examples A–C). |
| D-03 reports exit on this event | Exited: no due date, no `I_sched`, no interval computed. An exit report without level 4, or before Day 21, is rejected (D-23 §2). |
| Late review past a checkpoint | That checkpoint is covered by the late review. The next ceiling is the following checkpoint, which may be only a day away (Example 4). |
| Two assessments of the LU on the same day | Only the first can advance the stage. Later ones can only shorten the interval. A later one with `p < 0.35` resets the stage to 0 and makes the LU due tomorrow. At exactly 0.35 or above, the stage stays as the first assessment left it (C3, audit Q-21). |
| Exam attempt date earlier than `next_due` | **Deferred (D-12).** V1 schedules normally and records reason `SCH_BEYOND_ATTEMPT_DATE`. |

## 6. Minimum-data behavior

With no evidence, the schedule is purely the ladder's first step (Day 1). With a single evidence event, both components are defined (`I_adapt` comes from H0 × G). No special case is needed.

## 7. Evolution over repeated assessments

- **Nominal (p = 0.90), calibration mode:** Days 1 → 3 → 7 → 17 → 21 → 48 (Example 1). At the fourth step memory evidence pulls the review to Day 17, and the Day-21 checkpoint is still honored.
- **Strong (p = 1.0), calibration mode:** Days 1 → 3 → 7 → 21 → 81. Exactly the ladder, then adaptive (60-day cap).
- **Calibration mode off (future version):** nominal Days 1 → 3 → 7 → 17 → 32, and strong Days 1 → 4 → 12 → 35 (Example 6). Strong LUs fade from the daily quiz automatically (STR-01).
- **Weak:** stays at 1–2-day intervals until performance recovers, then accelerates (Example 3).
- The raw stage stops at 3 (14-day gap). The adaptive part keeps growing with H until the 60-day ceiling or exit.

## 8. Missed assessments

- `next_due` is **not** moved when missed. The LU becomes overdue and carries forward (SCH-03, DEBT-02). Priority rises through `overdue_days` and falling `R(now)`.
- On the late assessment:
  - The raw gap is measured from the actual date, so the ladder shifts.
  - D-01's spacing factor B rewards late success and does not soften late failure.
  - The stage still advances only by one step (with p ≥ 0.35). Missing reviews never skips ladder steps.
  - In calibration mode, the late review covers the missed checkpoint, and the next review is capped at the following checkpoint (C5a).
- Missing reviews never changes displayed values (C-01). Debt accounting is separate (DEBT-*).

## 9. Reason codes

| Code | Template |
|---|---|
| `SCH_FIRST_REVIEW_DAY1` | "First check tomorrow (Day 1)." |
| `SCH_LADDER_STEP` | "Step {s'} of the revision ladder: next in {I} days." |
| `SCH_ADAPTIVE_LONGER` / `SCH_ADAPTIVE_SHORTER` | "Your recall ({p}%) moved the next review {later/earlier} than the standard schedule ({I_raw}→{I} days)." |
| `SCH_LADDER_RESET` | "Below 35% — restarting the revision ladder." |
| `SCH_RECOVERY_NEXT_DAY` | "We'll check this again tomorrow." |
| `SCH_CONFIDENCE_MISMATCH` | "Your confidence was higher than your result — reviewing a bit sooner." |
| `SCH_DELAY_SHIFTED` | "Reviewed {k} days late — later reviews shift accordingly." |
| `SCH_DAY0_KEEPS_DAY1` | "Today's quiz counts; the Day-1 check still happens tomorrow." |
| `SCH_SAME_DAY_ONLY_SHORTEN` | "Extra practice today can bring reviews forward, not push them back." |
| `SCH_CALIBRATION_CHECKPOINT` | "Reference checkpoint Day {k}: next review no later than Day {k} (adaptive schedule suggested {I_pre} days)." |
| `SCH_EXIT_CONFIRMATION` | "You're at exam level — one check on Day 21 can lock this in." |
| `SCH_RELEARN_LOGGED` | "New learning logged — we'll verify it tomorrow." |
| `SCH_INTERVAL_CAPPED` | 60-day ceiling applied. |
| `SCH_OVERDUE` | "{k} days overdue." |
| `SCH_BEYOND_ATTEMPT_DATE` | Internal. The next review falls after the exam date. |

## 10. Worked examples

All values come from D-01 and D-02 as specified. Unit-weight responses.

Examples 1–5 use calibration mode (V1). "I (C1–C5)" is the interval before the C5a checkpoint ceiling.

**Example 1: nominal student (p = 0.90 every review).**

| Review day | H' | I_raw | I_adapt | I_blend | I (C1–C5) | Ceiling | I | Next due |
|---|---|---|---|---|---|---|---|---|
| 1 | 6.213 | 2 | 2.000 | 2.00 | 2 | Day 3 | 2 | **Day 3** |
| 3 | 12.425 | 4 | 4.000 | 4.00 | 4 | Day 7 | 4 | **Day 7** |
| 7 | 24.850 | 14 | 8.000 | 9.80 | 10 | Day 21 | 10 | Day 17 |
| 17 | 49.701 | 14 | 16.000 | 15.40 | 15 | Day 21 | **4** | **Day 21** |
| 21 | 99.401 | 14 | 32.000 | 26.60 | 27 | — | 27 | Day 48 |

The ladder is reproduced exactly for Days 1, 3 and 7. Memory evidence pulls one review earlier (Day 17), and the Day-21 checkpoint still applies.

**Example 2: perfect student (4/4 every review).**

| Review day | H' | I_raw | I_adapt | I_blend | I (C1–C5) | Ceiling | I | Next due |
|---|---|---|---|---|---|---|---|---|
| 1 | 9.319 | 2 | 3.000 | 2.70 | 3 | Day 3 | **2** | Day 3 |
| 3 | 27.957 | 4 | 9.000 | 7.50 | 8 | Day 7 | **4** | Day 7 |
| 7 | 83.870 | 14 | 27.000 | 23.10 | 23 | Day 21 | **14** | Day 21 |
| 21 | 251.609 | 14 | 81.000 | 60.90 | 60 (C5 cap) | — | 60 | Day 81 |

In calibration mode a strong student follows the reference ladder exactly. If D-03 reports L4 attained before Day 21, the Day-21 ceiling already guarantees the exit-confirming review (C6 is then redundant). C6 matters when calibration mode is off (Example 6).

**Example 3: weak start, recovery** (4 questions, wrong d = 0.5).

| Review day | p | Stage | H' | I_raw | I_adapt | I_blend | Constraint | I | Next due |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 0.308 | 0 (reset) | 1.553 | 1 | 0.500 | 0.65 | C4 recovery | 1 | Day 2 |
| 2 | 0.571 | 1 | 1.109 | 2 | 0.357 | 0.85 | C5 floor | 1 | Day 3 |
| 3 | 1.000 | 2 | 3.328 | 4 | 1.071 | 1.95 | — | 2 | Day 5 |

**Example 4: missed review** (Day-3 review taken on Day 6; state after Day 1 as in Example 1). The Day-6 review covers D3. The next uncovered checkpoint is D7.

| Outcome on Day 6 | p | H' | I_raw | I_adapt | I (C1–C5) | I (C5a) | Next due | Calibration off |
|---|---|---|---|---|---|---|---|---|
| 4/4 | 1.000 | 24.850 | 4 | 8.000 | 7 (6.80) | 1 | Day 7 | Day 13 |
| 3/4, wrong answer hard (d = 0.8) | 0.833 | 9.319 | 4 | 3.000 | 3 (3.30) | 1 | Day 7 | Day 9 |
| 1/4 | 0.308 | 3.106 | 1 | 1.000 | 1 (C4) | 1 | Day 7 | Day 7 |

This is the accepted cost of fixed reference checkpoints: a late review can be followed immediately by the next checkpoint.

**Example 5: confidence mismatch.** State after Day 1 as in Example 1. The Day-3 review scores 3/4 (wrong answer easy) → p = 0.75, H' = 5.824.
- No confidence: I_adapt = 5.824 × 0.3219 = 1.875 → I_blend = 0.3·4 + 0.7·1.875 = 2.51 → **3 days** (Day 6).
- Stated confidence 1.0 (1.0 − 0.75 ≥ 0.25 → overconfident): I_adapt = 5.824 × 0.2345 = 1.366 → I_blend = 2.16 → **2 days** (Day 5), with `SCH_CONFIDENCE_MISMATCH`.

**Example 6: calibration mode off (a future parameter version).** The same nominal student as Example 1 follows the pure blend: Days 1 → 3 → 7 → 17 → **32** (at Day 17, I = 15). The perfect student of Example 2 follows Days 1 → **4** → **12** → **35**. If D-03 reports L4 attained after Day 12, C6 pulls Day 35 to **Day 21** (`SCH_EXIT_CONFIRMATION`).

## 11. Failure modes

| Failure mode | Mitigation |
|---|---|
| Too many LUs due on one day, so the quiz overflows 20 minutes | Selection prioritizes by overdue days, R(now) and importance. The overflow carries forward (TIME-03), and D-01's B handles the delay. Load smoothing is a selection concern and may be added there. |
| Raw ladder and adaptive disagree strongly, confusing students | The reason code shows both numbers. The blend is always between them (invariant 3). |
| Oscillation between reset and advance for borderline students (p ≈ 0.35) | The raw component is only 30%. H changes smoothly. REC-03 escalation handles repeated failure. |
| Confidence gaming (always reporting low confidence) | Underconfidence never lengthens intervals, so there is no gain from gaming. |
| Large overdue backlog after a long absence | Carried forward, never dropped. Debt rules and nudges apply. |
| Exam date ignored | Deferred (D-12). Recorded as a reason code for now. |

## 12. Invariants

1. The first due date of a new LU is Day 1.
2. `1 ≤ I ≤ 60`, and the stage ∈ {0,1,2,3}.
3. Before rounding and constraints, `min(I_raw, I_adapt) ≤ I_blend ≤ max(I_raw, I_adapt)`.
4. `p < 0.35 ⇒ s' = 0 and I = 1`. This holds on every assessment event that computes an interval, including same-day non-first events (C3). Day-0 evidence (C2) leaves the stage at its initial 0 and the due date at Day 1.
5. The stage advances at most one step per LU per local day. A same-day non-first event never advances it, though it may reset it (invariant 4).
6. Same-day non-first evidence and re-logged learning can only move `next_due` earlier.
7. A missed due date is never dropped. `next_due` changes only on evidence, re-logged learning (earlier only), exit confirmation (earlier only), exit, or syllabus inactivation.
8. Confidence can shorten intervals and never lengthen them.
9. Exited and inactive LUs have no due date and no `I_sched`.
10. Given the same evidence, events, parameters and clock, schedules are identical on replay.
11. In calibration mode, during each cycle, `next_due ≤ anchor + k`, where `k` is that cycle's next uncovered checkpoint.
12. Calibration mode changes only with the ParameterSet version, never per student.
13. An event on which D-03 reports exit leaves the schedule exited, with no due date and no `I_sched` (D-23 invariant 1).
14. `I_sched` is present exactly when the schedule is active. It changes only on a first-of-day interval-computing assessment or at cycle creation (audit Q-28).

## 13. Parameters

| Parameter | Value | Rationale |
|---|---|---|
| `GAPS` | [1, 2, 4, 14] | The official ladder Day 1/3/7/21 (product-fixed). |
| `W_RAW` / `W_ADAPT` | 0.30 / 0.70 | Product-fixed. |
| `QUALIFYING_SCORE` (raw pass line) | 0.35 | The product-fixed completion threshold, reused so the "fixed" component has one familiar pass line. |
| `R_TARGET` | 0.80 | From D-01. |
| `R_TARGET_OVERCONF` | 0.85 | One notch stricter than the normal target. It gives about 27% shorter intervals when self-assessment has proven unreliable. |
| `CONF_GAP` | 0.25 | One full step on a 5-point confidence scale above demonstrated accuracy. Smaller gaps are within noise for 2–4-question slices. |
| `I_MAX` | 60 days | An active-cycle LU is re-observed at least every two months. It is short enough that exit decisions never rest on very old evidence, and long enough not to burden strong students. |
| `MIN_CYCLE_DAYS` | 21 | Product-fixed (EXIT-01), used by C6. |
| `CHECKPOINT_DAYS` | [1, 3, 7, 21] | The official reference ladder. `GAPS` are its successive differences. |
| `CALIBRATION_MODE` | true (V1) | Decision A. Checkpoints act as hard ceilings until a future calibrated model version turns this off. |

## 14. What must NOT be delegated to an LLM

- Computing any interval, stage, due date or constraint
- Deciding that a student is overconfident (it is a numeric comparison)
- Deciding to skip, postpone or drop a review
- Choosing exceptions for exam dates, holidays or "busy weeks". Any such feature needs an explicit deterministic rule.

An LLM may only phrase reason codes.
