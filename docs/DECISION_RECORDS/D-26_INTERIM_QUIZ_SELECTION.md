# D-26 — Interim Deterministic Quiz Selection

> Status: **Decided** (2026-10-13, approved by the product owner) as the interim selection policy for the first release. It implements a subset of QZ-01…04 and is replaced when the full selection model is designed. Selection policy version: `qs-3` (was `qs-2` until 2026-12-11, `qs-1` until 2026-12-09).
> **Amended 2026-12-03** (audit Q-34, approved by the product owner): a primary quiz belongs to the day it was built (§2). Selection itself is unchanged.
> **Amended 2026-12-09** (audit Q-49, Q-50, approved by the product owner): question durations are set by level (§3 step 4); a quiz holds at most 16 questions (§3 step 3). Policy `qs-1` → `qs-2`.
> **Amended 2026-12-11** (audit Q-51, approved by the product owner): "enough to advance, or carry forward". Units that can advance come first, and within each group exit-eligible reviews come first (§3 step 1). Each due unit gets a whole block of N_MIN questions at its target level, or none today and stays due. A unit that cannot advance today gets a one-question block. This replaces the coverage-first round-robin as the first pass (§3 step 3). Policy `qs-2` → `qs-3`.

## 1. Context

QZ-02 names the stages of quiz selection but no decision record fixes their weights, ordering or stopping rule, and the per-question time model is deferred (D-15). A first release needs a deterministic, explainable quiz.

## 2. Which quizzes exist

| Quiz | When it can be built | Eligible LUs | Issued for (A-15) |
|---|---|---|---|
| Primary (Recommended) | Today has a required assessment (DEBT-01) that is not resolved, and today's primary quiz has not been **submitted**. A primary quiz is today's when it was **built** today: an earlier day's quiz submitted today does not count (Q-34) | The LUs of today's required assessment that are still active, plus any other active Exam Prep LU with next due ≤ today | Today's required assessment |
| Debt-clearing | The student has ≥ 1 debt item | Active LUs among the **oldest** item's due LUs (DEBT-03 default, DEBT-06) | That debt item |

Today's required LUs stay eligible even when a debt-clearing quiz already reviewed them earlier the same day (which moves their due date), so the required assessment can always be completed. Exited and inactive LUs are never eligible (QZ-02, EXIT-02). At most one unsubmitted quiz of each kind exists per day; asking again returns it. Retries, post-log, extension, Topic Focus, baseline, manual-revision and GDL quizzes are not offered in the first release ([D-27](D-27_FIRST_RELEASE_SCOPE.md)).

## 3. Selection procedure

1. **Order the eligible LUs** (Q-51) in two groups. First come the LUs that **can advance today**: those with at least `N_MIN[t]` unseen questions at their target level `t` (step 2). The rest follow. Within each group, LUs at an **exit-eligible review** come first, meaning target level L4 (mastery L3 or L4) on or after Day 21 of the LU's cycle (`anchor + minCycleDays`, EXIT-01 E2). Then by next due date (earliest, i.e. most overdue, first), then by LU id.
2. **Rank each LU's candidate questions.** Candidates are active questions mapped to the LU whose source is not AI-generated (QS-05). The target level is `t = min(current mastery level + 1, 4)` (MAS-02: the next level). Candidates above `t` are excluded. Rank by: level closest to `t` first (so the highest available level ≤ `t`), then questions the student has never answered before questions already answered (A-13), then question id.
3. **Enough to advance, or carry forward** (Q-51). Two limits apply throughout: the quiz's estimated duration stays within `TARGET_DURATION_MIN` (15 minutes, TIME-01), and the quiz holds at most **16 questions** (`MAX_QUIZ_QUESTIONS`, audit Q-50). The result never exceeds `MAX_PRIMARY_DURATION_MIN` (20 minutes, TIME-02).
   - **Blocks.** Each LU's block is its first *k* ranked candidates not already selected, where *k* = `N_MIN[t]` (D-03 A1: 2 for L1/L2, 3 for L3/L4) when at least that many target-level questions are unseen. With fewer, or none, the LU cannot advance today (repeat answers do not count, A-13), so *k* = 1: it is still reviewed, after every LU that can advance. In LU order, a block is added whole if it fits both limits. Otherwise it is skipped: that LU gets **no** questions today and stays due (DEBT-02). A later, smaller block may still fit.
   - **Fill.** Remaining time and slots go round-robin to the LUs already included, in the same order. Each round, every included LU offers its next-ranked question not already selected; a question that does not fit ends that LU's turn. Rounds repeat until a round adds nothing or the cap is reached.
4. **Duration** is the sum of the questions' stored `estimated duration` metadata (DOMAIN_MODEL Question). This stands in for the D-15 model. In a syllabus version that declares it (audit Q-49), a question's duration is set by its level at ingestion: **L1 20 s, L2 40 s, L3 120 s, L4 180 s**. These are planning estimates for the budget, not time limits; no per-question timer is shown.
5. **Scarcity** (QS-04): if fewer questions exist, the quiz is smaller. If no question exists for any eligible LU, no quiz is built and the student is told the content is missing. Nothing is padded or generated.
6. **Reasons** (QZ-04): every selected question records why: the LU it reviews, that LU's due date and the target level, or the debt item it clears.

The procedure uses no randomness, so the same state and bank always give the same quiz.

## 4. Consequences

- Deferred parts of QZ-02 are not applied: exam importance, difficulty fit, diversity beyond "unseen first", confidence mismatch (CONF-03), extension offers (TIME-03) and D-15.
- A question mapped to several LUs counts once.
- An LU skipped by step 3 is not assessed, so its due date does not move. The next day it is overdue, so it is part of that day's required assessment (DEBT-01) and is picked earlier by the most-overdue order (Q-51, DEBT-02). Once today's review is resolved, the dashboard therefore shows tomorrow as the next review and says how many units are first in line then, never "up to date" (audit Q-51).
- A block counts questions, while D-03 A1 counts **weighted** evidence. An official PYQ mapped to one LU weighs 1.0, so a block of N_MIN is enough on GATE CSE 2027.1's L3/L4 content. An exam-equivalent question (0.8) or one mapped to several LUs weighs less, so a block of N_MIN such questions can fall short of A1 (Q-51, recorded, not changed).
