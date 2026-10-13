# D-01 — Retention Model

> **Status:** Accepted (design). Parameter values are provisional until calibrated against real evidence (see §14).
> **Amended 2026-09-26:** elapsed time is measured in whole local calendar days (decision G). Answered responses from abandoned attempts are evidence (decisions E and C-16).
> **Amended 2026-10-10:** a successful manual revision of an exited LU uses a neutral spacing factor B = 1.0, because an exited LU has no scheduled interval (audit Q-20). A predicted-recall value that underflows to zero in floating point is reported as the smallest positive double, so 0 < R ≤ 1 always holds (audit Q-22).
> **Amended 2026-10-11:** `I_sched` is the interval D-02 computed at the last interval-computing assessment. It is persisted on the RevisionSchedule and read from there. Later moves of `next_due` under C3, C6 or C7 do not redefine it (audit Q-28, [D-23](D-23_EVIDENCE_PIPELINE_AND_CYCLES.md) §1). Re-entry after exit keeps H, D, W_cum, C_cum and t_last unchanged (audit Q-29, D-23 §3).
> **Rules served:** RET-01, RET-02, EXIT-02, EXIT-03, BASE-03, CONF-02, LOG-04.
> **Consumers:** [D-02](D-02_ADAPTIVE_INTERVAL.md) (scheduling), [D-03](D-03_MASTERY_MODEL.md) (retention gate), [D-04](D-04_READINESS_MODEL.md) (retention component).
> **Date:** 2026-09-26

---

## Context

MARS must estimate, per student and Learning Unit (LU), how well the student currently remembers it. The estimate must be deterministic, explainable in one sentence, driven by demonstrated performance (not self-report), and cheap to recompute by replay.

Two different questions need answering, and conflating them causes bugs:

| Question | Quantity | Changes with time alone? | Displayed? |
|---|---|---|---|
| "How well did the student *demonstrate* recall recently?" | **D**, demonstrated retention | **No** | Yes (post-quiz, and readiness via D-04) |
| "How likely is recall *right now*?" | **R(t)**, predicted recall | Yes (decays) | **No**. Internal to scheduling and priority only. |

This split is what makes the C-01 decision possible: displayed values never move with time, while scheduling still reacts to forgetting.

## Decision

A **half-life forgetting model** for R(t), plus an **evidence-smoothed demonstrated retention** D. The half-life grows after successful spaced recall and shrinks after weak recall.

Why a half-life model:
- It is interpretable: "your memory of this halves roughly every 12 days without review".
- It is standard in spaced repetition (exponential forgetting / half-life regression).
- It has one state variable per LU, so it is trivially reproducible.
- It can be calibrated so that a nominally performing student reproduces the official Day 1 → 3 → 7 ladder exactly (see §10, Example 1). The fixed and adaptive schedule components therefore agree when the student performs as expected.

Rejected alternatives:
- **Multi-parameter memory models** (e.g. difficulty/stability/retrievability models with fitted weights): more accurate at scale, but they need fitted parameters MARS does not have and are harder to explain. Revisit after calibration data exists (§14).
- **Plain accuracy averaging**: has no notion of forgetting and cannot drive scheduling.

---

## 1. Inputs

Per update event (one attempt × one LU):

| Input | Description |
|---|---|
| Prior state | `H` (half-life, days), `D` (demonstrated retention), `W_cum` (cumulative evidence weight), `C_cum` (cumulative correct-weighted evidence), `t_last` (time of last evidence, or the Day-0 log time), status |
| Responses | For each answered question mapped to the LU: correctness `c ∈ {0,1}`, normalized difficulty `d ∈ [0,1]`, and mapping multiplicity `m` (the number of LUs the question maps to) |
| `t` | Assessment **local date** (injected). Timezone mechanics stay outside the core (decision G). |
| `I_sched` | The interval (days) D-02 computed at the LU's last interval-computing assessment, or 1 for a new cycle. It is read from the persisted RevisionSchedule and never reconstructed from `next_due`, which C3, C6 and C7 can move without changing it (audit Q-28, [D-23](D-23_EVIDENCE_PIPELINE_AND_CYCLES.md) §1). An exited LU has none (Q-20). |
| Flags | `same_local_day` (t and t_last fall on the same local day), attempt kind (`manual_revision`, `baseline`, …), LU status (`active` / `exited`) |
| Parameter set | See §13 |

**Not inputs:** self-reported time, perceived difficulty, learning depth or confidence (CONF-02). Confidence affects scheduling only (D-02), never retention values.

## 2. Outputs

- Updated `H'`, `D'`, `W_cum' = W_cum + W`, `C_cum' = C_cum + Σ w·c` (used by D-04 for evidence sufficiency), `t_last' = t`
- Evidence summary for this event: `W` (evidence weight), `p` (weighted accuracy), growth factor `G`, spacing factor `B`
- Function `R(t) = 2^(−(t − t_last)/H)` for internal use by D-02 and quiz selection
- Reason codes (§9)

## 3. Formulation

**Step 1: response weights.** For each response:

```
w = (1/m) × ( c = 1 ? 1 : 1 − κ·d )        κ = WRONG_HARD_DISCOUNT = 0.5
```

- The `1/m` split stops a question tagged to several LUs from counting as full evidence for each of them.
- A wrong answer on a hard question is weaker evidence of forgetting than a wrong answer on an easy one. At maximum difficulty it counts half.

**Step 2: event evidence.**

```
W = Σ w          p = Σ (w·c) / W          (p ∈ [0,1])
```

**Step 3: demonstrated retention (displayed).**

```
D' = p                                      if W_cum = 0   (first evidence)
D' = (K·D + W·p) / (K + W)                  otherwise      K = K_PRIOR = 2
```

This is a pseudo-count blend. Previous demonstrated retention counts as K = 2 responses, so a typical quiz slice of 2–4 responses outweighs history ("demonstrated performance dominates") without one answer erasing it.

**Step 4: half-life update.**

```
if p ≥ R_TARGET:                                  # recall at or above the scheduling target
    if same_local_day:  G = 1                     # massed practice: no long-term gain
    else:
        B = clamp(Δt / I_sched, B_MIN, B_MAX)     # spacing factor, Δt = t − t_last in whole local days
        G = 1 + (G_MAX − 1) × (p − R_TARGET)/(1 − R_TARGET) × B
else:                                             # recall below target
    G = max(G_MIN, p / R_TARGET)

H' = clamp(H × G, H_MIN, H_MAX)
```

`G` is continuous at `p = R_TARGET` (G = 1 from both sides). Growth is linear in how far `p` exceeds the target. Shrinkage is proportional to how far `p` falls below it.

**Exited LU, manual revision (audit Q-20).** An exited LU has no revision schedule and therefore no `I_sched` (D-02 C1). For `manual_revision` evidence on an exited LU, the spacing factor is neutral: **`B = 1.0`**. Everything else in Steps 1–4 applies unchanged:
- same-day evidence still gives `G = 1` when `p ≥ R_TARGET`;
- a failed review still shrinks H by `max(G_MIN, p / R_TARGET)`.

No schedule is created or inferred for the LU. An active LU always has a scheduled interval and must supply it.

**Step 5: predicted recall (internal).**

```
R(t) = 2^( −(t − t_last) / H' )
```

`R` resets to 1 at each evidence event, because assessment with feedback is itself a retrieval.

**Numerical floor (audit Q-22).** In IEEE-754 doubles, `2^(−Δt/H)` underflows to 0 once `Δt/H` exceeds about 1074 (for example, H = 1 day and about three years without review). The core evaluates the formula exactly as written. Only when the result underflows to exactly 0 does it report the **smallest positive double** (`Number.MIN_VALUE` ≈ 4.9e−324) instead. Every representable result is returned unchanged. This keeps invariant 1 (`0 < R ≤ 1`) and invariant 6 (non-increasing in t) true. No core calculation consumes R: the retention update (Steps 1–4) never reads it.

**Initial state (Day-0 log):**

```
H0 = 1 / log2(1/R_TARGET) = 3.106 days
D = undefined ("not yet assessed"), W_cum = 0, t_last = log time
```

`H0` is **derived, not chosen**. It is the unique half-life for which R falls to `R_TARGET` exactly at Day 1, the first ladder step.

## 4. Normalization

- `d`: each source's difficulty scale is mapped linearly onto [0,1] at ingestion (Question Bank). The globally calibrated value is used when available (DIF-02). Missing difficulty → 0.5.
- `p`, `D`, `R ∈ [0,1]`. `H ∈ [H_MIN, H_MAX] = [1, 365]` days.
- Time is measured in **whole local calendar days** (decision G): `Δt = localDate(t) − localDate(t_last)`, an integer ≥ 0. "Same local day" ⇔ `Δt = 0`. `R(t)` is evaluated per local date. The application layer converts instants to local dates [A-01].

## 5. Boundary conditions

| Case | Behavior |
|---|---|
| `p = R_TARGET` | `G = 1`. H unchanged (RET_HELD). |
| `p = 1`, on-time | `G = G_MAX = 3`. |
| `p = 1`, very late | `G = 1 + 2 × 1.5 = 4` (maximum possible growth). |
| `p = 0` | `G = G_MIN = 0.5`. |
| Same local day as `t_last` (Day-0 post-log quiz, extension, retry, debt-clearing on the same day) | D updates. H may **shrink** but never **grow**. |
| Early review (`Δt < I_sched`) | `B < 1` reduces the gain, down to half (`B_MIN = 0.5`). |
| `H × G` outside the bounds | Clamped. Reason codes RET_HALF_LIFE_CAPPED / _FLOORED. |
| LU `exited` | No automatic updates. D and H are frozen (EXIT-02). Only `manual_revision` evidence updates them (EXIT-03). A successful manual revision on a later day uses `B = 1.0`, because there is no `I_sched` (audit Q-20). No schedule is created. |
| `Δt/H` so large that `2^(−Δt/H)` underflows to 0 | R is reported as the smallest positive double, never 0 (audit Q-22). Representable values are unchanged. |
| Abandoned attempt (any kind) | Answered responses are applied like any other evidence (EXT-04, CMP-05). Unanswered questions produce none. |
| Baseline | **Not applied to LU retention.** The baseline precedes the learning and belongs to topic-level evidence (D-04 §3.4). |
| Re-entry after exit (student-confirmed) | Not evidence. H, D, W_cum, C_cum and t_last stay unchanged. The first review of the new cycle measures Δt from t_last against `I_sched` = 1 (audit Q-29, D-23 §3). |
| LU merge/split | The new LU's state is rebuilt by replaying the union of its lineage evidence in time order. |
| Learning re-logged on an existing LU | No change to H or D (LOG-04). Scheduling effect is in D-02 (RELEARN_LOGGED). |

## 6. Minimum-data behavior

- **No evidence:** D is *undefined*, and the UI shows "not yet assessed", never 0%. H = H0 drives the first review (Day 1).
- **One response:** D = p (0 or 1). D-04 applies an evidence-sufficiency factor, so a single answer cannot produce full readiness credit.
- **Few responses:** K = 2 smoothing limits swings once any history exists (Example 4).

## 7. Evolution over repeated assessments

- With on-time reviews at p = 0.9, H doubles each review: 3.1 → 6.2 → 12.4 → 24.9 → 49.7 days. Intervals therefore grow geometrically, which is the spacing effect.
- D converges to recent demonstrated performance. Each new quiz slice with W ≈ 4 carries about 2/3 of the weight.
- Repeated weak performance halves H at worst per event, but never below 1 day. Recovery is fast once performance returns (Example 3), because growth is multiplicative.
- Strong LUs acquire long half-lives, so they naturally lose assessment priority (STR-01) without any special rule.

## 8. Missed assessments

- A missed review produces **no evidence**, so **D does not change** and nothing displayed changes (C-01).
- R(t) keeps decaying internally. The LU becomes overdue and its selection priority rises (consumed by quiz selection and D-02).
- When the late review happens:
  - **Success after delay:** B > 1 (up to 1.5), giving extra growth. The memory survived a longer gap, which is stronger evidence.
  - **Failure after delay:** normal shrinkage. No leniency for delay (conservative: never overstate).

## 9. Reason codes

| Code | Meaning (template) |
|---|---|
| `RET_FIRST_EVIDENCE` | "First evidence for {lu}: {p}% recalled." |
| `RET_STRENGTHENED` | "Strong recall ({p}%) — memory now lasts longer (half-life {H_old}→{H_new} days)." |
| `RET_STRENGTHENED_AFTER_DELAY` | "You recalled {lu} well after {Δt} days — extra strengthening." |
| `RET_EARLY_REVIEW_REDUCED_GAIN` | "Reviewed early; smaller strengthening." |
| `RET_HELD` | "Recall on target; schedule unchanged." |
| `RET_WEAKENED` | "Recall {p}% was below target — we'll review sooner." |
| `RET_SAME_DAY_NO_GROWTH` | "Same-day practice counts as evidence but doesn't lengthen intervals." |
| `RET_HALF_LIFE_CAPPED` / `RET_HALF_LIFE_FLOORED` | Bound applied. |
| `RET_FROZEN_EXITED` | "Locked in — not automatically reviewed." |
| `RET_MANUAL_REVISION_EVIDENCE` | Manual revision updated an exited LU. |

Reason codes carry their numeric parameters. Text is rendered by the Explanation module.

## 10. Worked examples

All values were computed with the parameters in §13. Responses are unit weight (m = 1).

**Example 1: nominal student reproduces the ladder.** Each review: 10 responses, 9 correct, wrong answer on an easy question (d = 0), so p = 0.90.

| Day | Δt | R_pred | p | D' | G | H' (days) |
|---|---|---|---|---|---|---|
| 0 (log) | — | — | — | — | — | 3.106 |
| 1 | 1 | 0.800 | 0.90 | 0.900 | 2.0 | 6.213 |
| 3 | 2 | 0.800 | 0.90 | 0.900 | 2.0 | 12.425 |
| 7 | 4 | 0.800 | 0.90 | 0.900 | 2.0 | 24.850 |

R_pred = 0.800 at every review shows the reviews land exactly at the target recall. D-02 turns these half-lives into intervals 2 and 4 days: Day 3 and Day 7, the official ladder.

**Example 2: late but successful.** After Day 1 of Example 1 (H = 6.213, D = 0.90), the Day-3 review is missed and taken on Day 6 (Δt = 5, I_sched = 2). The result is 4/4 correct.
- R_pred = 2^(−5/6.213) = **0.572** (internal: the model expected substantial forgetting)
- p = 1.0, B = clamp(5/2) = **1.5**, G = 1 + 2 × 1 × 1.5 = **4.0**, H' = **24.85**
- D' = (2 × 0.90 + 4 × 1.0)/6 = **0.967**

The same attempt with only 1/4 correct (wrong answers d = 0.5, W = 3.25, p = 0.308) gives G = max(0.5, 0.385) = 0.5, H' = **3.106**, and D' = (1.8 + 1.0)/5.25 = **0.533**.

**Example 3: weak start, then recovery** (4 questions per review, wrong answers d = 0.5).

| Day | Correct | W | p | D' | G | H' |
|---|---|---|---|---|---|---|
| 1 | 1/4 | 3.25 | 0.308 | 0.308 | 0.500 | 1.553 |
| 2 | 2/4 | 3.50 | 0.571 | 0.476 | 0.714 | 1.109 |
| 3 | 4/4 | 4.00 | 1.000 | 0.825 | 3.000 | 3.328 |

**Example 4: same-day extension (no growth, shrink allowed).** Day 3 of Example 1 (H = 12.425, D = 0.90). Later the same day, an extension has 2 questions on the LU, 1 correct (wrong d = 0.5 → w = 0.75):
- W = 1.75, p = 0.571, D' = (1.8 + 1.0)/3.75 = **0.747**
- p < 0.8, so G = 0.714 and H' = **8.875** (shrink is allowed on the same day)

If both had been correct: D' = **0.950** and H' stays **12.425** (RET_SAME_DAY_NO_GROWTH).

**Example 5: manual revision of an exited LU (audit Q-20).** The nominal LU of Example 1 exits after Day 21, with H = 99.401 and D = 0.90. Thirty days later the student manually revises it: 4/4 correct.
- No `I_sched` exists, so B = **1.0** and G = 1 + 2 × 1 × 1.0 = **3.0**. H' = **298.2**.
- D' = (2 × 0.90 + 4 × 1.0)/6 = **0.967**. Reasons: RET_MANUAL_REVISION_EVIDENCE, RET_STRENGTHENED.
- With 1/4 correct (wrong answers d = 0.5): p = 0.308, G = 0.5, H' = **49.70**. No spacing factor is needed.
- No schedule is created. The LU stays exited unless the student confirms re-entry (A-07). Re-entry starts a fresh cycle and keeps this retention state unchanged ([D-23](D-23_EVIDENCE_PIPELINE_AND_CYCLES.md) §3).

## 11. Failure modes

| Failure mode | Effect | Mitigation |
|---|---|---|
| Guessing on multiple choice | Inflates p on small samples | K-smoothing; D-04 sufficiency factor; diversity in question types. Future: chance correction once calibration data exists. |
| Wrong LU mapping (AI mapping error) | Evidence lands on the wrong LU | Mappings are validated proposals (AI_BOUNDARIES). Replay after a corrected mapping restores correctness. |
| Mis-calibrated difficulty | Wrong-answer discount mis-set | Discount capped at 0.5. Global calibration (DIF-02). |
| Farming via extensions or retries | Artificial H growth | Same-day rule: no growth. |
| Very long gaps | H overestimated for ancient memories | H_MAX = 365. D is unaffected until new evidence. |
| Population mismatch (R_TARGET too high or low) | Too many or too few reviews | R_TARGET is a single calibratable parameter (§14). |

## 12. Invariants (must always hold; property-test these)

1. `0 ≤ D ≤ 1`, `0 < R(t) ≤ 1`, `H_MIN ≤ H ≤ H_MAX`. R's lower bound holds in floating point through the Step 5 numerical floor (audit Q-22).
2. D and H change **only** on evidence events. Logging, confidence, time passing and AI output never change them.
3. `min(D_prev, p) ≤ D' ≤ max(D_prev, p)` (or D' = p on first evidence). An all-correct event never lowers D, and an all-incorrect event never raises it.
4. `p ≥ R_TARGET ⇒ H' ≥ H`, and `p < R_TARGET ⇒ H' ≤ H`.
5. The same local day as `t_last` ⇒ `H' ≤ H`.
6. R(t) is non-increasing in t between evidence events.
7. Exited LUs never change except via `manual_revision` evidence.
8. Replaying the same evidence with the same parameter set gives bit-identical state.

## 13. Parameters

| Parameter | Value | Rationale |
|---|---|---|
| `R_TARGET` | 0.80 | Recall probability at which a review is due. It sits at the lower end of the 0.80–0.90 band common in spaced-repetition practice. The lower end was chosen because MARS already guarantees coverage through the Day-21 minimum and the L4 exit, and because the 20-minute budget favors fewer reviews. It also serves as the "hold" point for H. |
| `H0` | 1/log2(1/R_TARGET) ≈ 3.106 d | Derived so that the first review lands at Day 1. |
| `G_MAX` | 3 | Chosen so that typical good recall (p = 0.9) **doubles** H, matching the ladder's 1→2→4-day gap doubling. Perfect recall triples it. |
| `G_MIN` | 0.5 | One bad event at most halves memory strength. It does not erase history. |
| `B_MIN`, `B_MAX` | 0.5, 1.5 | Spacing effect bounded to ±50%, so one very early or very late review cannot dominate. |
| `K_PRIOR` | 2 | History counts as two responses, so a typical 2–4-response slice dominates (evidence over history), while a single response cannot flip D completely. |
| `WRONG_HARD_DISCOUNT` (κ) | 0.5 | At maximum difficulty a wrong answer is half the forgetting evidence of an easy one. Capped so hard questions still count. |
| `H_MIN`, `H_MAX` | 1 d, 365 d | Daily cadence floor. One-year ceiling well beyond any exam horizon. |

## 14. Calibration (future)

Once enough evidence exists, fit R_TARGET, G_MAX and κ by comparing predicted `R_pred` with observed `p` (log-loss per parameter version). Changing parameters is a versioned change: states are rebuilt by replay, and displayed readiness changes only through the normal triggers.

## 15. What must NOT be delegated to an LLM

- Any computation of `w`, `p`, `D`, `H`, `G`, `B` or `R(t)`
- Deciding whether a response is correct (objective scoring only, A-03)
- Setting or adjusting difficulty `d` (AI may *propose* a refinement, which is stored separately and never used directly, DIF-01)
- Deciding that an LU is exited or frozen
- Choosing or changing parameter values

An LLM may only render reason codes into friendlier text, without changing any number.
