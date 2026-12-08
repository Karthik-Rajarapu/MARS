# D-23 — Evidence Application Order, Exit Transition and Retention Cycles

> **Status:** Accepted, 2026-10-11. Approved by the product owner as audit **Q-28** (option B, scheduled-interval semantics) and **Q-29** (option A, re-entry after exit). It also fixes post-milestone audit finding **F1**: an exit event could leave an active schedule with a future due date.
> **Amended 2026-10-11:** Q-30 (re-entry recommendations are guidance; confirmation without a recommendation is allowed; the trigger policy is deferred as D-24) and Q-31 (re-logging an exited LU never starts a cycle) are resolved in §4.
> **Amended 2026-12-08** (audit Q-43, approved by the product owner): D-03 rule A4 (L3/L4 on two distinct days) is removed, so the L4 clearance repeated in each cycle (§3) no longer needs two distinct days. The application order, the exit transition and the Day-21 minimum are unchanged. On the 1/3/7/21 ladder an LU can exit on its cycle's Day 21.
> **Rules served:** EXIT-01…04, SCH-01…07, MAS-02…04, RET-01, CAD-03, LOG-04, A-07, product invariants 5 and 6.
> **Depends on:** [D-01](D-01_RETENTION_MODEL.md), [D-02](D-02_ADAPTIVE_INTERVAL.md), [D-03](D-03_MASTERY_MODEL.md). It amends their contracts as stated below and does not change their formulas.
> **Date:** 2026-10-11

---

## Context

D-01, D-02 and D-03 each define one model for one LU and one event. Three things between them were undefined or wrong:

1. **The order of the three models within one event, and who applies an exit.** D-03 decides exit (§3.5). D-02 C1 says an exited LU has no due date. Nothing applied D-03's exit to the schedule, so the exiting event could still get an active schedule with a future due date (finding F1). The application would have had to correct the schedule itself.
2. **What `I_sched` means.** D-01's spacing factor `B = Δt / I_sched` needs "the interval that was scheduled for this review, from D-02". D-02 stored only `next_due`. After C3, C6 or C7 move `next_due`, "next_due − the date it was set" is no longer the interval D-02 computed. Callers had to reconstruct or guess the value.
3. **Re-entry.** A-07 and EXIT-03 say weak manual revision leads MARS to recommend re-entering the cycle, and the student confirms. No record defined what re-entry does to the anchor, stage, ceilings, mastery or retention.

## Decision

### 1. Scheduled interval `I_sched` (Q-28, option B)

**`I_sched` is the interval `I` that D-02 computed at the last interval-computing assessment of the LU's current cycle.** That is the value after C4, C5 and C5a, before any date adjustment. Later changes to `next_due` do not redefine it.

| Event | `next_due` | `I_sched` |
|---|---|---|
| Cycle created (newly logged LU, or re-entry §3) | anchor + 1 | **1** (`GAPS[0]`, the Day-0 → Day-1 step) |
| First assessment of the local day that computes an interval (§3.1–C5a) | today + I (then C6) | **I** |
| C2 Day-0 evidence (no interval computed) | unchanged (Day 1) | unchanged |
| C3 same-day non-first assessment | min(existing, today + I) | **unchanged** |
| C6 exit confirmation | pulled to anchor + 21 | **unchanged** |
| C7 re-logged learning | min(existing, log + 1) | **unchanged** |
| Missed review (no event) | unchanged | unchanged |
| Exit (§2) or syllabus inactivation (C8) | none | **none** |

- `I_sched` is **persisted** on the RevisionSchedule (`scheduled_interval`). It is an integer in `[1, I_MAX]` while the schedule is active, and absent exactly when `next_due` is absent (D-02 invariant 9).
- D-01 takes `I_sched` from the RevisionSchedule passed to the core. The application never reconstructs it from dates. An exited LU has none, and manual revision uses the neutral `B = 1.0` (audit Q-20, unchanged).
- `next_due` (when the next review is due) and `I_sched` (the spacing D-02 last chose) are distinct. They differ after C3, C6, C7 or a late review.

**Consequence: an early review caused by C3, C6 or C7 gets a reduced gain, like any other early review (D-01 §5, B < 1).**

| Example | `I_sched` | Review | Δt | B |
|---|---|---|---|---|
| A (C3). Nominal student, Day 7: the first event sets I = 10 (due Day 17). A same-day retry scores 0.2: stage 0, due Day 8. | 10 | Day 8 | 1 | clamp(1/10) = **0.5** |
| B (C6). Perfect student, calibration mode off (D-02 Example 6): Day 12 sets I = 23 (due Day 35). L4 attained, so C6 pulls the due date to Day 21. | 23 | Day 21 | 9 | clamp(9/23 = 0.391) = **0.5** |
| C (C7). Day 3 sets I = 4 (due Day 7). Learning re-logged on Day 4, so due Day 5. | 4 | Day 5 | 2 | clamp(2/4) = **0.5** |
| D (late). Day 1 sets I = 2 (due Day 3). Reviewed on Day 6. | 2 | Day 6 | 5 | clamp(5/2) = **1.5** (D-01 Example 2) |

Reconstructing the interval from `next_due` would have given B = 1 in examples A–C. That is the drift this decision removes.

### 2. Event order and the exit transition (finding F1)

One assessment event for one LU is applied by the core in this fixed order (TECHNICAL_ARCHITECTURE §5, `applyEvidence`). The caller supplies the LU's current RetentionState, MasteryState and RevisionSchedule, and the event's answered responses.

| Step | Model | Inputs taken from earlier steps | Notes |
|---|---|---|---|
| 0 | Validation | — | The LU's status is the schedule status. The event date must not precede the cycle anchor (active LU), the last applied assessment, the last retention evidence or the last mastery event. |
| 1 | **D-01** retention | `I_sched` from the schedule (§1); none for an exited LU | Produces p, H', D before and after. |
| 2 | **D-03** mastery | D before and after (step 1); anchor and status from the schedule | Produces the level, L4 clearance and **exit** (E1–E4). |
| 3 | **D-02** scheduling | p and H' (step 1); L4 attained and exit (step 2) | If step 2 exited the LU: the **exit transition**. Otherwise C2–C6 as before. |

**Exit transition.** When D-03 reports exit on an event, D-02 applies C1 to that same event. The schedule becomes `exited`, with **no due date** and **no `I_sched`**, and the exit date is the event date. No interval is computed. D-02 rejects an exit report that D-03 could not have made (level 4 not attained, or before Day 21).

- **Inactive LU:** evidence handling is deferred (it depends on SYL-03 and the GDL decisions, D-07). The core rejects it rather than guessing.
- **GDL attempts:** deferred (D-07). The core rejects them.
- **Baseline:** D-01 does not apply baseline evidence (D-01 §5). D-02 therefore has no p or H' for the event and leaves the schedule unchanged. D-03 applies baseline at half weight, never at L4 (BASE-02/03). A baseline event can never exit an LU.
- **Exited LU, non-manual attempt:** nothing changes (EXIT-02).
- **Exited LU, manual revision:** D-01 (with B = 1.0) and D-03 update the LU (EXIT-03). The schedule stays exited (C1). The event can never exit the LU again, and it can **never re-activate it**. Re-entry happens only through §3.

The core owns this ordering. The application persists the three resulting states and does not correct the schedule itself.

### 3. Re-entry after exit (Q-29, option A)

Re-entry is an **explicit state transition** that the student confirms (A-07, EXIT-03). Assessment processing never performs it (§2).

**Precondition:** the LU's schedule is `exited`. A preceding recommendation is **not** required (§4, Q-30). The confirmation date `c` is not earlier than the exit date, the last retention evidence `t_last` or the last mastery event. Inactive LUs cannot re-enter.

**Effect: a fresh scheduling and mastery cycle, with D-01's memory estimates preserved.**

| State | After re-entry |
|---|---|
| RevisionSchedule | A new cycle: anchor (Day 0) = `c`, stage 0, `next_due` = `c` + 1, `I_sched` = 1, no assessment in this cycle yet, no exit date, status `active`. The cycle number increases by 1 (the first cycle is 1). This is exactly the D-02 initial schedule of a newly logged LU, anchored at `c`. |
| MasteryState | D-03's documented initial state: level 0, empty level windows, no L4 clearance date, no last event (D-03 §5 "No evidence"). |
| RetentionState | **Unchanged.** H, D, W_cum, C_cum and `t_last` are kept. Re-entry is not evidence. It neither erases retained knowledge nor pretends retention starts from zero, and no timestamp is rewritten or backdated. |

**The new cycle follows every cycle rule again, measured from the new anchor:**
- Day-0 evidence on `c` keeps the Day-1 review (C2, CAD-03).
- In calibration mode the D1/D3/D7/D21 checkpoints are ceilings again (C5a). D-02's "first cycle" wording is amended to "each cycle".
- The Day-21 minimum (E2, EXIT-01) and exit confirmation (C6) use the new anchor.
- L4 must be cleared again with fresh windows: ≥ 3 weighted first-time L4 answers, and a successful L4 check on or after the new Day 21 (MAS-04). Since Q-43 the answers need not fall on 2 distinct days.

**Subsequent evidence** is validated against the new cycle: evidence dated before `c` is rejected (it precedes the anchor), and so is evidence before `t_last`. Evidence that was applied before re-entry stays in history and is never replayed into the new mastery windows.

**What the cycle does not change:**
- **A-13 is per student × question, not per cycle.** A question answered in an earlier cycle is still a repeat, so it is retention evidence only, not mastery evidence.
- **The first review after re-entry** measures Δt from the preserved `t_last` against `I_sched` = 1. A long gap therefore gives the maximum spacing factor B = 1.5 on success and normal shrinkage on failure. This is the existing D-01 rule for a delayed review, applied unchanged.
- **Readiness.** Re-entry produces no ReadinessSnapshot (RDY-06). The LU's reset mastery level reaches displayed readiness only through the next `assessment` snapshot that touches its chapters. Until the level is re-earned, the LU contributes M = level / ℓ_avail from the fresh state (conservative: never overstates).

### 4. Recommendations and re-logging (resolved 2026-10-11, approved by the product owner)

**Q-30: material weakness and re-entry recommendations.**
- A **material weakness** is a weakness of an **individual learning unit**. A low score on a whole manual-revision assessment is not, by itself, a material weakness of any particular LU.
- A re-entry recommendation is **guidance, not authorization**. It never changes state, and §3 does not depend on it.
- A student may explicitly confirm re-entry for any exited LU **without** having received a recommendation.
- The re-entry transition and its validation (§3) remain authoritative and unchanged.
- **Deferred (D-24):** the threshold that makes an LU's weakness "material" and the policy for when a recommendation is shown. No accuracy threshold or recommendation algorithm is defined, and the core computes **no** recommendation until D-24 is specified.

**Q-31: re-logging an exited LU.**
- Re-logging or reinforcing an **exited** LU never starts a new cycle and never re-activates its schedule. The schedule stays `exited`, with no due date and no `I_sched` (D-02 C7, invariant 9).
- Only the explicit, student-confirmed re-entry transition (§3) starts a new cycle, with its new anchor, stage 0, fresh mastery cycle and unchanged D-01 retention state.

| Former open question | Resolution |
|---|---|
| Q-30 (resolved above) | **The re-entry recommendation trigger.** EXIT-03 recommends re-entry when manual-revision evidence "shows material weakness (< `QUALIFYING_SCORE`)". Is that the LU's D-01 event accuracy p, or the manual-revision attempt's score (CMP-01)? May a student confirm re-entry without a recommendation? The core computes no recommendation. Its transition requires only an exited LU and an explicit confirmation. |
| Q-31 (resolved above) | **Learning re-logged on an exited LU.** DOMAIN_MODEL (LearningSession) says a session that "creates or reinforces an LU with no active cycle starts one". D-02 C7 and invariant 9 keep an exited LU without a due date, and Q-29 makes re-entry an explicit, confirmed transition. Does re-logging an exited LU start a new cycle (and if so, is it the §3 transition), or is it recorded with no scheduling effect? The core keeps the D-02 behavior (no effect) until this is decided. |

## Rationale

- **Persisting `I_sched`** makes D-01 depend only on recorded facts. Reconstructing it from `next_due` silently changes B whenever C3, C6 or C7 moved the date (examples A–C).
- **A single core-owned order** makes exit a property of the event, not of how the application chains calls. "An exited LU is never resurfaced" (invariant 6) then holds by construction.
- **Re-entry option A** gives the student a full, honest cycle: the ladder, ceilings, Day-21 minimum and L4 clearance all apply again. Keeping D and H respects demonstrated history, and D-01's normal update corrects it with the new evidence.

## Consequences

- RevisionSchedule gains `scheduled_interval` (`I_sched`), `cycle` and `exit date` (DOMAIN_MODEL).
- D-01's `I_sched` input comes from the RevisionSchedule (D-01 §1).
- D-02's calibration ceilings and invariant 11 apply to each cycle (D-02, SCH-07).
- The evidence pipeline, the exit transition and the re-entry transition are core functions. Their tests name F1, Q-28 and Q-29.
- Golden replay fixtures cover a normal path to exit, a failed review with regression, and re-entry (TECHNICAL_ARCHITECTURE §7).

## Invariants

1. After any event for which D-03 reports exit, the schedule is `exited`, with no due date and no `I_sched` (F1).
2. No event moves a schedule from `exited` to `active`. Only the re-entry transition does.
3. `I_sched` is present exactly when the schedule is active. It is changed only by a first-of-day, interval-computing assessment and by cycle creation.
4. Re-entry leaves H, D, W_cum, C_cum and `t_last` bit-identical, and resets the schedule and mastery to their initial states at the new anchor.
5. No exit occurs before Day 21 of the current cycle, and no exit occurs without a successful L4 check in that cycle on or after its Day 21.
6. Replaying the same events, including re-entry confirmations, with the same parameters gives identical states.

## What must NOT be delegated to an LLM

Applying evidence, ordering the models, deciding exit, and performing re-entry. An LLM may phrase the recommendation and its reason codes. It never decides whether an LU re-enters.
