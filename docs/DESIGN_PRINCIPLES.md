# MARS — Design Principles

> Status: Authoritative for product experience and information hierarchy. Not an implementation guide and not a visual style guide. Derived from [PRODUCT_PRINCIPLES](PRODUCT_PRINCIPLES.md).

---

## 1. The next action is the product

Every screen answers **"What should I do now?"** before it answers "How am I doing?"

- There is exactly one **primary action** per screen state (take today's quiz, clear one quiz, log learning, review a prerequisite).
- Secondary actions (Topic Focus, "I have more time", manual revision) are available but visually subordinate.
- If there is nothing useful to do, say so ("You're done for today — next quiz tomorrow"). Do not invent busywork.

## 2. Information hierarchy

Readiness is always read top-down:

```
Exam Readiness            ← one number, one sentence of meaning
  └ Chapter Readiness     ← primary academic unit; weighted, with components
      └ Evidence          ← attempts, PYQ results, levels, dates
          └ Knowledge Connections ← prerequisites, next-to-learn
```

- **Chapters, not atoms.** Students see official chapters and syllabus topics. LU-level detail appears only as drill-down evidence.
- **Components are visible.** A chapter score always shows its parts (Coverage, Retention, Mastery, PYQ Performance…) and its **main weakness** in syllabus language.
- **Importance is felt.** Higher-weight chapters are visually more prominent in ordering and emphasis. Readiness is never presented as a simple average.
- **No uncertainty indicators in V1.** Show the best deterministic estimate. Uncertainty stays internal.

## 3. Every number earns its place

- Each displayed metric answers "why?" in one tap: the evidence and a plain sentence.
- Do not show metrics that do not change what the student does next.
- Avoid a metric wall. Group metrics around decisions (what to revise, what to learn, when to mock).
- Never display a number that implies more than it means. **35% is "cleared", never "mastered."**

## 4. Honesty about evidence

- **Logging is acknowledged, not rewarded with readiness.** After logging, say what MARS recorded and that readiness moves after the quiz.
- **Not yet assessed ≠ 0%.** Distinguish "no evidence yet" from "weak."
- **PYQs are labeled.** Official PYQs are always visibly distinct from practice questions.
- **Confidence mismatches are explained kindly**, as information, not as a verdict on the student.
- **Readiness moves only with evidence.** Displayed readiness never drops just because time passed. Fading memory shows up as *due reviews* in the next action ("3 Chapter 4 topics are due — keep them fresh"), and a chapter shows when it was last assessed.

## 5. Positive pressure, never punishment

- Celebrate demonstrated retention first, then point forward: *"Congrats — you've retained 82% with this quiz today. Come back tomorrow to improve."*
- Urgency comes from **progress within reach** ("2 quizzes to clear your backlog"), not guilt.
- The debt lock is framed as **protecting progress**, with a single clear way out.
- A low score is "not cleared yet", with a constructive next step. It is never "failed."
- No streak-shaming, no red walls, no guilt-trip copy, and no loss-framed notifications.

## 6. Respect the student's time

- Show **estimated time** before every quiz. Most quizzes are under 15 minutes, and 20 is the ceiling unless the student chooses more.
- Extensions are opt-in, and abandoning an extension is free once the primary is done.
- Never re-test what has been demonstrated. When a topic exits, say so as a celebration and then stay quiet about it.
- Keep the logging form fast. Only the fields that matter are required, and time spent is never required.

## 7. Control without corruption

- Students choose **what to focus on**, **when to go longer**, and **what to revise manually**.
- Students choose among **bounded options** (AI-identified topics). They do not build the knowledge graph.
- Students cannot edit scores, dates, levels or readiness. Surface no controls that suggest they could.

## 8. Guidance, not gates

- Prerequisite advice explains *why* and always offers "Continue anyway."
- The only hard gate is the revision-debt lock, and even then quizzes, the dashboard, manual revision and GDL stay open.

## 9. Two modes, clearly separated

- Exam Prep is the default and the focus. GDL is visually and conceptually secondary.
- "Topic Focus" (Exam Prep) and "GDL Focus Level" are named and placed so they cannot be confused.

## 10. Consistency of language

Use the same words everywhere, taken from the Functional Spec terminology: *readiness, retention, mastery level, cleared, revision, backlog (debt), exited / locked in, PYQ*. Student-facing copy may say "backlog" for revision debt, and it must be consistent.

## 11. Visual direction: dark warm Mars

The visual identity is Mars-inspired (product owner, 2026-12-03, audit Q-35). It was first designed as warm daylight Mars (2026-12-11, audit Q-52) and is now **dark-first** (product owner, 2026-12-12, audit Q-55), matching the dashboard's hero and "Exam Readiness" section (Q-54):

- **Dark-first, one theme.** Every page uses the same dark, warm surface: near-black background, translucent warm-brown cards with a faint ember border. There is no light theme.
- **Near-monochrome.** Warm light text on dark surfaces carries the interface. Hierarchy comes from type, weight and spacing, not from colour.
- **The ember accent (#C1440E, with #FF8A4C for accent text and an ember gradient for bars) is the single identity accent.** It marks the primary action, the brand, progress fills and the selected control. Status colours are reserved for status and never use the accent: a muted green for demonstrated correctness, amber only for "due", and a cool blue for "locked in".
- **Readable for study.** Every sentence is at least 16px (small mono tags, table headers, badges and counts excepted); quiz questions are 18px at line-height 1.6. A selected option is shown with a border and a check, not colour alone.
- **Every text and background pair meets WCAG AA** (at least 4.5:1; large text, focus rings and graphics at least 3:1).

The principles above still apply, in particular §5: **red and orange are identity colours, never failure signals**, and there are **no red walls**. An incorrect answer, an error or a "not cleared yet" is shown in ink, with an icon and a word where it helps, never in red.

The tokens are defined once, by role, in the web app's stylesheet (`apps/web/src/styles.css`). Pages use the tokens, never raw colour values; decorative layers (the hero's pills and glows, the planet illustration) keep their own.
