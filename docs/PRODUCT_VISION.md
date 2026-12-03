# MARS — Product Vision

> Status: Authoritative (V1 foundation). Owner: Product. Related: [PRODUCT_PRINCIPLES](PRODUCT_PRINCIPLES.md), [FUNCTIONAL_SPEC](FUNCTIONAL_SPEC.md).

## 1. One sentence

MARS helps students **retain** what they learn and turns demonstrated knowledge into an honest measure of **exam readiness**.

## 2. The problem

Students spend a lot of time learning (lectures, books, videos, courses) and have very little reliable evidence of what they still know. Watching, reading and highlighting feel like progress but decay silently. Most study tools measure **activity** (hours, streaks, cards seen), and activity is a poor proxy for knowledge that will be available on exam day.

## 3. The core belief

**Learning activity is not evidence of knowledge.**

Only demonstrated performance under assessment is evidence. MARS is built around that distinction.

## 4. What MARS does

MARS:

1. **Records** what the student learned, wherever they learned it.
2. **Structures** that learning into a canonical knowledge model mapped to the official syllabus.
3. **Assesses** it with short, adaptive, high-quality quizzes built primarily from official previous-year questions (PYQs).
4. **Estimates** retention and mastery deterministically from that evidence.
5. **Schedules** the next assessment at the point where it is most useful.
6. **Translates** the evidence into chapter-level and overall exam readiness, with the evidence visible.

## 5. What MARS is not

MARS is **not**:

- a learning-content platform (students learn elsewhere; MARS may point to sources)
- a generic AI tutor or chatbot
- a generic flashcard application
- a generic quiz generator ("ask an LLM for 10 questions")
- a Pomodoro or study timer

Any feature that pulls MARS toward one of these categories needs an explicit product decision.

## 6. V1 scope

| In V1 | Out of V1 |
|---|---|
| **Exam Prep**: one active exam journey, strictly syllabus-bound | Multiple concurrent exam journeys |
| **General Daily Learning** (GDL): out-of-syllabus learning, optional Focus Mode (Light / Focused / Intensive) | Rich GDL features, GDL readiness scores |
| Structured learning log | Hosting learning content |
| Adaptive daily quiz (≤ 20 min default ceiling) with opt-in extension | Full mock-test engine (MARS only recommends *when* to take mocks) |
| Deterministic retention, mastery, scheduling, revision debt, readiness | LLM-decided scores or schedules |
| Knowledge graph with basic prerequisite relationships | Rich multi-relation knowledge graphs |
| Optional baseline assessment | Detailed syllabus versioning |

## 7. The core loop

```
Learn elsewhere → Log learning → MARS maps & structures it → MARS assesses it
→ Evidence updates retention & mastery → MARS schedules the next assessment
→ Student returns → Exam readiness evolves
```

Logging learning never raises displayed readiness. Only assessment evidence does.

## 8. What success looks like

- The student always knows the **next useful action**.
- Readiness numbers are **trustworthy**. A student who is 70% ready according to MARS behaves like a 70%-ready candidate.
- Study time is not spent re-testing knowledge the student has **already demonstrated**.
- The emotional experience is **positive pressure**: healthy urgency, no shame.

## 9. Who it is for

A student preparing for a specific competitive or qualifying exam that has an official syllabus and an official exam authority, and who is learning from external sources. V1 serves one student at a time. There are no teacher, parent or institutional roles in V1.

## 10. Name

**MARS — Multi-Agent Reliability-Aware Spaced Repetition with Hybrid Performance-Temporal Scheduling for Long-Term Retention in Competitive Technical Examinations** (approved by the product owner, 2026-12-03, audit Q-35).

The name describes the product's direction. It does not authorize a multi-agent architecture: the deterministic core remains the foundation, AI only proposes ([AI_BOUNDARIES](AI_BOUNDARIES.md)), and LLM-driven agents that take actions remain a non-goal ([TECHNICAL_ARCHITECTURE](TECHNICAL_ARCHITECTURE.md) §9). The approved visual direction is in [DESIGN_PRINCIPLES](DESIGN_PRINCIPLES.md) §11.
