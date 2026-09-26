# MARS — AI Boundaries

> Status: Authoritative. This document is the contract between AI (LLM or other ML) components and the rest of MARS. When in doubt: **AI may suggest; deterministic logic decides.**

---

## 1. Core rule

AI performs **semantic** work: understanding language and relating knowledge. It is never the hidden source of truth for any number, date, state, threshold or official fact.

Every AI output is a **proposal**. A proposal has no effect until deterministic validation accepts it, and every accepted proposal is traceable.

---

## 2. What AI MAY do

| Task | Output (always a proposal) | Validated by |
|---|---|---|
| Map a learning log to syllabus topics | Ranked candidate SyllabusTopics, each with a rationale | Topics must exist in the **active** syllabus. Low-confidence or ambiguous results go to a bounded student choice (LOG-03). |
| Identify and structure Learning Units | Reinforce existing LU / create LU / merge / split proposals | LU invariants (DOMAIN_MODEL). Lineage preserved. Exam Prep LUs must map to active topics. |
| Detect out-of-syllabus learning | "Not in active syllabus" classification plus a GDL proposal | The student approves the move to GDL (MODE-04). |
| Infer prerequisites | `prerequisite_of` edges with a proposed criticality and rationale | Graph stays acyclic. Both LUs exist. Accepted edges are versioned. |
| Interpret official syllabus documents | Structured chapter/topic draft | Checked against the source document. Nothing enters the syllabus that is not in the official text. Activation is a controlled, reviewable step. |
| Refine question difficulty / tag questions to topics | Difficulty refinement, topic tags | Stored **separately** from source difficulty (DIF-01). Never alters the PYQ label. |
| Phrase explanations | Plain-language text for mismatches, prerequisites, recommendations, post-quiz messages | The text must describe values already computed deterministically. It may not introduce new numbers or claims. |
| Suggest learning sources | Candidate external sources for a topic | Presented as suggestions. MARS is not a content provider. [D-14] |

---

## 3. What AI must NEVER decide

AI must never decide, compute, set or override:

- retention score or RetentionState
- mastery level, level progression or L4 clearance
- revision dates, intervals or the ladder
- revision debt, lock or unlock
- quiz completion, score or qualifying status
- exam readiness, chapter readiness, readiness components or chapter importance
- official syllabus content (only parse it, as a validated proposal)
- whether a question is an official PYQ
- global question difficulty (calibration is deterministic and aggregate)
- scheduling constraints, minimum thresholds (35%, Day 21, 20 min, lock at 3) or exit conditions
- which low-score intervention to apply (REC-04)
- the final composition of a quiz (the selection engine is deterministic, and AI-derived *inputs* such as topic tags are allowed once validated)

AI must also never:

- **generate a PYQ** or anything presented as a PYQ,
- generate questions for Exam Prep quizzes in V1 (QS-05),
- present an explanation that contradicts the deterministic value it explains,
- let the student's free text (notes, "what I learned") act as instructions to the system (see §5).

---

## 4. Proposal lifecycle

```
input ──► AI call ──► AIProposal(status=proposed, provenance)
                          │
                          ▼
               deterministic validation
             ┌────────────┼──────────────┐
          accepted    needs_choice     rejected
             │            │               │
     domain change   student picks     retry (bounded) or
    (with proposal   from bounded      fallback to student
     reference)      options           choice / manual queue
```

Requirements:

1. **Validation.** Structure is schema-checked. References must point at existing active entities. Domain invariants are checked. Anything that fails is rejected.
2. **Provenance.** Every proposal stores the model identifier, prompt/template version, an input reference or hash, the output, a timestamp and the validation outcome.
3. **Rejectable.** A rejected proposal changes nothing. Rejection reasons are recorded.
4. **Retriable.** Retries are bounded and idempotent. A failed AI call degrades gracefully: the student chooses topics manually from the official syllabus. **Logging never depends on AI availability.**
5. **Versioned.** Accepted structural changes (LU structure, relationships) are versioned so they can be audited and reverted.
6. **Replaceable.** No AI output is required to recompute derived state. Recomputation uses only the accepted domain data, facts and parameters.

---

## 5. Input safety

- Student free text is **data**, not instructions. Prompts must keep the two separate.
- AI output is parsed into a strict schema. Free-form output never reaches domain logic.
- Official documents given to AI are treated as sources to extract from, never as authority to add from.

---

## 6. Quick test for new features

Before adding AI to a feature, ask:

1. Is this a **semantic** judgment (language, meaning, relatedness)? If not, it must be deterministic.
2. If AI were wrong here, could it silently change a score, date, state or official fact? If yes, redesign so AI only proposes.
3. Is there a validated, provenance-tracked path from the AI output to any domain change? If not, add one.
4. Does the feature still work, in degraded form, when AI is unavailable? It must.
