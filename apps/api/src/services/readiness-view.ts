/**
 * What a student may see of a stored ReadinessSnapshot (RDY-03, DESIGN §2, Q-36). Pure: reads the snapshot
 * the core produced and adds no formula. The core's values are copied; only their presentation is decided here.
 */
import type { ChapterComponentsView } from '@mars/contracts';
import type { ChapterReadiness, ReadinessReason, ReadinessReasonCode } from '@mars/core';

/** Internal codes (D-04 §9): weight redistribution for content gaps. Never sent to a client. */
const INTERNAL_REASONS: ReadonlySet<ReadinessReasonCode> = new Set(['RDY_PYQ_UNAVAILABLE', 'RDY_EXAM_LEVEL_UNAVAILABLE']);

/** The reason codes a student may see, in the core's order. */
export function visibleReasonCodes(reasons: readonly ReadinessReason[]): string[] {
  return reasons.filter((r) => !INTERNAL_REASONS.has(r.code)).map((r) => r.code);
}

/** The topics in which this student has answered at least one official PYQ / one L3-L4 question (Q-46). Stored facts only. */
export interface AnsweredTopics {
  readonly pyq: ReadonlySet<string>;
  readonly examLevel: ReadonlySet<string>;
}

/** The stored facts Q-46 needs from one response: its question's kind and topics, and whether it was answered. */
export interface AnsweredFact {
  readonly answered: boolean;
  readonly source: 'official_pyq' | 'trusted' | 'practice';
  readonly level: number;
  readonly topicIds: readonly string[];
}

/** Which topics the student has answered PYQs / exam-level (L3-L4) questions in, from stored responses (Q-46). */
export function answeredTopics(facts: readonly AnsweredFact[]): AnsweredTopics {
  const pyq = new Set<string>();
  const examLevel = new Set<string>();
  for (const f of facts) {
    if (!f.answered) continue;
    if (f.source === 'official_pyq') f.topicIds.forEach((t) => pyq.add(t));
    if (f.level >= 3) f.topicIds.forEach((t) => examLevel.add(t));
  }
  return { pyq, examLevel };
}

/**
 * A chapter's components, or null when it is not assessed (RDY-03, D-04 §3.5). P (or X) is null when every
 * covered topic gives it weight 0 in the snapshot: the bank has no such content, so its 0 means nothing (Q-36).
 * It is 'not_answered' when the bank has such questions but the student has answered none in the chapter's
 * covered topics: the core scores that as 0 (D-04 §3.2), which must not read as "answered and wrong" (Q-46).
 * Display only: the snapshot's values are copied, never recomputed.
 */
export function chapterComponentsView(chapter: ChapterReadiness, answered: AnsweredTopics): ChapterComponentsView | null {
  const c = chapter.components;
  if (c === null) return null;
  const covered = chapter.topics.filter((t) => t.covered);
  const component = (key: 'pyq' | 'examLevel'): number | null | 'not_answered' => {
    if (covered.every((t) => t.componentWeights[key] === 0)) return null; // Q-36
    if (!covered.some((t) => answered[key].has(t.topicId))) return 'not_answered'; // Q-46
    return c[key];
  };
  return {
    retention: c.retention,
    mastery: c.mastery,
    accuracy: c.accuracy,
    pyq: component('pyq'),
    examLevel: component('examLevel'),
  };
}
