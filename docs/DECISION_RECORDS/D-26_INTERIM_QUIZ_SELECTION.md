# D-26 — Interim Deterministic Quiz Selection

> Status: **Decided** (2026-10-13, approved by the product owner) as the interim selection policy for the first release. It implements a subset of QZ-01…04 and is replaced when the full selection model is designed. Selection policy version: `qs-2` (was `qs-1` until 2026-12-09).
> **Amended 2026-12-03** (audit Q-34, approved by the product owner): a primary quiz belongs to the day it was built (§2). Selection itself is unchanged.
> **Amended 2026-12-09** (audit Q-49, Q-50, approved by the product owner): question durations are set by level (§3 step 4); a quiz holds at most 16 questions (§3 step 3). Policy `qs-1` → `qs-2`.

## 1. Context

QZ-02 names the stages of quiz selection but no decision record fixes their weights, ordering or stopping rule, and the per-question time model is deferred (D-15). A first release needs a deterministic, explainable quiz.

## 2. Which quizzes exist

| Quiz | When it can be built | Eligible LUs | Issued for (A-15) |
|---|---|---|---|
| Primary (Recommended) | Today has a required assessment (DEBT-01) that is not resolved, and today's primary quiz has not been **submitted**. A primary quiz is today's when it was **built** today: an earlier day's quiz submitted today does not count (Q-34) | The LUs of today's required assessment that are still active, plus any other active Exam Prep LU with next due ≤ today | Today's required assessment |
| Debt-clearing | The student has ≥ 1 debt item | Active LUs among the **oldest** item's due LUs (DEBT-03 default, DEBT-06) | That debt item |

Today's required LUs stay eligible even when a debt-clearing quiz already reviewed them earlier the same day (which moves their due date), so the required assessment can always be completed. Exited and inactive LUs are never eligible (QZ-02, EXIT-02). At most one unsubmitted quiz of each kind exists per day; asking again returns it. Retries, post-log, extension, Topic Focus, baseline, manual-revision and GDL quizzes are not offered in the first release ([D-27](D-27_FIRST_RELEASE_SCOPE.md)).

## 3. Selection procedure

1. **Order the eligible LUs** by next due date (earliest, i.e. most overdue, first), then by LU id.
2. **Rank each LU's candidate questions.** Candidates are active questions mapped to the LU whose source is not AI-generated (QS-05). The target level is `t = min(current mastery level + 1, 4)` (MAS-02: the next level). Candidates above `t` are excluded. Rank by: level closest to `t` first (so the highest available level ≤ `t`), then questions the student has never answered before questions already answered (A-13), then question id.
3. **Fill in rounds.** In each round, every LU in order offers its next-ranked question not already selected. A question is added only if the quiz's estimated duration stays within `TARGET_DURATION_MIN` (15 minutes, TIME-01); otherwise that LU stops offering. Selection stops as soon as the quiz holds **16 questions** (`MAX_QUIZ_QUESTIONS`, audit Q-50), even mid-round; whichever of the two limits is reached first ends it. Because rounds keep their order, every LU gets its first question before any LU gets a second. Rounds repeat until a round adds nothing or the cap is reached. The result never exceeds `MAX_PRIMARY_DURATION_MIN` (20 minutes, TIME-02).
4. **Duration** is the sum of the questions' stored `estimated duration` metadata (DOMAIN_MODEL Question). This stands in for the D-15 model. In a syllabus version that declares it (audit Q-49), a question's duration is set by its level at ingestion: **L1 20 s, L2 40 s, L3 120 s, L4 180 s**. These are planning estimates for the budget, not time limits; no per-question timer is shown.
5. **Scarcity** (QS-04): if fewer questions exist, the quiz is smaller. If no question exists for any eligible LU, no quiz is built and the student is told the content is missing. Nothing is padded or generated.
6. **Reasons** (QZ-04): every selected question records why: the LU it reviews, that LU's due date and the target level, or the debt item it clears.

The procedure uses no randomness, so the same state and bank always give the same quiz.

## 4. Consequences

- Deferred parts of QZ-02 are not applied: exam importance, difficulty fit, diversity beyond "unseen first", confidence mismatch (CONF-03), extension offers (TIME-03) and D-15.
- A question mapped to several LUs counts once.
