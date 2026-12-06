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

/**
 * A chapter's components, or null when it is not assessed (RDY-03, D-04 §3.5). P (or X) is null when every
 * covered topic gives it weight 0 in the snapshot: the bank has no such content, so its 0 means nothing (Q-36).
 */
export function chapterComponentsView(chapter: ChapterReadiness): ChapterComponentsView | null {
  const c = chapter.components;
  if (c === null) return null;
  const covered = chapter.topics.filter((t) => t.covered);
  const unavailable = (key: 'pyq' | 'examLevel'): boolean => covered.every((t) => t.componentWeights[key] === 0);
  return {
    retention: c.retention,
    mastery: c.mastery,
    accuracy: c.accuracy,
    pyq: unavailable('pyq') ? null : c.pyq,
    examLevel: unavailable('examLevel') ? null : c.examLevel,
  };
}
