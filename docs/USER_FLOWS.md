# MARS — User Flows (V1)

> Status: Authoritative for journeys. The flows describe **behavior and sequence**, not screens. Rule IDs refer to [FUNCTIONAL_SPEC](FUNCTIONAL_SPEC.md). Example copy is illustrative; tone rules are in [DESIGN_PRINCIPLES](DESIGN_PRINCIPLES.md).

---

## F1. Onboarding (start an Exam Prep journey)

1. The student signs up (auth [D-18]).
2. **Select exam** from the catalog of exams with ingested official syllabi.
3. **Select attempt date.**
4. MARS briefly explains the model: *learn anywhere → log it → prove it in short quizzes → readiness grows from evidence.*
5. **Baseline offer**: strongly recommended, with a clear "Skip for now".
   - Take it → F2.
   - Skip → dashboard. The next action is "Log what you learned today". Readiness shows as *not yet assessed*, never 0% and never a guess.
6. The journey is `active`.

**Edge:** if the student already has an active journey, they must end or archive it first (MODE-02).

---

## F2. Baseline assessment

1. MARS shows the expected duration and asks for consent if it exceeds 20 min [D-20].
2. Questions span the syllabus, weighted by chapter importance (BASE-01).
3. On submission:
   - retention and mastery estimates are seeded at reduced weight (BASE-02),
   - **no** retention cycles start and no Day-0 anchors are set (BASE-03),
   - the first ReadinessSnapshot is created (BASE-04).
4. Result screen: initial chapter readiness, clearly framed as a *starting estimate that will change as you quiz*, strongest and weakest chapters, and a suggested first thing to learn.
5. Abandoning the baseline has no penalty. It can be resumed or retaken later (BASE-05).

---

## F3. Logging learning

1. The student opens **Log learning** (Exam Prep).
   - If **locked** (debt ≥ 3) → F8.
2. Fill the form: topic(s), perceived difficulty, learning depth, and optionally what was learned, confidence and notes/tags (LOG-01, Q-48).
3. Submit. The AI proposes a structuring (LOG-02):
   - **Clear mapping** → accepted. The LU(s) are created or reinforced.
   - **Ambiguous** → the student picks from a short list of AI-identified topics (LOG-03).
   - **Out of syllabus** → "This looks outside your exam syllabus. Track it in General Daily Learning?" (→ F12). The student can instead pick from AI-identified syllabus topics if one fits.
   - **AI unavailable** → the student's selected topics are used as-is and structuring is retried later. Logging always succeeds.
4. Prerequisite check runs (→ F10).
5. Confirmation shows what MARS recorded (LU names in syllabus terms), that **readiness will update after you prove it in a quiz** (LOG-04), and the offer: *"Take a quick quiz on this now?"* (→ F4) or *"Your first review is tomorrow."*
6. New LUs get a Day-0 anchor, and Day 1 is scheduled (SCH-01). Nothing is required today because of this log: skipping the optional quiz creates no debt (DEBT-01, Q-33).
   - Re-logging learning on an **exited** LU records it but does not restart the cycle. To bring the LU back into automatic review, the student confirms re-entry (F11, EXIT-04).

---

## F4. First quiz (post-log or first Day-1 review)

1. The selection engine builds a quiz, usually L1 conceptual with some L2 where evidence allows.
2. Before starting, the student sees the estimated time and question count.
3. The student answers (optional per-question confidence).
4. Submit → post-quiz summary (F5 step 5).
5. A post-log quiz on Day 0 is optional practice. It is evidence and can qualify, but the **Day-1 review is still scheduled** (CAD-03). Skipping it creates no debt (DEBT-01).

---

## F5. Normal daily loop

1. **Notification:** today's quiz is ready (~N min).
2. **Dashboard:** the next-action card is prominent: "Today's quiz — 11 min — covers Chapter 3 & 5 reviews."
   - Optional: switch to **Topic Focus** (→ F13).
3. The quiz is built by the deterministic pipeline (QZ-02). It fits ≤ 20 min, with most quizzes under 15.
   - If useful assessment exceeds 20 min: "Have more time today?" **Yes** → a primary quiz plus an extension offer. **No** → the highest-value ≤ 20-min quiz (TIME-03).
4. The student takes and submits the quiz.
5. **Post-quiz summary** (POST-01): score and qualifying status, what was retained, retention and mastery changes, updated readiness (with the reason), strengths and weaknesses, next revision dates, the next topic to learn, the mock-test recommendation when relevant, and positive-pressure copy.
6. Optional: "I have more time" → extension (→ F14). If debt > 0: "Clear one more from your backlog?" → debt-clearing quiz (DEBT-06).
7. The student logs new learning whenever they learn (F3).

---

## F6. Missed quizzes

1. The day ends with a due quiz not qualified → a debt item is created (DEBT-01). The due LUs carry forward with delay applied (SCH-03).
2. Day 1–2 missed: a gentle nudge. The next quiz includes the carried-forward items by priority.
3. ~Day 3 missed: a stronger nudge, and a warning when debt reaches 2 ("One more missed quiz pauses new learning logs").
4. Prolonged absence: escalating but non-shaming nudges (SCH-04, NOTIF-01).
5. On return: the dashboard shows the backlog size plainly, with a single clear action, "Start with today's quiz."

---

## F7. Revision debt accumulation

| Debt count | Experience |
|---|---|
| 0 | No debt UI. |
| 1–2 | A small revision-state indicator. Nudges. |
| reaches 3 | **Lock** (→ F8). |

A qualifying attempt clears the item it was issued for: today's required assessment, or the targeted debt item for a debt-clearing quiz (DEBT-03). Below 35% counts as evidence but clears nothing. Progress toward zero is shown.

---

## F8. Revision debt lock

1. Trigger: the debt count reaches 3 (DEBT-04).
2. The student tries to log Exam Prep learning and sees a lock screen:
   *"You've got 3 quizzes waiting. Clear one to keep logging new learning — this protects what you've already learned."*
   Primary action: **Start quiz**.
3. Still available: quizzes, the dashboard, manual revision, GDL logging (DEBT-08).
4. The student completes a debt-clearing quiz, today's primary quiz, or a retry of either:
   - **≥ 35%** → unlocked immediately (DEBT-05). A debt-clearing quiz also drops debt by one. Today's primary quiz unlocks without reducing the count, because it clears today's assessment, not an existing item. MARS keeps encouraging toward zero ("2 left — clear another tomorrow or now").
   - **< 35%** → still locked → F9. An immediate retry is offered.
   - Extension, post-log and manual-revision quizzes never unlock, whatever the score. Their answers still count as evidence (DEBT-05).
5. If the count increases again while ≥ 3, the lock re-engages.

---

## F9. Low-score recovery (< 35%)

1. Post-quiz summary: "Not cleared yet," framed constructively. It shows what was retained and where the gaps are. The attempt still counts as evidence (CMP-03).
2. MARS offers the deterministic intervention(s) (REC-01):
   - **Immediate retry** with different questions (REC-02),
   - targeted review recommendation (optionally with source suggestions),
   - a prerequisite review if weak prerequisites are implicated (→ F10),
   - a sooner reschedule of the affected LUs.
3. On repeated poor performance despite re-logged learning, the intervention escalates (REC-03). For example: *"Two attempts on Congestion Control haven't landed. Let's check Sliding Window first — it underpins this."*
4. The debt item stays open until a qualifying attempt.

---

## F10. Prerequisite detection

1. Triggered at logging (F3) or during quiz planning.
2. For each accepted prerequisite of the target LU:
   - **Strong evidence** → nothing is shown, and it is not tested (PRQ-04).
   - **Weak or missing, `critical`** → strong recommendation plus the reason: *"Congestion control builds on sliding-window flow control. We recommend reviewing it first."* Actions: **Review prerequisite** / **Continue anyway**.
   - **Weak or missing, `non-critical`** → a light warning plus the reason. The student continues.
3. The student is **never blocked** (PRQ-03).
4. An exited prerequisite is not resurfaced. Its frozen state is used (PRQ-05).

---

## F11. Day-21 mastery progression and Level-4 exit

The typical life of one LU:

| Stage | What happens |
|---|---|
| Day 0 | Learning logged. Anchor set. Optional post-log quiz (L1). |
| Day 1 | Review, mostly L1–L2. |
| Day 3 | Review. Progress to L2 or L3 if evidence supports it (MAS-02). |
| Day 7 | Review. L3 (PYQ) where the level is earned. |
| Days 7–21 | The adaptive interval (70%) may pull reviews earlier. In calibration mode (V1) it cannot push a review past the Day-21 checkpoint (SCH-07). Strong LUs lose priority (STR-01). |
| ≥ Day 21 | L4 assessment when mastery supports it. |
| Exit | The first time **all** EXIT-01 conditions hold. |

**Exit moment:**
1. After a submitted attempt, the deterministic engine evaluates EXIT-01: Day 21 reached, and L4 clearance with evidence on or after Day 21.
2. The post-quiz summary celebrates: *"Retention locked in for TCP Handshake: you've proven it at exam level. MARS won't quiz you on it again."* (Amended 2026-12-08, product owner: the earlier ending "unless you choose to revise" is dropped because re-entry and manual revision are out of scope for the first release, [D-27](DECISION_RECORDS/D-27_FIRST_RELEASE_SCOPE.md) §3.)
3. The LU is exited. No automatic resurfacing of any kind (EXIT-02). The dashboard celebrates nothing further and leaves the LU out of its list of units under review; when every logged LU has exited it says *"Everything you've logged is locked in. Log new learning to start its reviews."* and the next action stays "log learning".
4. Manual revision stays available. If manual revision shows a material weakness of the LU, MARS may recommend re-entering the cycle (EXIT-03). The recommendation policy is deferred (D-24). The recommendation is only guidance: the student can confirm re-entry with or without it. Re-entry starts a fresh cycle from the confirmation day (EXIT-04). Re-logging learning on the LU does not.

**Non-exits:** one correct L4 answer (MAS-04), L4 cleared before Day 21 (needs L4 evidence on or after Day 21), or a topic removed from the syllabus (it becomes inactive instead).

---

## F12. General Daily Learning

1. Entry points: the out-of-syllabus proposal at logging (F3), or logging directly into GDL.
2. The student approves the move to GDL (MODE-04).
3. Default (Focus Level Off): the learning is recorded, and quizzes are optional when suitable questions exist. No schedule pressure, no debt, no readiness.
4. The student may set a **GDL Focus Level**: Light / Focused / Intensive. MARS then schedules GDL reviews with the matching strictness (GDL-03, presets [D-07]).
5. GDL never affects Exam Prep debt, the lock or readiness (DEBT-09, RDY-09).

---

## F13. Topic Focus (Exam Prep)

1. From the dashboard or the next-action card: **Focus on a topic instead** → pick a chapter or topic.
2. MARS builds a primary quiz weighted toward the focus topic, still through the deterministic pipeline (FOC-02). It may include critically overdue items within the time budget.
3. A qualifying Topic Focus quiz counts as today's primary quiz (FOC-03).
4. Due items not covered stay due and appear in later quizzes. The post-quiz summary says so: *"3 scheduled reviews moved to tomorrow."*

---

## F14. Extended quizzes

1. Entry: the engine offers "Have more time today?" (TIME-03), or the student taps **I have more time** (TIME-04).
2. MARS builds an adaptive extension quiz. It repeats a topic from today's primary only when targeting a different concept, difficulty or question type (EXT-03).
3. **Submitted** → counts as evidence, and readiness may update (EXT-02).
4. **Abandoned**:
   - no penalty in any case. Answered questions count fully as evidence and unanswered ones produce none (EXT-04),
   - if the primary quiz was not completed, normal debt rules still apply to it (EXT-05).

---

## F15. Official syllabus update

1. A new official syllabus is ingested, validated and activated (SYL-01).
2. The student is notified: *"The official syllabus for <Exam> changed: 2 topics added, 1 removed."*
3. Readiness is recomputed structurally (RDY-06, `syllabus_change`) and the reason is shown.
4. LUs mapped only to removed topics become inactive. MARS may propose moving them to GDL (SYL-03). History is kept.
