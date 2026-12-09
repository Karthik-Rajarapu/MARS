/**
 * Chapter readiness as displayed (RDY-03, DESIGN §2 and §4, Q-36). Pure, tested with node:test.
 * It decides only wording: "assessed" and the null components come from the server, never from a threshold here.
 */
import type { ChapterComponentsView, ChapterReadinessView } from '@mars/contracts';
import { percent } from './format.ts';

export const NOT_YET_ASSESSED = 'Not yet assessed';

/**
 * The spec's component names (RDY-03), in display order, with the label shown when the bank has no such content
 * (`missing`, Q-36) and when it has but the student has answered none yet (`unanswered`, Q-46). Neither shows a number.
 */
export const COMPONENTS: readonly {
  readonly key: keyof ChapterComponentsView;
  readonly label: string;
  readonly missing: string | null;
  readonly unanswered: string | null;
}[] = [
  { key: 'retention', label: 'Retention', missing: null, unanswered: null },
  { key: 'mastery', label: 'Mastery', missing: null, unanswered: null },
  { key: 'accuracy', label: 'Quiz accuracy', missing: null, unanswered: null },
  { key: 'pyq', label: 'PYQ Performance', missing: 'No PYQs yet', unanswered: 'No PYQs answered yet' },
  { key: 'examLevel', label: 'Exam-level performance', missing: 'No exam-level questions yet', unanswered: 'No exam-level questions answered yet' },
];

export interface ComponentDisplay {
  readonly label: string;
  /** A percentage, or the Q-36 label when there is no value; never "0%" for missing content. */
  readonly value: string;
}

export type ChapterDisplay =
  | { readonly assessed: false; readonly text: string }
  | { readonly assessed: true; readonly readiness: string; readonly coverage: string; readonly components: readonly ComponentDisplay[] };

export function chapterDisplay(chapter: ChapterReadinessView): ChapterDisplay {
  // D-04 §3.5: a chapter that is not assessed shows no number at all (DESIGN §4: not yet assessed ≠ 0%).
  if (!chapter.assessed || chapter.components === null) return { assessed: false, text: NOT_YET_ASSESSED };
  const values = chapter.components;
  return {
    assessed: true,
    readiness: percent(chapter.readiness),
    coverage: percent(chapter.coverage),
    components: COMPONENTS.map(({ key, label, missing, unanswered }) => {
      const value = values[key];
      if (value === 'not_answered') return { label, value: unanswered ?? NOT_YET_ASSESSED }; // Q-46
      return { label, value: value === null ? (missing ?? NOT_YET_ASSESSED) : percent(value) };
    }),
  };
}
