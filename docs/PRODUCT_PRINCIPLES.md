# MARS — Product Principles

> Status: Authoritative. These principles decide trade-offs when the spec is silent. If a proposed feature violates a principle, the feature changes, not the principle. Changing a principle requires an explicit product decision recorded in [FOUNDATION_AUDIT](FOUNDATION_AUDIT.md) or an ADR.

## The twelve principles

1. **Evidence over self-report.**
   Demonstrated quiz performance is the primary signal of knowledge. Self-reported time, difficulty, depth and confidence are *inputs* or *predictions* and never outweigh evidence.

2. **Retention over activity.**
   MARS measures what is still known, not how much was consumed. Logging learning never increases displayed readiness.

3. **Quality over quantity.**
   A short, difficult, well-chosen quiz beats a long shallow one. When good questions are scarce, MARS shows a smaller high-quality quiz and does not pad it with weaker questions.

4. **Adaptive over rigid.**
   Scheduling, quiz composition, question count and interventions respond to evidence. Fixed rules exist only where they protect integrity: the Day-21 minimum, the 35% threshold, the debt lock and the 20-minute ceiling.

5. **Explainable over magical.**
   Every major number has visible components and a plain-language reason. "Why is this 74%?" always has an answer.

6. **Positive pressure over punishment.**
   MARS creates urgency and celebrates progress. It never shames. Restrictions (the debt lock) are framed as protecting the student's own progress.

7. **Student control without corrupting the model.**
   Students choose what to focus on, when to take extended quizzes and when to revise manually. They cannot edit retention, mastery, readiness or the canonical knowledge structure directly.

8. **Official exam information over invented information.**
   The exam authority is the source of truth for syllabus, structure and weightage. MARS never invents syllabus content and never fabricates a PYQ.

9. **Deterministic systems for deterministic decisions.**
   Scores, schedules, thresholds, states and exit conditions are computed by versioned, reproducible logic.

10. **AI for semantic reasoning where it adds real value.**
    AI maps, structures, interprets and proposes. Every AI output is a proposal that deterministic logic validates.

11. **Don't waste the student's time.**
    MARS does not re-test demonstrated knowledge just because a rule could. Strong topics lose priority, and exited topics stop resurfacing automatically.

12. **Every major metric has understandable evidence behind it.**
    Readiness, retention and mastery trace back to specific attempts and responses.

## Resolving conflicts between principles

When principles pull in different directions, apply this order:

1. Integrity of evidence and official truth (P1, P8, P9)
2. Student time and wellbeing (P6, P11)
3. Adaptivity and control (P4, P7)
4. Presentation (P5, P12). These never justify changing an underlying computation.

**Conservative default:** when unsure, do not overstate the student's knowledge, do not block the student unnecessarily, and do not invent behavior.
